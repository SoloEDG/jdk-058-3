import { MODEL } from './constants.ts';
import type { DiveState, DiveEvent, SeriesPoint, BottleEvent } from './types.ts';
import { RECOVERY_TAU_FACTOR } from './types.ts';

export interface Anchor {
  t: number;
  value: number;
  sigma: number;
  label: string;
}

/** 各类锚点序列的不确定性随"距最近锚点的分钟数"增长的速率 */
export const GROWTH = { temp: 0.02, offset: 0.02, gain: 0.0005 } as const;

export interface InterpResult {
  value: number;
  sigma: number;
  bracketed: boolean; // 两侧都有锚点（内插）；否则为外推
  d: number;          // 距最近锚点的时间（分钟）
}

/**
 * 锚点插值：锚点之间线性内插，锚点之外保持最近值（外推）。
 * 后测的标液只作为新锚点参与插值——历史原始读数永不被覆盖。
 */
export function interp(anchors: Anchor[], t: number, growth: number): InterpResult | null {
  if (anchors.length === 0) return null;
  const s = [...anchors].sort((a, b) => a.t - b.t);
  let prev: Anchor | null = null;
  let next: Anchor | null = null;
  for (const a of s) {
    if (a.t <= t) prev = a;
    else { next = a; break; }
  }
  if (prev && next) {
    const f = (t - prev.t) / (next.t - prev.t);
    const d = Math.min(t - prev.t, next.t - t);
    return {
      value: prev.value + (next.value - prev.value) * f,
      sigma: (prev.sigma * (1 - f) + next.sigma * f) * 0.9 + growth * d,
      bracketed: true, d,
    };
  }
  const a = (prev ?? next)!;
  const d = Math.abs(t - a.t);
  // 外推：不确定性三倍速增长——后测的标液无法收紧遥远历史区段的校正
  return { value: a.value, sigma: a.sigma + growth * 3 * d, bracketed: false, d };
}

const t0Temp: Anchor = { t: 0, value: MODEL.kT * MODEL.f0, sigma: 0.05, label: '出发前检查' };
const t0Offset: Anchor = { t: 0, value: MODEL.kOff * MODEL.f0, sigma: 0.1, label: '出发前检查' };
const t0Gain: Anchor = { t: 0, value: 1 - MODEL.kGain * MODEL.f0, sigma: 0.01, label: '出发前检查' };

export function tempAnchorsOf(events: DiveEvent[], disturbedAt?: (t: number) => boolean): Anchor[] {
  const out: Anchor[] = [{ ...t0Temp }];
  for (const e of events) {
    if (e.kind === 'std' && e.biasT !== null) {
      out.push({ t: e.t, value: e.biasT, sigma: 0.1, label: `标液#${e.id} 热阶跃` });
    } else if (e.kind === 'bottle') {
      // 热恢复窗口内封存的瓶：真值仍有效，但由读数反推的温度偏置锚点被污染，舍弃
      if (disturbedAt && disturbedAt(e.t)) continue;
      out.push({ t: e.t, value: e.biasT, sigma: 0.12, label: `封存瓶#${e.id} 参考温度` });
    }
  }
  return out;
}

export function offsetAnchorsOf(events: DiveEvent[]): Anchor[] {
  const out: Anchor[] = [{ ...t0Offset }];
  for (const e of events) {
    if (e.kind === 'blank') {
      out.push({ t: e.t, value: e.offset, sigma: e.sigma, label: `空白#${e.id}` });
    } else if (e.kind === 'std' && e.fHat !== null) {
      out.push({ t: e.t, value: MODEL.kOff * e.fHat, sigma: 0.25, label: `标液#${e.id} 模型零偏` });
    }
  }
  return out;
}

export function gainAnchorsOf(events: DiveEvent[]): Anchor[] {
  const out: Anchor[] = [{ ...t0Gain }];
  for (const e of events) {
    if (e.kind === 'std') {
      out.push({ t: e.t, value: e.gain, sigma: e.gainSigma, label: `标液#${e.id}` });
    }
  }
  return out;
}

export interface CorrectedPoint extends SeriesPoint {
  tCorr: number; tBand: number;
  cCorr: number; cBand: number;
  disturbed: boolean; // 标液热恢复窗口内：温度通道不可用
}

export type SegStatus = 'ok' | 'partial' | 'bad';

export interface SegmentInfo {
  i: number;
  x0: number;
  x1: number;
  tStatus: SegStatus;
  cStatus: SegStatus;
  tNote: string;
  cNote: string;
  conflict: boolean;
}

export interface Hypothesis {
  id: string;
  label: string;
  status: 'proven' | 'open' | 'ruled';
  reason: string;
}

export interface BottleCheck {
  bottle: BottleEvent;
  tDiff: number;
  cDiff: number;
  tConflict: boolean;
  cConflict: boolean;
}

export interface ReviewEntry {
  event: DiveEvent;
  pre: { biasT: number | null; offset: number | null; gain: number | null };
  post: { biasT: number | null; offset: number | null; gain: number | null };
}

export interface Analysis {
  corrected: CorrectedPoint[];
  segments: SegmentInfo[];
  hypotheses: { temp: Hypothesis[]; chem: Hypothesis[] };
  bottleChecks: BottleCheck[];
  review: ReviewEntry[];
  provable: 'real' | 'drift' | 'insufficient';
  tAnchors: Anchor[];
  bAnchors: Anchor[];
  gAnchors: Anchor[];
  endT: number | null;
  endC: number | null;
}

function statusOf(band: number, okTh: number, partialTh: number, bracketed: boolean): SegStatus {
  if (!bracketed) return band < partialTh ? 'partial' : 'bad'; // 外推区段最高只能"部分可校正"
  if (band < okTh) return 'ok';
  if (band < partialTh) return 'partial';
  return 'bad';
}

export function analyze(dive: DiveState): Analysis {
  // 标液热恢复窗口：事件结束后的 3τ 分钟内，温度读数被热扰动污染
  const recoveryWindows = dive.events
    .filter((e): e is Extract<DiveEvent, { kind: 'std' }> => e.kind === 'std')
    .map(e => ({ from: e.t, to: e.t + RECOVERY_TAU_FACTOR * (e.tauHat ?? 2.5) }));
  const disturbedAt = (t: number) => recoveryWindows.some(w => t >= w.from && t <= w.to);

  const tAnchors = tempAnchorsOf(dive.events, disturbedAt);
  const bAnchors = offsetAnchorsOf(dive.events);
  const gAnchors = gainAnchorsOf(dive.events);

  // —— 校正层：原始读数不变，校正量另存 ——
  const corrected: CorrectedPoint[] = dive.series.map(p => {
    const bT = interp(tAnchors, p.t, GROWTH.temp)!;
    const bO = interp(bAnchors, p.t, GROWTH.offset)!;
    const bG = interp(gAnchors, p.t, GROWTH.gain)!;
    const g = Math.max(bG.value, 0.3);
    const cCorr = (p.cRaw - bO.value) / g;
    const cBand = Math.sqrt((bO.sigma / g) ** 2 + (cCorr * bG.sigma / g) ** 2) + 0.15;
    return { ...p, tCorr: p.tRaw - bT.value, tBand: bT.sigma + 0.05, cCorr, cBand, disturbed: disturbedAt(p.t) };
  });

  // —— 封存瓶一致性检验：瓶值是"当时水体"的真值参照 ——
  const at = (t: number, pick: (p: CorrectedPoint) => number): number | null => {
    if (corrected.length === 0) return null;
    let best = corrected[0];
    for (const p of corrected) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    return pick(best);
  };
  const bottleChecks: BottleCheck[] = dive.bottles.map(b => {
    const tC = at(b.t, p => p.tCorr);
    const tB = at(b.t, p => p.tBand) ?? 1;
    const cC = at(b.t, p => p.cCorr);
    const cB = at(b.t, p => p.cBand) ?? 5;
    const tDiff = tC === null ? 0 : tC - b.trueT;
    const cDiff = cC === null ? 0 : cC - b.trueC;
    const disturbed = disturbedAt(b.t);
    return {
      bottle: b, tDiff, cDiff,
      // 热恢复窗口内温度通道不可用，不做温度一致性判断
      tConflict: !disturbed && Math.abs(tDiff) > Math.max(0.35, 1.6 * tB),
      cConflict: Math.abs(cDiff) > Math.max(1.5, 1.6 * cB),
    };
  });

  // —— 区段可校正性 ——
  const nSeg = 10;
  const segW = MODEL.xMax / nSeg;
  const segments: SegmentInfo[] = [];
  for (let i = 0; i < nSeg; i++) {
    const x0 = i * segW, x1 = x0 + segW;
    const pts = corrected.filter(p => p.x >= x0 && p.x < x1);
    const conflict = bottleChecks.some(c => (c.tConflict || c.cConflict) && c.bottle.x >= x0 && c.bottle.x < x1);
    if (pts.length === 0) {
      segments.push({ i, x0, x1, tStatus: 'bad', cStatus: 'bad', tNote: '无数据', cNote: '无数据', conflict });
      continue;
    }
    const tB = pts.reduce((a, p) => a + p.tBand, 0) / pts.length;
    const cB = pts.reduce((a, p) => a + p.cBand, 0) / pts.length;
    const mid = pts[Math.floor(pts.length / 2)];
    const tBr = interp(tAnchors, mid.t, GROWTH.temp)!.bracketed;
    const cBr = interp(gAnchors, mid.t, GROWTH.gain)!.bracketed && interp(bAnchors, mid.t, GROWTH.offset)!.bracketed;
    const disturbed = pts.some(p => p.disturbed);
    const tStatus = conflict ? 'bad' : statusOf(tB, 0.32, 0.6, tBr);
    const cStatus = conflict ? 'bad' : statusOf(cB, 2.0, 3.5, cBr);
    const note = (band: number, br: boolean) =>
      conflict ? '瓶值与校正模型冲突' :
      !br ? `外推（±${band.toFixed(2)}）` :
      band < 0.32 || band < 2.0 ? `可校正（±${band.toFixed(2)}）` : `部分可校正（±${band.toFixed(2)}）`;
    segments.push({
      i, x0, x1, tStatus, cStatus,
      tNote: disturbed ? note(tB, tBr) + ' · 含热恢复窗口' : note(tB, tBr),
      cNote: note(cB, cBr), conflict,
    });
  }

  // —— 假设检验：同一组终点读数，两种历史是否都能被排除/证实 ——
  // 温度统计排除标液热恢复窗口内的点（该窗口内温度通道不可用）
  const sea = corrected.filter(p => !p.disturbed);
  const edge = sea.filter(p => p.x < 120 || p.x > 880);
  const mid = sea.filter(p => p.x >= 320 && p.x <= 720);
  const baseT = edge.length ? edge.reduce((a, p) => a + p.tCorr, 0) / edge.length : MODEL.baseT;
  const baseC = edge.length ? edge.reduce((a, p) => a + p.cCorr, 0) / edge.length : MODEL.baseC;
  const tExc = mid.length ? Math.max(...mid.map(p => p.tCorr)) - baseT : 0;
  const tDevAll = sea.length ? Math.max(...sea.map(p => Math.abs(p.tCorr - MODEL.baseT))) : 99;
  const tBandMid = mid.length ? mid.reduce((a, p) => a + p.tBand, 0) / mid.length : 99;
  const cDip = mid.length ? baseC - Math.min(...mid.map(p => p.cCorr)) : 0;
  const cDevAll = sea.length ? Math.max(...sea.map(p => Math.abs(p.cCorr - MODEL.baseC))) : 99;
  const cBandMid = mid.length ? mid.reduce((a, p) => a + p.cBand, 0) / mid.length : 99;

  const tRealProven = tExc > 0.6 && tBandMid < tExc / 2.5;
  const tFlatProven = tExc < 0.25 && tBandMid < 0.3 && tDevAll < 0.5;
  const cRealProven = cDip > 2.0 && cBandMid < cDip / 2;
  const cFlatProven = cDip < 1.5 && cBandMid < 2.8 && cDevAll < 3;

  const temp: Hypothesis[] = [
    {
      id: 't-real', label: '中段温升是真实暖水团',
      status: tRealProven ? 'proven' : tFlatProven ? 'ruled' : 'open',
      reason: tRealProven
        ? `校正后中段高出本底 ${tExc.toFixed(2)} °C，不确定带 ±${tBandMid.toFixed(2)} °C，信号显著`
        : tFlatProven
          ? '校正后全程平缓，温升可由结壳偏置解释，该假设被排除'
          : `不确定带 ±${tBandMid.toFixed(2)} °C 过宽，无法确认也无法排除`,
    },
    {
      id: 't-drift', label: '温升是结壳偏置假象（环境平缓）',
      status: tFlatProven ? 'proven' : tRealProven ? 'ruled' : 'open',
      reason: tFlatProven
        ? `校正后最大偏差 ${tDevAll.toFixed(2)} °C，全程与本底一致，原始温升来自漂移`
        : tRealProven
          ? '校正后仍存在无法由漂移解释的中段温升，该假设被排除'
          : `不确定带 ±${tBandMid.toFixed(2)} °C 过宽，无法确认也无法排除`,
    },
  ];
  const chem: Hypothesis[] = [
    {
      id: 'c-real', label: '中段化学下降是真实水体变化',
      status: cRealProven ? 'proven' : cFlatProven ? 'ruled' : 'open',
      reason: cRealProven
        ? `校正后中段低于本底 ${cDip.toFixed(1)} a.u.，不确定带 ±${cBandMid.toFixed(1)}，信号显著`
        : cFlatProven
          ? '校正后化学剖面平缓，下降可由增益漂移解释，该假设被排除'
          : `不确定带 ±${cBandMid.toFixed(1)} a.u. 过宽，无法确认也无法排除`,
    },
    {
      id: 'c-drift', label: '化学下降是增益漂移假象',
      status: cFlatProven ? 'proven' : cRealProven ? 'ruled' : 'open',
      reason: cFlatProven
        ? `校正后最大偏差 ${cDevAll.toFixed(1)} a.u.，全程与本底一致，下降来自增益漂移`
        : cRealProven
          ? '校正后仍存在无法由漂移解释的化学亏损，该假设被排除'
          : `不确定带 ±${cBandMid.toFixed(1)} a.u. 过宽，无法确认也无法排除`,
    },
  ];

  const provable: Analysis['provable'] =
    tRealProven ? 'real' : (tFlatProven && cFlatProven) ? 'drift' : 'insufficient';

  // —— 回看：各次校准前后的状态（前值=仅用之有锚点的插值估计，后值=本次实测锚点） ——
  const review: ReviewEntry[] = [];
  const tA: Anchor[] = [{ ...t0Temp }];
  const bA: Anchor[] = [{ ...t0Offset }];
  const gA: Anchor[] = [{ ...t0Gain }];
  const sorted = [...dive.events].sort((a, b) => a.t - b.t);
  for (const e of sorted) {
    const pre = {
      biasT: interp(tA, e.t, GROWTH.temp)?.value ?? null,
      offset: interp(bA, e.t, GROWTH.offset)?.value ?? null,
      gain: interp(gA, e.t, GROWTH.gain)?.value ?? null,
    };
    const post = { biasT: null as number | null, offset: null as number | null, gain: null as number | null };
    if (e.kind === 'blank') {
      post.offset = e.offset;
      bA.push({ t: e.t, value: e.offset, sigma: e.sigma, label: `空白#${e.id}` });
    } else if (e.kind === 'std') {
      post.gain = e.gain;
      post.biasT = e.biasT;
      post.offset = e.fHat !== null ? MODEL.kOff * e.fHat : null;
      gA.push({ t: e.t, value: e.gain, sigma: e.gainSigma, label: `标液#${e.id}` });
      if (e.biasT !== null) tA.push({ t: e.t, value: e.biasT, sigma: 0.1, label: `标液#${e.id} 热阶跃` });
      if (e.fHat !== null) bA.push({ t: e.t, value: MODEL.kOff * e.fHat, sigma: 0.25, label: `标液#${e.id} 模型零偏` });
    } else {
      post.biasT = e.biasT;
      if (!disturbedAt(e.t)) {
        tA.push({ t: e.t, value: e.biasT, sigma: 0.12, label: `封存瓶#${e.id} 参考温度` });
      }
    }
    review.push({ event: e, pre, post });
  }

  const last = dive.series[dive.series.length - 1];
  return {
    corrected, segments, hypotheses: { temp, chem }, bottleChecks, review, provable,
    tAnchors, bAnchors, gAnchors,
    endT: last ? last.tRaw : null,
    endC: last ? last.cRaw : null,
  };
}
