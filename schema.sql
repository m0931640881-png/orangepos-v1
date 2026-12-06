PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS stores (
  store_id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL UNIQUE,
  store_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  enable_scan INTEGER NOT NULL DEFAULT 0 CHECK (enable_scan IN (0, 1)),
  customer_ordering_enabled INTEGER NOT NULL DEFAULT 0 CHECK (customer_ordering_enabled IN (0, 1)),
  is_open INTEGER NOT NULL DEFAULT 0 CHECK (is_open IN (0, 1)),
  online INTEGER NOT NULL DEFAULT 0 CHECK (online IN (0, 1)),
  max_devices INTEGER NOT NULL DEFAULT 1 CHECK (max_devices BETWEEN 1 AND 100),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_seen INTEGER
);

CREATE TABLE IF NOT EXISTS store_devices (
  store_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  device_name TEXT NOT NULL DEFAULT '未命名裝置',
  bound_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  PRIMARY KEY (store_id, device_id),
  FOREIGN KEY (store_id) REFERENCES stores(store_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_store_devices_presence ON store_devices(store_id, last_seen DESC);

CREATE TABLE IF NOT EXISTS store_menus (
  store_id TEXT PRIMARY KEY NOT NULL,
  menu_json TEXT NOT NULL CHECK (json_valid(menu_json)),
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (store_id) REFERENCES stores(store_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_store_menus_updated_at ON store_menus(updated_at DESC);

CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT PRIMARY KEY NOT NULL,
  client_request_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'preparing', 'ready', 'paid', 'rejected', 'cancelled')),
  mode TEXT NOT NULL CHECK (mode IN ('內用', '外帶')),
  table_name TEXT,
  note TEXT NOT NULL DEFAULT '',
  lines_json TEXT NOT NULL CHECK (json_valid(lines_json)),
  total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
  pos_order_id TEXT,
  order_number TEXT,
  UNIQUE (store_id, client_request_id),
  FOREIGN KEY (store_id) REFERENCES stores(store_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_orders_store_created ON orders(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_store_status_created ON orders(store_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_store_updated ON orders(store_id, updated_at DESC);
