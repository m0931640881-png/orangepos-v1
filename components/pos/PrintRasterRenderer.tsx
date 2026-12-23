import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { View } from "react-native";
import Svg, { Path, Rect, Text as SvgText } from "react-native-svg";
import type { RasterDocument } from "@/lib/pos/print-raster";

type RenderRequest = {
  id: number;
  document: RasterDocument;
  resolve: (base64: string) => void;
  reject: (error: Error) => void;
};

export type PrintRasterRendererHandle = {
  renderToPng(document: RasterDocument): Promise<string>;
};

export const PrintRasterRenderer = forwardRef<PrintRasterRendererHandle>(function PrintRasterRenderer(_props, ref) {
  const [current, setCurrent] = useState<RenderRequest | null>(null);
  const svgRef = useRef<Svg>(null);
  const currentRef = useRef<RenderRequest | null>(null);
  const queueRef = useRef<RenderRequest[]>([]);
  const activeRef = useRef(false);
  const sequenceRef = useRef(0);
  const pumpRef = useRef<() => void>(() => undefined);

  pumpRef.current = () => {
    if (activeRef.current || queueRef.current.length === 0) return;
    activeRef.current = true;
    const next = queueRef.current.shift()!;
    currentRef.current = next;
    setCurrent(next);
  };

  const finish = (request: RenderRequest, result: { base64?: string; error?: Error }) => {
    if (currentRef.current?.id !== request.id) return;
    currentRef.current = null;
    activeRef.current = false;
    if (result.error) request.reject(result.error);
    else request.resolve(result.base64 ?? "");
    setCurrent(null);
    setTimeout(() => pumpRef.current(), 0);
  };

  useImperativeHandle(ref, () => ({
    renderToPng(document) {
      return new Promise<string>((resolve, reject) => {
        const request: RenderRequest = { id: ++sequenceRef.current, document, resolve, reject };
        queueRef.current.push(request);
        pumpRef.current();
      });
    },
  }), []);

  useEffect(() => {
    if (!current) return undefined;
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let frameOne: number | undefined;
    let frameTwo: number | undefined;
    const request = current;
    const exportPng = () => {
      if (settled) return;
      const svg = svgRef.current;
      if (!svg) {
        settled = true;
        finish(request, { error: new Error("raster SVG 畫布尚未就緒。") });
        return;
      }
      timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        finish(request, { error: new Error("raster PNG 產生逾時。") });
      }, 15_000);
      try {
        svg.toDataURL((base64) => {
          if (settled) return;
          settled = true;
          if (timeout) clearTimeout(timeout);
          if (!base64) finish(request, { error: new Error("raster SVG 未回傳 PNG 資料。") });
          else finish(request, { base64 });
        }, { width: request.document.widthDots, height: request.document.heightDots });
      } catch (error) {
        if (timeout) clearTimeout(timeout);
        settled = true;
        finish(request, { error: error instanceof Error ? error : new Error(String(error)) });
      }
    };
    frameOne = requestAnimationFrame(() => {
      frameTwo = requestAnimationFrame(exportPng);
    });
    return () => {
      if (frameOne !== undefined) cancelAnimationFrame(frameOne);
      if (frameTwo !== undefined) cancelAnimationFrame(frameTwo);
      if (timeout) clearTimeout(timeout);
    };
  }, [current]);

  useEffect(() => () => {
    const pending = currentRef.current;
    currentRef.current = null;
    if (pending) pending.reject(new Error("raster SVG renderer 已卸載。"));
    for (const request of queueRef.current.splice(0)) request.reject(new Error("raster SVG renderer 已卸載。"));
  }, []);

  let y = 12;
  const children: React.ReactNode[] = [];
  if (current) {
    children.push(<Rect key="paper" x={0} y={0} width={current.document.widthDots} height={current.document.heightDots} fill="#fff" />);
    current.document.rows.forEach((row, index) => {
      const height = row.heightDots ?? 24;
      if (row.type === "rule") {
        const ruleWidth = Math.round(current.document.widthDots * Math.max(0.1, Math.min(1, row.widthRatio ?? 0.66)));
        const x = Math.round((current.document.widthDots - ruleWidth) / 2);
        const centerY = y + Math.floor(height / 2);
        children.push(<Path key={`rule-${index}`} d={`M${x} ${centerY} H${x + ruleWidth}`} fill="none" stroke="#000" strokeWidth={2} strokeDasharray="6 6" />);
      } else if (row.text) {
        const fontSize = row.fontSize ?? 20;
        const anchor = row.align === "center" ? "middle" : row.align === "right" ? "end" : "start";
        const x = row.align === "center" ? current.document.widthDots / 2 : row.align === "right" ? current.document.widthDots - 12 : 12 + (row.indentDots ?? 0);
        children.push(
          <SvgText
            key={`text-${index}`}
            x={x}
            y={y + Math.ceil((height + fontSize * 0.72) / 2)}
            fontFamily="sans-serif"
            fontSize={fontSize}
            fontWeight={row.bold ? "800" : "500"}
            textAnchor={anchor}
            fill="#000"
          >{row.text}</SvgText>,
        );
      }
      y += height;
    });
  }

  const width = current?.document.widthDots ?? 1;
  const height = current?.document.heightDots ?? 1;
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width, height, opacity: 0, overflow: "hidden" }}>
      <Svg
        ref={svgRef}
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        collapsable={false}
      >
        {children}
      </Svg>
    </View>
  );
});
