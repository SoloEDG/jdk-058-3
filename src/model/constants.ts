// 下潜校准实验 · 核心模型常量
export const MODEL = {
  dt: 0.1,            // 仿真步长（分钟）
  timeBudget: 75,     // 单次下潜时间预算（分钟）
  xMax: 1000,         // 航线长度（米）
  speed: 20,          // 航速（米/分钟）
  f0: 0.05,           // 出发前结壳度（出发前检查已知）
  rSea: 0.011,        // 海水中结壳速率（/分钟）
  rBlank: 0.003,      // 空白液中结壳速率（/分钟）
  rStd: 0,            // 标液中结壳速率（/分钟）——进入标液改变结壳速率
  tauBase: 0.4,       // 温度迟滞时间常数基数（分钟）
  tauK: 5,            // 结壳对迟滞的放大系数
  kT: 0.55,           // 名义温度偏置系数（°C / 结壳度）
  kOff: 1.5,          // 名义化学零偏系数（a.u. / 结壳度）
  kGain: 0.28,        // 名义化学增益衰减系数（/结壳度）
  stdC: 150,          // 标液浓度（已知）
  stdT: 15,           // 标液温度（已知，°C）
  blankC: 0,          // 空白液浓度（已知）
  blankT: 12,         // 空白液温度（不作为校准依据）
  noiseT: 0.02,       // 温度读数噪声 σ
  noiseC: 0.15,       // 化学读数噪声 σ
  blankDur: 2,        // 空白校准耗时（分钟）
  stdDur: 3,          // 标液校准耗时（分钟）
  standards: 3,       // 每次下潜标液份数（有限）
  bottles: 2,         // 每次下潜封存瓶数（有限）
  baseT: 12,          // 环境本底温度
  baseC: 100,         // 环境本底化学浓度
} as const;

export type RouteKind = 'warm' | 'flat';

const bump = (x: number, mu: number, w: number) => Math.exp(-(((x - mu) / w) ** 2));

/** 真实环境温度：暖水团航线在中段穿过一团热水 */
export function truthT(kind: RouteKind, x: number): number {
  return MODEL.baseT + (kind === 'warm' ? 2.2 * bump(x, 520, 140) : 0);
}

/** 真实环境化学浓度：暖水团伴随轻度化学亏损 */
export function truthC(kind: RouteKind, x: number): number {
  return MODEL.baseC - (kind === 'warm' ? 6 * bump(x, 520, 170) : 0);
}
