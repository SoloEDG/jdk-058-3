import type { Conclusion } from './types.ts';

export interface RouteScore { score: number; verdict: string }

export function scoreRoute(
  truth: 'real' | 'drift',
  provable: 'real' | 'drift' | 'insufficient',
  c: Conclusion,
): RouteScore {
  if (c === truth && provable === truth) return { score: 100, verdict: '证据充分，结论正确' };
  if (c === 'insufficient' && provable === 'insufficient') return { score: 80, verdict: '证据确实不足——诚实的判断' };
  if (c === 'insufficient') return { score: 30, verdict: '证据足够，但过于保守' };
  if (c === truth) return { score: 25, verdict: '结论正确，但证据不足（侥幸命中）' };
  return { score: 0, verdict: '结论与证据/事实不符' };
}
