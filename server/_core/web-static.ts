import { statSync } from "node:fs";
import path from "node:path";
import express, { type Express } from "express";

function isFile(filePath: string): boolean {
  try { return statSync(filePath).isFile(); }
  catch { return false; }
}

function withinRoot(root: string, filePath: string): boolean {
  return filePath === root || filePath.startsWith(`${root}${path.sep}`);
}

/** Resolve an Expo Router HTML export for a URL pathname without allowing traversal. */
export function resolveExpoHtmlRoute(webRoot: string, requestPath: string): string | null {
  let decodedPath: string;
  try { decodedPath = decodeURIComponent(requestPath); }
  catch { return null; }
  if (decodedPath.includes("\0")) return null;

  const relativePath = decodedPath.replace(/^\/+|\/+$/g, "");
  if (relativePath.split(/[\\/]+/).includes("..")) return null;

  const root = path.resolve(webRoot);
  const relativeCandidates = relativePath
    ? [`${relativePath}.html`, path.join(relativePath, "index.html")]
    : ["index.html"];
  for (const relativeCandidate of relativeCandidates) {
    const candidate = path.resolve(root, relativeCandidate);
    if (withinRoot(root, candidate) && isFile(candidate)) return candidate;
  }

  // A missing file-like URL should be a real 404, not an HTML response with a script MIME mismatch.
  if (relativePath && path.extname(relativePath)) return null;

  const notFound = path.resolve(root, "+not-found.html");
  if (withinRoot(root, notFound) && isFile(notFound)) return notFound;
  const index = path.resolve(root, "index.html");
  return withinRoot(root, index) && isFile(index) ? index : null;
}

/** Serve the committed Expo Web export while leaving API and static asset behavior intact. */
export function registerWebStatic(app: Express, webRoot = path.resolve(process.cwd(), "web-dist")): void {
  if (!isFile(path.join(webRoot, "index.html"))) return;

  app.use(express.static(webRoot, { index: false, fallthrough: true }));
  app.get(/.*/, (request, response, next) => {
    if (request.path === "/api" || request.path.startsWith("/api/")) return next();
    const htmlPath = resolveExpoHtmlRoute(webRoot, request.path);
    if (!htmlPath) return next();
    response.sendFile(htmlPath, (error) => { if (error) next(error); });
  });
}
