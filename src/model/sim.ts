import { MODEL, truthT, truthC } from './constants.ts';
import type { DiveState, BlankEvent, StdEvent, BottleEvent } from './types.ts';
import { RECOVERY_TAU_FACTOR } from './types.ts';
import { offsetAnchorsOf, interp, GROWTH } from './correct.ts';

/** 确定性随机流（状态保存在 DiveState 内，可序列化、可回放） */
function rand(d: DiveState): number {
  d.rngState = (d.rngState + 0x6d2b79f5) | 0;
  let t = d.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function randn(d: DiveState): number {
  const u = Math.max(rand(d), 1e-9);
  const v = rand(d);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(xs.length, 1);

export interface SensorCoefs { coefT: number; coefOff: number; coefGain: number; }

export function createDive(routeId: number, routeKind: DiveState['routeKind'], seed: number, coefs: SensorCoefs): DiveState {
  return {
    routeId, routeKind,
    t: 0, x: 0, F: MODEL.f0, tLag: MODEL.baseT,
    mode: 'sea', busy: 0, pending: null, recoveryUntil: 0,
    standardsLeft: MODEL.standards, bottlesLeft: MODEL.bottles,
    series: [], events: [], bottles: [],
    status: 'sailing', endReason: null,
    coefT: coefs.coefT, coefOff: coefs.coefOff, coefGain: coefs.coefGain,
    rngState: seed | 0, tickCount: 0, eventSeq: 0,
    phase: ((seed % 997) / 997) * Math.PI * 2,
  };
}

export function startBlank(d: DiveState): boolean {
  if (d.status !== 'sailing' || d.busy > 0) return false;
  d.mode = 'blank';
  d.busy = MODEL.blankDur;
  d.pending = { type: 'blank', cSamples: [], tSamples: [] };
  d.status = 'calibrating';
  return true;
}

export function startStandard(d: DiveState): boolean {
  if (d.status !== 'sailing' || d.busy > 0 || d.standardsLeft <= 0) return false;
  d.standardsLeft -= 1;
  d.mode = 'std';
  d.busy = MODEL.stdDur;
  d.pending = { type: 'std', cSamples: [], tSamples: [] };
  d.status = 'calibrating';
  return true;
}

/** 封存瓶：瞬时动作，记录当时水体的真值（一次性参照），并给出温度偏置锚点 */
export function deployBottle(d: DiveState): boolean {
  if (d.status !== 'sailing' || d.busy > 0 || d.bottlesLeft <= 0) return false;
  d.bottlesLeft -= 1;
  const trueT = truthT(d.routeKind, d.x);
  const trueC = truthC(d.routeKind, d.x);
  const recent = d.series.slice(-5);
  const tSmooth = recent.length ? mean(recent.map(p => p.tRaw)) : d.tLag + MODEL.kT * d.coefT * d.F;
  const ev: BottleEvent = {
    kind: 'bottle', id: ++d.eventSeq, t: d.t, x: d.x,
    trueT, trueC, biasT: tSmooth - trueT,
  };
  d.events.push(ev);
  d.bottles.push(ev);
  return true;
}

export function finishDive(d: DiveState, reason: string) {
  if (d.status === 'done') return;
  d.status = 'done';
  d.endReason = reason;
  d.pending = null;
  d.busy = 0;
  d.mode = 'sea';
}

function finalizeBlank(d: DiveState, cSamples: number[]) {
  const ev: BlankEvent = {
    kind: 'blank', id: ++d.eventSeq, t: d.t, x: d.x,
    offset: mean(cSamples), sigma: 0.05,
  };
  d.events.push(ev);
}

/**
 * 热阶跃拟合：标液温度已知（15°C），探头进入后温度按
 * T(t)=A+B·e^(-t/τ) 趋近。对 τ 做网格搜索，A、B 用最小二乘解析解。
 * 渐近值 A=15+偏置 —— 温度偏置锚点由此直接测得，τ 给出结壳度估计。
 */
function fitStep(samples: { t: number; v: number }[]): { A: number; tau: number } | null {
  if (samples.length < 10) return null;
  const t0 = samples[0].t;
  const pts = samples.map(s => ({ t: s.t - t0, v: s.v }));
  let best: { sse: number; A: number; tau: number } | null = null;
  for (let tau = 0.3; tau <= 8; tau *= 1.05) {
    let n = 0, sy = 0, sx = 0, sxx = 0, sxy = 0;
    for (const p of pts) {
      const x = Math.exp(-p.t / tau);
      n++; sy += p.v; sx += x; sxx += x * x; sxy += x * p.v;
    }
    const det = n * sxx - sx * sx;
    if (Math.abs(det) < 1e-9) continue;
    const B = (n * sxy - sx * sy) / det;
    const A = (sy - B * sx) / n;
    let sse = 0;
    for (const p of pts) {
      const r = p.v - (A + B * Math.exp(-p.t / tau));
      sse += r * r;
    }
    if (!best || sse < best.sse) best = { sse, A, tau };
  }
  return best ? { A: best.A, tau: best.tau } : null;
}

function finalizeStd(d: DiveState, cSamples: number[], tSamples: { t: number; v: number }[]) {
  const rStd = mean(cSamples);
  const head = mean(tSamples.slice(0, 5).map(s => s.v));
  let tauHat: number | null = null;
  let fHat: number | null = null;
  let biasT: number | null = null;
  if (Math.abs(head - MODEL.stdT) > 1.5) {
    const fit = fitStep(tSamples);
    if (fit && Number.isFinite(fit.A)) {
      biasT = fit.A - MODEL.stdT;
      tauHat = fit.tau;
      fHat = Math.min(Math.max((tauHat - MODEL.tauBase) / MODEL.tauK, 0), 1);
    }
  }
  // 增益锚点需要零偏：取既有零偏锚点（出发前检查 + 历次空白）的插值
  const bInterp = interp(offsetAnchorsOf(d.events), d.t, GROWTH.offset);
  const bUsed = bInterp ? bInterp.value : MODEL.kOff * d.F;
  const dBlank = bInterp ? bInterp.d : 30;
  const ev: StdEvent = {
    kind: 'std', id: ++d.eventSeq, t: d.t, x: d.x,
    rStd,
    gain: (rStd - bUsed) / MODEL.stdC,
    gainSigma: 0.006 + 0.0015 * Math.min(dBlank, 30),
    fHat, biasT, tauHat, bUsed,
  };
  d.events.push(ev);
  // 标液的热扰动在回到海水后仍需 3τ 恢复——温度通道在此期间不可用
  d.recoveryUntil = d.t + RECOVERY_TAU_FACTOR * (tauHat ?? 2.5);
}

export function stepDive(d: DiveState) {
  if (d.status === 'done') return;
  d.tickCount += 1;
  d.t += MODEL.dt;

  const rBase = d.mode === 'sea' ? MODEL.rSea : d.mode === 'blank' ? MODEL.rBlank : MODEL.rStd;
  // 结壳速率有缓慢的随机起伏——远距离插值因此真正不可靠
  const r = rBase * (1 + 0.35 * Math.sin(d.t * 0.9 + d.phase));
  d.F = Math.min(1, d.F + r * MODEL.dt);

  const envT = d.mode === 'std' ? MODEL.stdT : d.mode === 'blank' ? MODEL.blankT : truthT(d.routeKind, d.x);
  const tau = MODEL.tauBase + MODEL.tauK * d.F;
  d.tLag += ((envT - d.tLag) / tau) * MODEL.dt;

  const tRead = d.tLag + MODEL.kT * d.coefT * d.F + randn(d) * MODEL.noiseT;
  const envC = d.mode === 'std' ? MODEL.stdC : d.mode === 'blank' ? MODEL.blankC : truthC(d.routeKind, d.x);
  const cRead = (1 - MODEL.kGain * d.coefGain * d.F) * envC + MODEL.kOff * d.coefOff * d.F + randn(d) * MODEL.noiseC;

  if (d.busy > 0 && d.pending) {
    d.busy -= MODEL.dt;
    d.pending.cSamples.push(cRead);
    d.pending.tSamples.push({ t: d.t, v: tRead });
    if (d.busy <= 0) {
      if (d.pending.type === 'blank') finalizeBlank(d, d.pending.cSamples);
      else finalizeStd(d, d.pending.cSamples, d.pending.tSamples);
      d.pending = null;
      d.mode = 'sea';
      d.status = 'sailing';
    }
  } else {
    // 原始日志：仅记录航行中的读数；校准期间的读数归入校准事件，不混入航线序列
    if (d.tickCount % 2 === 0) {
      d.series.push({ t: d.t, x: d.x, tRaw: tRead, cRaw: cRead });
    }
    d.x = Math.min(MODEL.xMax, d.x + MODEL.speed * MODEL.dt);
  }

  if (d.x >= MODEL.xMax) finishDive(d, '航线扫测完成');
  else if (d.t >= MODEL.timeBudget) finishDive(d, '任务时间耗尽，未完成的区段无数据');
}
