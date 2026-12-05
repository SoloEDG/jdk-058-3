import type { RouteKind } from './constants.ts';

/** 原始读数序列点（校准动作期间不记录，保持原始日志的"当时水体"语义） */
export interface SeriesPoint {
  t: number;      // 任务时钟（分钟）
  x: number;      // 位置（米）
  tRaw: number;   // 温度原始读数
  cRaw: number;   // 化学原始读数
}

export interface BlankEvent {
  kind: 'blank';
  id: number;
  t: number;
  x: number;
  offset: number;   // 实测化学零偏
  sigma: number;
}

export interface StdEvent {
  kind: 'std';
  id: number;
  t: number;
  x: number;
  rStd: number;          // 标液化学读数（真值 150）
  gain: number;          // 由标液+零偏推出的增益锚点
  gainSigma: number;
  fHat: number | null;   // 由热阶跃响应估计的结壳度（热平衡太差时为 null）
  biasT: number | null;  // 对应温度偏置锚点
  tauHat: number | null; // 估计迟滞时间常数
  bUsed: number;         // 计算增益时采用的零偏插值
}

export interface BottleEvent {
  kind: 'bottle';
  id: number;
  t: number;
  x: number;
  trueT: number;   // 封存水体的真实温度（一次性参照）
  trueC: number;   // 封存水体的真实浓度
  biasT: number;   // 由参考温度计推出的温度偏置锚点
}

export type DiveEvent = BlankEvent | StdEvent | BottleEvent;

export interface DiveState {
  routeId: number;
  routeKind: RouteKind;
  t: number;
  x: number;
  F: number;        // 真实结壳度（玩家不可见）
  tLag: number;     // 温度敏感面的迟滞状态
  mode: 'sea' | 'blank' | 'std';
  busy: number;     // 剩余校准耗时
  pending: null | { type: 'blank' | 'std'; cSamples: number[]; tSamples: { t: number; v: number }[] };
  recoveryUntil: number; // 标液热扰动的恢复截止时刻（温度通道不可用）
  standardsLeft: number;
  bottlesLeft: number;
  series: SeriesPoint[];
  events: DiveEvent[];
  bottles: BottleEvent[];
  status: 'sailing' | 'calibrating' | 'done';
  endReason: string | null;
  // 本航次传感器的隐含个体系数（对标称值的偏离，玩家不可见）
  coefT: number;
  coefOff: number;
  coefGain: number;
  rngState: number;
  tickCount: number;
  eventSeq: number;
  phase: number;  // 结壳速率起伏的相位
}

export type Conclusion = 'real' | 'drift' | 'insufficient';

/** 标液事件的热恢复窗口：事件结束后的 3τ 分钟内温度通道被扰动 */
export const RECOVERY_TAU_FACTOR = 3;
