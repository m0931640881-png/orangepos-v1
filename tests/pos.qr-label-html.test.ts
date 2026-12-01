import { describe, expect, it } from "vitest";
import { buildQrLabelsHtml } from "../lib/pos/qr-label-html";

describe("Wi-Fi QR print labels", () => {
  it("renders each label as a crisp QR SVG with its local URL and title", () => {
    const labels = [
      { title: "內用／外帶點餐", subtitle: "先選模式，內用選桌號", url: "http://192.168.1.20:8765/order" },
    ];
    const html = buildQrLabelsHtml(labels);
    const repeatedHtml = buildQrLabelsHtml(labels);

    expect(html.match(/<article class="label">/g)).toHaveLength(1);
    expect(html.match(/<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g)).toHaveLength(1);
    expect(html.match(/<svg[\s\S]*?<\/svg>/g)).toEqual(repeatedHtml.match(/<svg[\s\S]*?<\/svg>/g));
    expect(html).toMatch(/<path d="M/);
    expect(html).toContain("內用／外帶點餐");
    expect(html).not.toContain("A 桌 · 內用");
    expect(html).toContain("viewBox=\"0 0 ");
    expect(html).toContain("shape-rendering=\"crispEdges\"");
    expect(html).toContain("http://192.168.1.20:8765/order");
    expect(html).not.toContain("?mode=");
    expect(html).not.toContain("table=");
    expect(html).toContain("@page { size: A4 portrait;");
  });

  it("escapes user-provided label content and rejects an empty label list", () => {
    const html = buildQrLabelsHtml([
      { title: "<script>alert('x')</script>", subtitle: "桌 A & B", url: "http://192.168.1.20/order?a=1&b=2" },
    ]);

    expect(html).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;");
    expect(html).toContain("桌 A &amp; B");
    expect(html).toContain("http://192.168.1.20/order?a=1&amp;b=2");
    expect(html).not.toContain("<script>alert('x')</script>");
    expect(() => buildQrLabelsHtml([])).toThrow("沒有可輸出的 QR 標籤");
  });
});
