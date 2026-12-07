/** Native-safe route defaults. Metro selects browser-route.web.ts only for Web builds. */
export function isExternalRoute(): boolean {
  return false;
}

export function isPublicLicenseRoute(): boolean {
  return false;
}
