import type { PersonalityDimension } from "../lib/personalityMeta";

type Props = {
  summaryLabel?: string;
  dimensions: PersonalityDimension[];
  qualityFailed?: boolean;
  note?: string;
};

const SIZE = 220;
const CX = SIZE / 2;
const CY = SIZE / 2;
const MAX_R = 78;
const LEVELS = [0.2, 0.4, 0.6, 0.8, 1];

function polar(i: number, n: number, r: number) {
  const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
  return {
    x: CX + r * Math.cos(angle),
    y: CY + r * Math.sin(angle),
  };
}

function polygonPoints(radii: number[], n: number) {
  return radii
    .map((r, i) => {
      const p = polar(i, n, r);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(" ");
}

export function PersonalityPortrait({
  summaryLabel,
  dimensions,
  qualityFailed,
  note,
}: Props) {
  const n = dimensions.length || 5;
  const scoreRadii = dimensions.map((d) => (Math.max(0, Math.min(5, d.score)) / 5) * MAX_R);
  const scorePoints = polygonPoints(scoreRadii, n);

  return (
    <div className="personality-portrait">
      {(summaryLabel || qualityFailed) && (
        <div className="personality-portrait-head">
          {summaryLabel ? <b>人格画像 · {summaryLabel}</b> : <b>人格画像</b>}
          {qualityFailed ? (
            <div className="quality-fail-banner" role="alert">
              <b>质量检测未通过</b>
              <span>人格结果仅供参考，且可能未解锁博弈实验。</span>
            </div>
          ) : null}
        </div>
      )}
      {note ? <p className="personality-portrait-note">{note}</p> : null}

      <div className="personality-portrait-body">
        <div className="personality-radar-wrap" aria-hidden>
          <svg
            className="personality-radar"
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            width={SIZE}
            height={SIZE}
            role="img"
          >
            <title>五轴人格雷达图</title>
            {LEVELS.map((lv) => (
              <polygon
                key={lv}
                className="personality-radar-grid"
                points={polygonPoints(Array(n).fill(MAX_R * lv), n)}
                fill="none"
              />
            ))}
            {dimensions.map((_, i) => {
              const tip = polar(i, n, MAX_R);
              return (
                <line
                  key={`axis-${i}`}
                  className="personality-radar-axis"
                  x1={CX}
                  y1={CY}
                  x2={tip.x}
                  y2={tip.y}
                />
              );
            })}
            <polygon className="personality-radar-shape" points={scorePoints} />
            {dimensions.map((d, i) => {
              const tip = polar(i, n, MAX_R + 18);
              return (
                <text
                  key={`label-${d.code}`}
                  className="personality-radar-label"
                  x={tip.x}
                  y={tip.y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                >
                  {d.code}
                </text>
              );
            })}
          </svg>
        </div>

        <ul className="personality-dim-list">
          {dimensions.map((d) => (
            <li key={d.code} className="personality-dim-item">
              <div className="personality-dim-top">
                <span className="personality-dim-code">{d.code}</span>
                <div className="personality-dim-names">
                  <b>{d.name}</b>
                  <small>{d.english}</small>
                </div>
                <strong className="personality-dim-score">
                  {d.score.toFixed(1)}
                  <span>/5.0</span>
                </strong>
                <em className="personality-dim-band">{d.band_label}</em>
              </div>
              <p className="personality-dim-explain">{d.band_text || d.general}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
