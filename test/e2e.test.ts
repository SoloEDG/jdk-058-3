// 端到端：完整对局流程（下潜→分析→结论→计分）
import { createDive, stepDive, startBlank, startStandard, deployBottle, type SensorCoefs } from '../src/model/sim.ts';
import { analyze } from '../src/model/correct.ts';
import { scoreRoute } from '../src/model/score.ts';
import type { Conclusion, DiveState } from '../src/model/types.ts';
import type { RouteKind } from '../src/model/constants.ts';

interface Plan { atX: number; type: 'blank' | 'std' | 'bottle'; }
function runDive(routeId: number, kind: RouteKind, plan: Plan[], coefs: SensorCoefs, seed: number): DiveState {
  const d = createDive(routeId, kind, seed, coefs);
  const queue = [...plan];
  let guard = 0;
  while (d.status !== 'done' && guard++ < 20000) {
    if (d.status === 'sailing' && queue.length && d.x >= queue[0].atX) {
      const a = queue.shift()!;
      if (a.type === 'blank') startBlank(d);
      else if (a.type === 'std') startStandard(d);
      else deployBottle(d);
    }
    stepDive(d);
  }
  return d;
}

const coefs: SensorCoefs = { coefT: 1.06, coefOff: 0.94, coefGain: 1.1 };
const good: Plan[] = [
  { atX: 150, type: 'blank' }, { atX: 300, type: 'std' }, { atX: 450, type: 'bottle' },
  { atX: 500, type: 'blank' }, { atX: 650, type: 'std' }, { atX: 780, type: 'bottle' },
  { atX: 880, type: 'std' },
];

let fail = 0;
const check = (name: string, cond: boolean, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  if (!cond) fail++;
};

function playGame(kinds: [RouteKind, RouteKind], plan: Plan[], conclusions: [Conclusion, Conclusion]) {
  const dives = kinds.map((k, i) => runDive(i + 1, k, plan, coefs, 777 + i * 131));
  const analyses = dives.map(analyze);
  const total = dives.reduce((acc, _d, i) => {
    const truth = kinds[i] === 'warm' ? 'real' as const : 'drift' as const;
    return acc + scoreRoute(truth, analyses[i].provable, conclusions[i]).score;
  }, 0);
  return { dives, analyses, total };
}

{
  const g = playGame(['warm', 'flat'], good, ['real', 'drift']);
  check('充分校准+正确结论 → 满分 200', g.total === 200, `got ${g.total}`);
}
{
  const g = playGame(['flat', 'warm'], good, ['drift', 'real']);
  check('航线顺序打乱后仍可满分', g.total === 200, `got ${g.total}`);
}
{
  const g = playGame(['warm', 'flat'], [], ['insufficient', 'insufficient']);
  check('完全不校准+诚实作答 → 160', g.total === 160, `got ${g.total}`);
}
{
  const g = playGame(['warm', 'flat'], [], ['real', 'drift']);
  check('不校准却硬下结论 → 低分', g.total <= 50, `got ${g.total}`);
}
{
  const g = playGame(['warm', 'flat'], good, ['insufficient', 'insufficient']);
  check('校准充分但过于保守 → 60', g.total === 60, `got ${g.total}`);
}

console.log(fail ? `\n${fail} 项未通过` : '\n全部通过');
process.exit(fail ? 1 : 0);
