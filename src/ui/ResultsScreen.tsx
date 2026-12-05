import type { Conclusion, DiveState } from '../model/types.ts';
import type { Analysis } from '../model/correct.ts';
import { scoreRoute } from '../model/score.ts';
import { truthT, truthC, MODEL } from '../model/constants.ts';
import { LineChart } from './LineChart.tsx';
import { f1, f2 } from './lib.ts';

interface Props {
  kinds: [DiveState['routeKind'], DiveState['routeKind']];
  dives: DiveState[];
  analyses: Analysis[];
  conclusions: (Conclusion | null)[];
  onRestart: () => void;
  onExportJSON: () => void;
  onExportCSV: () => void;
}

const CONCLUSION_TEXT: Record<Conclusion, string> = {
  real: '真实环境梯度',
  drift: '结壳漂移假象',
  insufficient: '证据不足',
};

export function ResultsScreen({ kinds, dives, analyses, conclusions, onRestart, onExportJSON, onExportCSV }: Props) {
  const routeScores = dives.map((d, i) => {
    const truth = kinds[i] === 'warm' ? 'real' as const : 'drift' as const;
    return { truth, ...scoreRoute(truth, analyses[i].provable, conclusions[i] ?? 'insufficient') };
  });
  const total = routeScores.reduce((a, s) => a + s.score, 0);
  const comment =
    total >= 180 ? '校准设计优秀：两条航线都给出了可证结论。' :
    total >= 130 ? '表现良好：大部分结论有证据支撑。' :
    total >= 80 ? '部分结论缺乏证据——检查校准锚点的分布。' :
    '校准策略需要改进：锚点太少或分布不当时，历史区段无法校正。';

  return (
    <div className="results">
      <h2>结算 · 真相揭晓</h2>
      {dives.map((d, i) => {
        const s = routeScores[i];
        const a = analyses[i];
        const sea = a.corrected.filter(p => !p.disturbed);
        const truthTLine = d.series.map(p => ({ x: p.x, y: truthT(kinds[i], p.x) }));
        const truthCLine = d.series.map(p => ({ x: p.x, y: truthC(kinds[i], p.x) }));
        return (
          <section key={d.routeId} className="result-route">
            <h3>
              航线{d.routeId === 1 ? '一' : '二'} · 真相：{kinds[i] === 'warm' ? '暖水团航线' : '平缓航线（读数变化全部来自结壳漂移）'}
            </h3>
            <p>
              你的结论：<b>{CONCLUSION_TEXT[conclusions[i] ?? 'insufficient']}</b>
              可证结论：<b>{a.provable === 'real' ? '真实环境梯度' : a.provable === 'drift' ? '结壳漂移假象' : '证据不足'}</b>
              得分：<b>{s.score}</b>（{s.verdict}）
            </p>
            <LineChart
              yLabel="°C"
              height={170}
              series={[
                { pts: a.corrected.map(p => ({ x: p.x, y: p.tRaw })), color: 'rgba(255,138,122,0.4)', width: 1 },
                { pts: sea.map(p => ({ x: p.x, y: p.tCorr })), color: '#7dffb2', width: 1.6 },
                { pts: truthTLine, color: '#ffffff', dash: [5, 4], width: 1.4 },
              ]}
            />
            <LineChart
              yLabel="a.u."
              height={170}
              series={[
                { pts: a.corrected.map(p => ({ x: p.x, y: p.cRaw })), color: 'rgba(143,211,255,0.4)', width: 1 },
                { pts: sea.map(p => ({ x: p.x, y: p.cCorr })), color: '#7dffb2', width: 1.6 },
                { pts: truthCLine, color: '#ffffff', dash: [5, 4], width: 1.4 },
              ]}
            />
            <p className="legend"><span className="sw truth" /> 真实环境（虚线）　<span className="sw corr" /> 你的校正曲线</p>
          </section>
        );
      })}
      <section className="total">
        <h3>总分：{total} / 200</h3>
        <p>{comment}</p>
        <details>
          <summary>参考：一次充分的校准设计</summary>
          <ul>
            <li>标液只有 {MODEL.standards} 份：分散布置在航线约 1/4、1/2、3/4 处，让每段历史都被锚点夹住（内插），而不是挤在一头。</li>
            <li>标液给出增益与温度偏置，但增益锚点需要临近的空白提供零偏——空白与标液应成对出现。</li>
            <li>标液的热扰动会让温度通道在 3τ 内不可用：避开你最想测准的区段再做标液。</li>
            <li>封存瓶是真值参照：放在校正模型最可能出错的中段，用来检验而不是替代校准。</li>
            <li>后测的标液无法救回早期历史：只在终点附近校准，早期区段只能靠外推，不确定带会宽到无法定论。</li>
          </ul>
        </details>
        <div className="submit-bar">
          <button onClick={onExportJSON}>下载完整记录 JSON</button>
          <button onClick={onExportCSV}>下载剖面 CSV</button>
          <button className="primary" onClick={onRestart}>重新开局</button>
        </div>
      </section>
    </div>
  );
}
