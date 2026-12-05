import { useState } from 'react';
import type { Conclusion, DiveState } from '../model/types.ts';
import type { Analysis } from '../model/correct.ts';
import { LineChart, type ChartMarker, type ChartZone } from './LineChart.tsx';
import { ReviewPanel } from './ReviewPanel.tsx';
import { SEG_STATUS_TEXT, HYP_STATUS_TEXT, f1, f2 } from './lib.ts';

interface Props {
  dives: DiveState[];
  analyses: Analysis[];
  conclusions: (Conclusion | null)[];
  setConclusion: (route: number, c: Conclusion) => void;
  onSubmit: () => void;
  onExportJSON: () => void;
  onExportCSV: () => void;
}

function zonesOf(a: Analysis): ChartZone[] {
  const zones: ChartZone[] = [];
  let start: number | null = null;
  for (const p of a.corrected) {
    if (p.disturbed && start === null) start = p.x;
    if (!p.disturbed && start !== null) {
      zones.push({ x0: start, x1: p.x, color: 'rgba(255,209,102,0.10)' });
      start = null;
    }
  }
  if (start !== null) zones.push({ x0: start, x1: 1000, color: 'rgba(255,209,102,0.10)' });
  return zones;
}

function RouteAnalysis({ dive, a, conclusion, setConclusion }: {
  dive: DiveState;
  a: Analysis;
  conclusion: Conclusion | null;
  setConclusion: (c: Conclusion) => void;
}) {
  const sea = a.corrected.filter(p => !p.disturbed);
  const markersT: ChartMarker[] = dive.events.map(e => ({
    x: e.x,
    y: e.kind === 'bottle' ? e.trueT : undefined,
    label: e.kind === 'blank' ? `空${e.id}` : e.kind === 'std' ? `标${e.id}` : `瓶${e.id}`,
    color: e.kind === 'blank' ? '#8fd3ff' : e.kind === 'std' ? '#ffd166' : '#7dffb2',
  }));
  const markersC: ChartMarker[] = dive.events.map(e => ({
    x: e.x,
    y: e.kind === 'bottle' ? e.trueC : undefined,
    label: e.kind === 'blank' ? `空${e.id}` : e.kind === 'std' ? `标${e.id}` : `瓶${e.id}`,
    color: e.kind === 'blank' ? '#8fd3ff' : e.kind === 'std' ? '#ffd166' : '#7dffb2',
  }));
  const zones = zonesOf(a);
  const tempOpen = a.hypotheses.temp.every(h => h.status === 'open');
  const chemOpen = a.hypotheses.chem.every(h => h.status === 'open');

  return (
    <div className="route-analysis">
      <h3>温度剖面</h3>
      <LineChart
        yLabel="°C"
        zones={zones}
        band={{ pts: sea.map(p => ({ x: p.x, y0: p.tCorr - p.tBand, y1: p.tCorr + p.tBand })), color: 'rgba(125,255,178,0.12)' }}
        series={[
          { pts: a.corrected.map(p => ({ x: p.x, y: p.tRaw })), color: 'rgba(255,138,122,0.55)', width: 1 },
          { pts: sea.map(p => ({ x: p.x, y: p.tCorr })), color: '#7dffb2', width: 1.8 },
        ]}
        markers={markersT}
      />
      <p className="legend">
        <span className="sw raw" /> 原始读数（不可变）　<span className="sw corr" /> 校正后 ±不确定带
        <span className="sw zone" /> 标液热恢复窗口（温度通道不可用）　● 校准/采样事件　★ 封存瓶真值
      </p>
      <h3>化学剖面</h3>
      <LineChart
        yLabel="a.u."
        zones={zones}
        band={{ pts: sea.map(p => ({ x: p.x, y0: p.cCorr - p.cBand, y1: p.cCorr + p.cBand })), color: 'rgba(125,255,178,0.12)' }}
        series={[
          { pts: a.corrected.map(p => ({ x: p.x, y: p.cRaw })), color: 'rgba(143,211,255,0.5)', width: 1 },
          { pts: sea.map(p => ({ x: p.x, y: p.cCorr })), color: '#7dffb2', width: 1.8 },
        ]}
        markers={markersC}
      />

      <h3>假设检验</h3>
      {tempOpen && <p className="conflict">⚠ 温度证据允许互相冲突的解释：两种假设均无法排除。</p>}
      {chemOpen && <p className="conflict">⚠ 化学证据允许互相冲突的解释：两种假设均无法排除。</p>}
      <div className="hyp-grid">
        {[...a.hypotheses.temp, ...a.hypotheses.chem].map(h => (
          <div className={`hyp ${h.status}`} key={h.id}>
            <header><span className={`chip ${h.status}`}>{HYP_STATUS_TEXT[h.status]}</span> {h.label}</header>
            <p>{h.reason}</p>
          </div>
        ))}
      </div>

      <h3>历史区段可校正性</h3>
      <table className="segments">
        <thead>
          <tr><th>区段</th><th>温度</th><th>说明</th><th>化学</th><th>说明</th></tr>
        </thead>
        <tbody>
          {a.segments.map(s => (
            <tr key={s.i}>
              <td>{Math.round(s.x0)}–{Math.round(s.x1)} m</td>
              <td><span className={`chip seg-${s.tStatus}`}>{SEG_STATUS_TEXT[s.tStatus]}</span></td>
              <td>{s.tNote}</td>
              <td><span className={`chip seg-${s.cStatus}`}>{SEG_STATUS_TEXT[s.cStatus]}</span></td>
              <td>{s.cNote}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>本航线结论</h3>
      <div className="conclusion">
        {([
          ['real', '真实环境梯度', '沿途变化是真实水体（暖水团/真实化学变化）'],
          ['drift', '结壳漂移假象', '环境全程平缓，读数变化来自探头结壳'],
          ['insufficient', '证据不足', '现有校准证据同时允许两种解释，无法定论'],
        ] as [Conclusion, string, string][]).map(([val, label, desc]) => (
          <label key={val} className={conclusion === val ? 'chosen' : ''}>
            <input type="radio" checked={conclusion === val} onChange={() => setConclusion(val)} />
            <b>{label}</b>
            <small>{desc}</small>
          </label>
        ))}
      </div>
    </div>
  );
}

export function AnalysisScreen({ dives, analyses, conclusions, setConclusion, onSubmit, onExportJSON, onExportCSV }: Props) {
  const [tab, setTab] = useState(0);
  const ready = conclusions.every(c => c !== null);
  const [a0, a1] = analyses;
  return (
    <div className="analysis">
      <h2>数据分析</h2>
      <p className="premise">
        两次下潜终点读数：航线一 {a0.endT !== null ? `${f2(a0.endT)} °C / ${f1(a0.endC ?? 0)} a.u.` : '—'}，
        航线二 {a1.endT !== null ? `${f2(a1.endT)} °C / ${f1(a1.endC ?? 0)} a.u.` : '—'} ——
        <b>终点几乎相同，分歧在沿途历史</b>。其中一条穿过暖水团，一条全程平缓但探头漂移。
      </p>
      <div className="tabs">
        {['航线一', '航线二', '回看与下载'].map((t, i) => (
          <button key={t} className={tab === i ? 'active' : ''} onClick={() => setTab(i)}>{t}</button>
        ))}
      </div>
      {tab < 2 ? (
        <RouteAnalysis
          dive={dives[tab]}
          a={analyses[tab]}
          conclusion={conclusions[tab]}
          setConclusion={c => setConclusion(tab, c)}
        />
      ) : (
        <ReviewPanel dives={dives} analyses={analyses} />
      )}
      <div className="submit-bar">
        <button onClick={onExportJSON}>下载 JSON</button>
        <button onClick={onExportCSV}>下载 CSV</button>
        <button className="primary" disabled={!ready} onClick={onSubmit}>
          {ready ? '提交两条航线的结论' : '请先在两条航线页各选一个结论'}
        </button>
      </div>
    </div>
  );
}
