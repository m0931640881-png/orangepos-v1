export function createAsyncTaskQueue() {
  let tail: Promise<unknown> = Promise.resolve();

  return function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = tail.then(task, task);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}

export function createSingleFlight<T>() {
  let pending: Promise<T> | null = null;

  return function run(task: () => Promise<T>): Promise<T> {
    if (pending) return pending;
    const current = Promise.resolve().then(task);
    pending = current;
    const clearPending = () => {
      if (pending === current) pending = null;
    };
    void current.then(clearPending, clearPending);
    return current;
  };
}

export function createKeyedSingleFlight<K, T>() {
  const pending = new Map<K, Promise<T>>();

  return function run(key: K, task: () => Promise<T>): Promise<T> {
    const current = pending.get(key);
    if (current) return current;
    const next = Promise.resolve().then(task);
    pending.set(key, next);
    const clearPending = () => {
      if (pending.get(key) === next) pending.delete(key);
    };
    void next.then(clearPending, clearPending);
    return next;
  };
}

export function createKeyedAsyncTaskQueue<K>() {
  const tails = new Map<K, Promise<void>>();

  return function enqueue<T>(key: K, task: () => Promise<T>): Promise<T> {
    const previous = tails.get(key) ?? Promise.resolve();
    const result = previous.then(task, task);
    const tail = result.then(() => undefined, () => undefined);
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return result;
  };
}
