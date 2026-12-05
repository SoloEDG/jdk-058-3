import { useEffect, useRef } from 'react';

export interface ChartSeries { pts: { x: number; y: number }[]; color: string; dash?: number[]; width?: number }
export interface ChartZone { x0: number; x1: number; color: string }
export interface ChartMarker { x: number; y?: number; label: string; color: string }
export interface ChartBand { pts: { x: number; y0: number; y1: number }[]; color: string }

interface Props {
  series: ChartSeries[];
  band?: ChartBand | null;
  zones?: ChartZone[];
  markers?: ChartMarker[];
  yLabel: string;
  height?: number;
}

/** 航线剖面图：x 轴固定为距离（0–1000 m） */
export function LineChart({ series, band, zones = [], markers = [], yLabel, height = 190 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const W = 680;
    const H = height;
    const dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr;
    cv.height = H * dpr;
    const ctx = cv.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const ml = 46, mr = 10, mt = 16, mb = 22;
    const iw = W - ml - mr, ih = H - mt - mb;

    let yMin = Infinity, yMax = -Infinity;
    const feed = (y: number) => { if (y < yMin) yMin = y; if (y > yMax) yMax = y; };
    for (const s of series) for (const p of s.pts) feed(p.y);
    if (band) for (const p of band.pts) { feed(p.y0); feed(p.y1); }
    for (const m of markers) if (m.y !== undefined) feed(m.y);
    if (!Number.isFinite(yMin)) { yMin = 0; yMax = 1; }
    const pad = (yMax - yMin) * 0.15 + 1e-6;
    yMin -= pad; yMax += pad;

    const X = (x: number) => ml + (x / 1000) * iw;
    const Y = (y: number) => mt + ih - ((y - yMin) / (yMax - yMin)) * ih;

    ctx.fillStyle = '#0c1820';
    ctx.fillRect(0, 0, W, H);
    for (const z of zones) {
      ctx.fillStyle = z.color;
      ctx.fillRect(X(z.x0), mt, Math.max(X(z.x1) - X(z.x0), 1), ih);
    }
    ctx.strokeStyle = 'rgba(120,160,180,0.14)';
    ctx.fillStyle = '#7fa3b5';
    ctx.font = '10px sans-serif';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const yv = yMin + ((yMax - yMin) * i) / 4;
      ctx.beginPath(); ctx.moveTo(ml, Y(yv)); ctx.lineTo(W - mr, Y(yv)); ctx.stroke();
      ctx.fillText(yv.toFixed(1), 6, Y(yv) + 3);
    }
    for (let x = 0; x <= 1000; x += 250) {
      ctx.beginPath(); ctx.moveTo(X(x), mt); ctx.lineTo(X(x), mt + ih); ctx.stroke();
      ctx.fillText(`${x}m`, X(x) - 10, H - 6);
    }
    ctx.fillText(yLabel, 4, 11);

    if (band && band.pts.length > 1) {
      ctx.beginPath();
      band.pts.forEach((p, i) => { const px = X(p.x), py = Y(p.y1); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
      for (let i = band.pts.length - 1; i >= 0; i--) ctx.lineTo(X(band.pts[i].x), Y(band.pts[i].y0));
      ctx.closePath();
      ctx.fillStyle = band.color;
      ctx.fill();
    }
    for (const s of series) {
      ctx.beginPath();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width ?? 1.5;
      ctx.setLineDash(s.dash ?? []);
      s.pts.forEach((p, i) => { const px = X(p.x), py = Y(p.y); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.font = '10px sans-serif';
    for (const m of markers) {
      const px = X(m.x);
      const py = m.y !== undefined ? Y(m.y) : mt + 8;
      ctx.fillStyle = m.color;
      ctx.beginPath(); ctx.arc(px, py, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillText(m.label, px - 5, m.y !== undefined ? py - 6 : mt + 8);
    }
  });
  return <canvas ref={ref} style={{ width: '100%', height: 'auto', display: 'block', borderRadius: 6 }} />;
}
