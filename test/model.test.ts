// 模型行为测试：node --experimental-strip-types test/model.test.ts
import { createDive, stepDive, startBlank, startStandard, deployBottle, type SensorCoefs } from '../src/model/sim.ts';
import { analyze } from '../src/model/correct.ts';
import type { DiveState } from '../src/model/types.ts';
import type { RouteKind } from '../src/model/constants.ts';

interface Plan { atX: number; type: 'blank' | 'std' | 'bottle'; }

function runDive(kind: RouteKind, plan: Plan[], coefs: SensorCoefs, seed = 42): DiveState {
  const d = createDive(kind === 'warm' ? 1 : 2, kind, seed, coefs);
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

const policies: Record<string, Plan[]> = {
  good: [
    { atX: 150, type: 'blank' }, { atX: 300, type: 'std' }, { atX: 450, type: 'bottle' },
    { atX: 500, type: 'blank' }, { atX: 650, type: 'std' }, { atX: 780, type: 'bottle' },
    { atX: 880, type: 'std' },
  ],
  lazy: [],
  endOnly: [{ atX: 850, type: 'blank' }, { atX: 920, type: 'std' }],
  blanksOnly: [{ atX: 200, type: 'blank' }, { atX: 400, type: 'blank' }, { atX: 600, type: 'blank' }, { atX: 800, type: 'blank' }],
  stdOnly: [{ atX: 250, type: 'std' }, { atX: 500, type: 'std' }, { atX: 750, type: 'std' }],
};

// 各策略下预期的可证结论：[暖水团航线, 平缓航线]
const expect: Record<string, [string, string]> = {
  good: ['real', 'drift'],               // 充足校准：两条航线都可证
  lazy: ['insufficient', 'insufficient'],
  endOnly: ['real', 'insufficient'],     // 后测标液：局部暖峰仍可证，但无法证明"全程平缓"
  blanksOnly: ['insufficient', 'insufficient'],
  stdOnly: ['real', 'insufficient'],     // 只做标液：温度可证，化学增益缺空白约束
};

let fail = 0;
const check = (name: string, cond: boolean, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  if (!cond) fail++;
};

for (const [name, plan] of Object.entries(policies)) {
  const warm = runDive('warm', plan, coefs);
  const flat = runDive('flat', plan, coefs);
  const aW = analyze(warm), aF = analyze(flat);
  const dT = Math.abs((aW.endT ?? 0) - (aF.endT ?? 0));
  const dC = Math.abs((aW.endC ?? 0) - (aF.endC ?? 0));
  console.log(`\n== 策略 ${name} ==  终点差 ΔT=${dT.toFixed(3)}°C ΔC=${dC.toFixed(2)}a.u.`);
  console.log(`   warm: provable=${aW.provable}  flat: provable=${aF.provable}`);
  const midW = aW.corrected.filter(p => p.x > 320 && p.x < 720);
  const midF = aF.corrected.filter(p => p.x > 320 && p.x < 720);
  if (midW.length && midF.length) {
    console.log(`   warm 中段带: T±${(midW.reduce((a, p) => a + p.tBand, 0) / midW.length).toFixed(2)} C±${(midW.reduce((a, p) => a + p.cBand, 0) / midW.length).toFixed(1)}`);
    console.log(`   flat 中段带: T±${(midF.reduce((a, p) => a + p.tBand, 0) / midF.length).toFixed(2)} C±${(midF.reduce((a, p) => a + p.cBand, 0) / midF.length).toFixed(1)}`);
  }
  check(`${name}: 终点读数几乎相同`, dT < 0.1 && dC < 1.0, `ΔT=${dT.toFixed(3)} ΔC=${dC.toFixed(2)}`);
  check(`${name}: 暖水团航线 → ${expect[name][0]}`, aW.provable === expect[name][0], `got ${aW.provable}`);
  check(`${name}: 平缓航线 → ${expect[name][1]}`, aF.provable === expect[name][1], `got ${aF.provable}`);
}

// 回看结构检查
{
  const d = runDive('warm', policies.good, coefs);
  const a = analyze(d);
  check('回看: 每个事件都有前后状态', a.review.length === d.events.length && a.review.every(r => r.pre && r.post));
  check('回看: 存在校准事件', d.events.some(e => e.kind === 'std') && d.events.some(e => e.kind === 'blank'));
  check('封存瓶: 两只瓶都有真值参照', d.bottles.length === 2 && d.bottles.every(b => Number.isFinite(b.trueT) && Number.isFinite(b.trueC)));
  const okSeg = a.segments.filter(s => s.tStatus === 'ok').length;
  console.log(`   good 策略可校正温度区段: ${okSeg}/10`);
  check('good: 多数区段可校正', okSeg >= 6, `${okSeg}/10`);
}

console.log(fail ? `\n${fail} 项未通过` : '\n全部通过');
process.exit(fail ? 1 : 0);
