function readBrowserLocation(): { search: string; pathname: string } {
  try {
    const location = typeof window === "undefined" ? undefined : window.location;
    return {
      search: typeof location?.search === "string" ? location.search : "",
      pathname: typeof location?.pathname === "string" ? location.pathname : "",
    };
  } catch {
    return { search: "", pathname: "" };
  }
}

function readQuery(): URLSearchParams {
  return new URLSearchParams(readBrowserLocation().search);
}

export function isExternalRoute(): boolean {
  try {
    const { pathname } = readBrowserLocation();
    const query = readQuery();
    return query.has("host") || query.has("store") || query.has("storeId") || query.get("mode") === "hq"
      || pathname === "/order" || pathname.startsWith("/customer-order");
  } catch {
    return false;
  }
}

export function isPublicLicenseRoute(): boolean {
  try {
    const { pathname } = readBrowserLocation();
    const query = readQuery();
    let hasStoreSession = false;
    try {
      hasStoreSession = typeof window !== "undefined"
        && window.localStorage?.getItem("orangepos-firebase-store-session") != null;
    } catch {
      hasStoreSession = false;
    }
    return query.has("host") || query.get("mode") === "hq" || pathname.startsWith("/customer-order") || hasStoreSession;
  } catch {
    return false;
  }
}
