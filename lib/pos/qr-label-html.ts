import { create } from "qrcode";

export type QrPrintLabel = {
  title: string;
  subtitle: string;
  url: string;
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

function createQrSvg(value: string): string {
  const { modules } = create(value, { errorCorrectionLevel: "M" });
  const size = modules.size;
  const quietZone = 4;
  const viewSize = size + quietZone * 2;
  let path = "";

  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      if (modules.data[row * size + column]) {
        const x = column + quietZone;
        const y = row + quietZone;
        path += `M${x} ${y}h1v1h-1z`;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" role="img" aria-label="QR 條碼"><rect width="${viewSize}" height="${viewSize}" fill="#fff"/><path d="${path}" fill="#000" shape-rendering="crispEdges"/></svg>`;
}

export function buildQrLabelsHtml(labels: readonly QrPrintLabel[]): string {
  if (labels.length === 0) {
    throw new Error("沒有可輸出的 QR 標籤");
  }

  const cards = labels.map((label) => `
    <article class="label">
      <h1>${escapeHtml(label.title)}</h1>
      <p class="subtitle">${escapeHtml(label.subtitle)}</p>
      <div class="details">
        <div class="qr">${createQrSvg(label.url)}</div>
        <p class="url">${escapeHtml(label.url)}</p>
      </div>
    </article>
  `).join("");

  return `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>橘點 POS 掃碼點餐 QR 標籤</title>
  <style>
    @page { size: A4 portrait; margin: 9mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; color: #302a26; font-family: Arial, "Noto Sans TC", sans-serif; }
    .sheet { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4mm; align-items: stretch; }
    .label { min-height: 82mm; padding: 4mm; border: 0.35mm dashed #a69b90; border-radius: 2mm; break-inside: avoid; page-break-inside: avoid; overflow: hidden; }
    h1 { margin: 0 0 1.5mm; font-size: 16pt; line-height: 1.2; }
    .subtitle { min-height: 8mm; margin: 0 0 2mm; color: #716a64; font-size: 9pt; line-height: 1.35; }
    .details { display: flex; align-items: center; gap: 3mm; }
    .qr { flex: 0 0 47mm; width: 47mm; height: 47mm; }
    .qr svg { display: block; width: 100%; height: 100%; }
    .url { min-width: 0; overflow-wrap: anywhere; color: #716a64; font-size: 7pt; line-height: 1.35; }
    .note { margin: 5mm 0 0; color: #716a64; font-size: 8pt; }
    @media screen { body { padding: 10mm; background: #f5f1ec; } .label { background: #fff; } }
  </style>
</head>
<body>
  <main class="sheet">${cards}</main>
  <p class="note">請確認收銀平板與顧客手機連接同一個可互通的 Wi‑Fi，且 POS 點餐服務正在運作。</p>
</body>
</html>`;
}
