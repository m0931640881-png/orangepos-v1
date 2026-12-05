/** Inline WebView document; PeerJS runs in Chromium where RTCPeerConnection is available. */
export const NATIVE_PEER_ENGINE_HTML = String.raw`<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"></head>
<body><script src="https://unpkg.com/peerjs@1.5.5/dist/peerjs.min.js"></script><script>
(function () {
  'use strict';
  var VERSION = 1;
  var MAX_MESSAGE = 1200000;
  var model = null;
  var peer = null;
  var generation = 0;
  var reconnectAttempts = 0;
  var awaitingReconnect = false;
  var restarting = false;
  var connections = Object.create(null);
  var customerConnections = Object.create(null);
  var watchdog = null;
  var peerLoaded = false;

  function post(message) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(message)); } catch (_) {}
  }
  function safeSend(connection, message) {
    try { if (connection && connection.open) connection.send(message); } catch (_) {}
  }
  function objectMessage(raw) {
    var value = raw;
    if (typeof raw === 'string') {
      if (raw.length > MAX_MESSAGE) throw new Error('訊息超過大小限制');
      value = JSON.parse(raw);
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('訊息格式無效');
    if (JSON.stringify(value).length > MAX_MESSAGE) throw new Error('訊息超過大小限制');
    return value;
  }
  function statusPayload() {
    return model && model.status ? { type: 'BRANCH_STATUS', status: model.status } : null;
  }
  function hqOk(message) {
    return !!model && message.protocolVersion === VERSION && message.branchId === model.identity.branchId
      && typeof model.identity.hqKey === 'string' && model.identity.hqKey.length === 48
      && message.hqKey === model.identity.hqKey;
  }
  function authorizedHq(connection, message) {
    if (!hqOk(message)) {
      safeSend(connection, { type: 'HOST_STATUS', message: 'HQ 綁定驗證失敗；請重新匯入有效的總部綁定碼。' });
      return false;
    }
    return true;
  }
  function sendMenu(connection) {
    if (!model || !model.menu) return;
    safeSend(connection, { type: 'MENU', menu: model.menu });
  }
  function registerConnection(connection, token) {
    var key = token || connection.connectionId || ('conn-' + Date.now() + '-' + Math.random());
    connections[key] = connection;
    var heartbeat = null;
    connection.on('open', function () {
      post({ type: 'CONNECTION', connectionId: key, state: 'open', peerId: connection.peer });
      heartbeat = window.setInterval(function () {
        safeSend(connection, { type: 'HEARTBEAT' });
      }, 15000);
    });
    connection.on('data', function (raw) {
      var message;
      try { message = objectMessage(raw); }
      catch (error) {
        safeSend(connection, { type: 'HOST_STATUS', message: '訊息已忽略：' + (error && error.message ? error.message : '格式無效') });
        return;
      }
      if (typeof message.type !== 'string') return;
      if (message.type === 'HEARTBEAT') return;
      if (message.type === 'HELLO') {
        if (message.protocolVersion !== VERSION) {
          safeSend(connection, { type: 'HOST_STATUS', message: '顧客點餐頁版本不相容，請重新掃描最新 QR。' });
          return;
        }
        sendMenu(connection);
        return;
      }
      if (message.type === 'ORDER_STATUS_QUERY') {
        var requestId = typeof message.clientRequestId === 'string' ? message.clientRequestId : '';
        var order = model && model.orders && model.orders[requestId];
        if (order) {
          customerConnections[requestId] = connection;
          safeSend(connection, { type: 'ORDER_STATUS', clientRequestId: requestId, orderId: order.orderId, number: order.number, pickupNumber: order.pickupNumber, fulfillmentStatus: order.fulfillmentStatus || '待接單' });
        }
        return;
      }
      if (message.type === 'PING_STATUS' || message.type === 'HQ_HELLO') {
        if (!authorizedHq(connection, message)) return;
        if (message.type === 'HQ_HELLO') connections[key].__isHq = true;
        safeSend(connection, statusPayload());
        return;
      }
      if (message.type === 'UPDATE_AUTH') {
        if (!authorizedHq(connection, message) || typeof message.authorized !== 'boolean') return;
        connections[key].__isHq = true;
        post({ type: 'UPDATE_AUTH', connectionId: key, protocolVersion: VERSION, branchId: model.identity.branchId, hqKey: model.identity.hqKey, authorized: message.authorized });
        return;
      }
      if (message.type === 'GET_MENU') {
        if (!authorizedHq(connection, message) || !connections[key].__isHq) {
          safeSend(connection, { type: 'MENU_ERROR', protocolVersion: VERSION, branchId: model.identity.branchId, requestId: message.requestId || '', code: 'unauthorized', message: 'HQ 配對驗證失敗，請重新連線並驗證綁定碼。' });
          return;
        }
        post({ type: 'GET_MENU', connectionId: key, protocolVersion: VERSION, branchId: model.identity.branchId, hqKey: model.identity.hqKey, requestId: message.requestId || '' });
        return;
      }
      if (message.type === 'UPDATE_MENU') {
        if (!authorizedHq(connection, message) || !connections[key].__isHq) {
          safeSend(connection, { type: 'MENU_ERROR', protocolVersion: VERSION, branchId: model.identity.branchId, requestId: message.requestId || '', code: 'unauthorized', message: 'HQ 配對驗證失敗，請重新連線並驗證綁定碼。' });
          return;
        }
        post({ type: 'UPDATE_MENU', connectionId: key, protocolVersion: VERSION, branchId: model.identity.branchId, hqKey: model.identity.hqKey, requestId: message.requestId || '', menu: message.menu });
        return;
      }
      if (message.type === 'ORDER') {
        var submission = message.order;
        var clientRequestId = submission && typeof submission.clientRequestId === 'string' ? submission.clientRequestId : '';
        if (!model || !model.authorized || !model.localEnabled || !model.businessOpen) {
          safeSend(connection, { type: 'ORDER_REJECTED', clientRequestId: clientRequestId, reason: !model || !model.authorized ? '此分店尚未開啟線上掃碼點餐授權。' : '目前暫停外帶接單。' });
          return;
        }
        if (!clientRequestId || clientRequestId.length > 160) {
          safeSend(connection, { type: 'ORDER_REJECTED', clientRequestId: '', reason: '訂單識別資料無效，請重新送出。' });
          return;
        }
        post({ type: 'NEW_ORDER', connectionId: key, order: submission, clientRequestId: clientRequestId });
        return;
      }
      post({ type: 'UNKNOWN_MESSAGE', connectionId: key, messageType: message.type });
    });
    function remove() {
      if (heartbeat !== null) window.clearInterval(heartbeat);
      delete connections[key];
      Object.keys(customerConnections).forEach(function (requestId) {
        if (customerConnections[requestId] === connection) delete customerConnections[requestId];
      });
      post({ type: 'CONNECTION', connectionId: key, state: 'closed', peerId: connection.peer });
    }
    connection.on('close', remove);
    connection.on('error', function (error) {
      post({ type: 'CONNECTION_ERROR', connectionId: key, message: error && error.message ? String(error.message).slice(0, 250) : '資料通道錯誤' });
    });
  }
  function startPeer() {
    if (!peerLoaded || !model || !model.identity || !model.identity.branchId) return;
    var myGeneration = ++generation;
    restarting = false;
    awaitingReconnect = false;
    reconnectAttempts = 0;
    post({ type: 'STATUS', state: 'connecting', message: '正在註冊 PeerJS 分店 ID…' });
    try {
      peer = new window.Peer(model.identity.branchId, {
        pingInterval: 10000,
        config: {
          iceServers: [
            { urls: 'stun:stun.cloudflare.com:3478' },
            { urls: 'stun:stun.l.google.com:19302' }
          ],
          iceCandidatePoolSize: 4
        }
      });
    } catch (error) {
      post({ type: 'STATUS', state: 'error', message: error && error.message ? error.message : 'PeerJS 初始化失敗' });
      return;
    }
    var currentPeer = peer;
    currentPeer.on('open', function (id) {
      if (myGeneration !== generation) return;
      if (id !== model.identity.branchId) {
        post({ type: 'STATUS', state: 'error', message: 'PeerJS 回報 ID 與已開通分店 ID 不符。' });
        try { currentPeer.destroy(); } catch (_) {}
        return;
      }
      reconnectAttempts = 0;
      awaitingReconnect = false;
      post({ type: 'STATUS', state: 'online', peerId: id, message: '接單服務已上線' });
    });
    currentPeer.on('connection', function (connection) {
      if (myGeneration !== generation) { connection.close(); return; }
      registerConnection(connection);
    });
    currentPeer.on('disconnected', function () {
      if (myGeneration === generation) post({ type: 'STATUS', state: 'disconnected', message: '配對伺服器連線中…' });
    });
    currentPeer.on('error', function (error) {
      if (myGeneration === generation) post({ type: 'STATUS', state: 'error', message: error && error.message ? String(error.message).slice(0, 300) : 'PeerJS 連線錯誤' });
    });
    currentPeer.on('close', function () {
      if (myGeneration === generation) post({ type: 'STATUS', state: 'disconnected', message: 'PeerJS 主機已關閉，準備重連…' });
    });
    if (watchdog !== null) window.clearInterval(watchdog);
    watchdog = window.setInterval(function () {
      if (myGeneration !== generation || !peer) return;
      if (peer.destroyed) {
        if (!restarting) { restarting = true; window.setTimeout(startPeer, 1000); }
        return;
      }
      if (!peer.disconnected) { reconnectAttempts = 0; awaitingReconnect = false; return; }
      if (awaitingReconnect) { awaitingReconnect = false; reconnectAttempts += 1; }
      if (reconnectAttempts >= 3) {
        restarting = true;
        try { peer.destroy(); } catch (_) {}
        window.setTimeout(startPeer, 1000);
        return;
      }
      try { peer.reconnect(); awaitingReconnect = true; }
      catch (_) { reconnectAttempts += 1; }
    }, 5000);
  }
  function syncState(next) {
    model = next;
    Object.keys(connections).forEach(function (key) {
      var connection = connections[key];
      if (connection && connection.open && connection.__isHq) {
        // No unsolicited full menu sync is sent to HQ; only its explicit GET_MENU request receives it.
      }
    });
    Object.keys(customerConnections).forEach(function (requestId) {
      var connection = customerConnections[requestId];
      var order = model && model.orders && model.orders[requestId];
      if (connection && connection.open && order) {
        safeSend(connection, { type: 'ORDER_STATUS', clientRequestId: requestId, orderId: order.orderId, number: order.number, pickupNumber: order.pickupNumber, fulfillmentStatus: order.fulfillmentStatus || '待接單' });
      }
    });
  }
  window.__orangePosNativeCommand = function (command) {
    if (!command || typeof command !== 'object') return;
    if (command.type === 'INIT') {
      model = command.model;
      if (peerLoaded) startPeer();
      return;
    }
    if (command.type === 'SYNC_STATE') { syncState(command.model); return; }
    if (command.type === 'MENU_DATA') {
      var connection = connections[command.connectionId];
      safeSend(connection, { type: 'MENU_DATA', protocolVersion: VERSION, branchId: model.identity.branchId, requestId: command.requestId, menu: command.menu });
      return;
    }
    if (command.type === 'MENU_UPDATE_RESULT') {
      var connectionForMenu = connections[command.connectionId];
      if (command.ok) safeSend(connectionForMenu, { type: 'MENU_UPDATE_ACK', protocolVersion: VERSION, branchId: model.identity.branchId, requestId: command.requestId, ok: true });
      else safeSend(connectionForMenu, { type: 'MENU_ERROR', protocolVersion: VERSION, branchId: model.identity.branchId, requestId: command.requestId, code: 'menu-update-failed', message: String(command.message || '分店無法套用菜單。').slice(0, 300) });
      return;
    }
    if (command.type === 'ORDER_RESULT') {
      var connectionForOrder = connections[command.connectionId];
      if (command.ok) {
        var order = command.order || {};
        customerConnections[command.clientRequestId] = connectionForOrder;
        safeSend(connectionForOrder, { type: 'ORDER_ACCEPTED', clientRequestId: command.clientRequestId, orderId: order.id, number: order.number, pickupNumber: order.pickupNumber, subtotal: order.subtotal, fulfillmentStatus: order.fulfillmentStatus || '待接單' });
      } else safeSend(connectionForOrder, { type: 'ORDER_REJECTED', clientRequestId: command.clientRequestId, reason: String(command.message || '訂單未能儲存，請重新送出。').slice(0, 300) });
      return;
    }
    if (command.type === 'AUTH_RESULT') {
      safeSend(connections[command.connectionId], { type: 'AUTH_UPDATED', protocolVersion: VERSION, branchId: model.identity.branchId, authorized: !!command.authorized });
      return;
    }
    if (command.type === 'PING_STATUS_REPLY') {
      safeSend(connections[command.connectionId], { type: 'BRANCH_STATUS', status: command.status });
    }
  };
  if (window.Peer) {
    peerLoaded = true;
    post({ type: 'ENGINE_READY' });
    if (model) startPeer();
  }
  window.setTimeout(function () {
    if (!peerLoaded) post({ type: 'STATUS', state: 'error', message: '無法載入 PeerJS 引擎；請確認平板網路可連線至 unpkg.com。' });
  }, 12000);
})();
</script></body></html>`;
