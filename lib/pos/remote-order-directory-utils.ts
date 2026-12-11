/** Extract a SAF document/tree display name from Android's encoded document ID URI. */
export function safDisplayName(uri: string): string {
  let rawPath: string;
  try {
    rawPath = new URL(uri).pathname;
  } catch {
    rawPath = uri.split("?")[0] ?? uri;
  }
  const segments = rawPath.split("/").filter(Boolean);
  let documentId = segments.at(-1) ?? "";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const decoded = decodeURIComponent(documentId);
      if (decoded === documentId) break;
      documentId = decoded;
    } catch {
      break;
    }
  }
  const path = documentId.includes(":") ? documentId.slice(documentId.indexOf(":") + 1) : documentId;
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? "";
}

/** SAF may suffix a duplicate directory with a numbered parenthetical suffix. */
export function isDuplicateRemoteOrderDirectoryName(name: string): boolean {
  return /^(?:incoming_orders|ready_orders)\s*\(\s*\d+\s*\)$/i.test(name);
}
