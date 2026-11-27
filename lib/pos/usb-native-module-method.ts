export function requireUsbNativeMethod<T>(module: object, methodName: string): T {
  const method: unknown = Reflect.get(module, methodName);
  if (typeof method !== "function") {
    throw new Error(
      `目前安裝的 Android App USB 模組缺少「${methodName}」功能；請以最新 Mobile 版本重新建置並安裝 APK 後再測試。`,
    );
  }
  return method.bind(module) as unknown as T;
}
