import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveExpoHtmlRoute } from "./web-static";

const temporaryRoots: string[] = [];

function createExport(files: string[]): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "orangepos-web-static-"));
  temporaryRoots.push(root);
  for (const file of files) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, "<!doctype html>");
  }
  return root;
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("production Expo Web HTML route resolution", () => {
  it("resolves root and exported nested routes to their generated HTML files", () => {
    const root = createExport(["index.html", "customer-order.html", "oauth/callback.html", "(tabs)/index.html"]);
    expect(resolveExpoHtmlRoute(root, "/")).toBe(path.join(root, "index.html"));
    expect(resolveExpoHtmlRoute(root, "/customer-order")).toBe(path.join(root, "customer-order.html"));
    expect(resolveExpoHtmlRoute(root, "/oauth/callback")).toBe(path.join(root, "oauth/callback.html"));
  });

  it("uses Expo's not-found export for unknown app routes", () => {
    const root = createExport(["index.html", "+not-found.html"]);
    expect(resolveExpoHtmlRoute(root, "/not-a-route")).toBe(path.join(root, "+not-found.html"));
  });

  it("does not turn missing assets into HTML responses", () => {
    const root = createExport(["index.html", "+not-found.html"]);
    expect(resolveExpoHtmlRoute(root, "/_expo/missing.js")).toBeNull();
  });

  it("rejects traversal and malformed encoded paths", () => {
    const root = createExport(["index.html", "+not-found.html"]);
    expect(resolveExpoHtmlRoute(root, "/../package.json")).toBeNull();
    expect(resolveExpoHtmlRoute(root, "/%2e%2e/package.json")).toBeNull();
    expect(resolveExpoHtmlRoute(root, "/%E0%A4%A")).toBeNull();
  });
});
