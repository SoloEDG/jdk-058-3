// UI 冒烟测试：用 esbuild 打包后 renderToString，验证各屏初始渲染不抛错
import { renderToString } from 'react-dom/server';
import { Briefing } from '../src/ui/Briefing.tsx';
import { DiveScreen } from '../src/ui/DiveScreen.tsx';
import { AnalysisScreen } from '../src/ui/AnalysisScreen.tsx';
import { ResultsScreen } from '../src/ui/ResultsScreen.tsx';
import { createDive, stepDive, startBlank, startStandard, deployBottle, type SensorCoefs } from '../src/model/sim.ts';
import { analyze } from '../src/model/correct.ts';
import type { DiveState } from '../src/model/types.ts';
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
const plan: Plan[] = [
  { atX: 150, type: 'blank' }, { atX: 300, type: 'std' }, { atX: 450, type: 'bottle' },
  { atX: 500, type: 'blank' }, { atX: 650, type: 'std' }, { atX: 780, type: 'bottle' },
  { atX: 880, type: 'std' },
];
const dives = [runDive(1, 'warm', plan, coefs, 42), runDive(2, 'flat', plan, coefs, 173)];
const analyses = dives.map(analyze);
const noop = () => {};

let fail = 0;
const render = (name: string, el: Parameters<typeof renderToString>[0]) => {
  try {
    const html = renderToString(el);
    console.log(`PASS  ${name} (${html.length} bytes)`);
  } catch (err) {
    fail++;
    console.log(`FAIL  ${name}: ${err}`);
  }
};

render('Briefing', <Briefing onStart={noop} />);
render('DiveScreen', <DiveScreen routeId={1} kind="warm" seed={42} coefs={coefs} onDone={noop} />);
render(
  'AnalysisScreen',
  <AnalysisScreen
    dives={dives} analyses={analyses}
    conclusions={['real', null]}
    setConclusion={noop} onSubmit={noop} onExportJSON={noop} onExportCSV={noop}
  />,
);
render(
  'ResultsScreen',
  <ResultsScreen
    kinds={['warm', 'flat']} dives={dives} analyses={analyses}
    conclusions={['real', 'drift']}
    onRestart={noop} onExportJSON={noop} onExportCSV={noop}
  />,
);

process.exit(fail ? 1 : 0);
