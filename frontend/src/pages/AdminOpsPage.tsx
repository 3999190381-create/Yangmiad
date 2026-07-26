import { useEffect, useState } from "react";
import { ApiError } from "../api/client";
import { getOpsOverview, type OpsOverview, type OpsTrendPoint } from "../api/admin";
import { AdminListStatus } from "../components/AdminListStatus";
import { useToast } from "../context/ToastContext";

const POLL_MS = 12_000;

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function formatDelta(delta: number | null | undefined, unit = "人"): string {
  if (delta == null) return "较上一小时 —";
  if (delta === 0) return "较上一小时 持平";
  const sign = delta > 0 ? "+" : "";
  return `较上一小时 ${sign}${delta} ${unit}`;
}

function formatWait(sec: number | null): string {
  if (sec == null) return "—";
  if (sec < 60) return `${Math.round(sec)}秒`;
  return `${Math.round(sec / 60)}分${Math.round(sec % 60)}秒`;
}

function ActivityChart({ points }: { points: OpsTrendPoint[] }) {
  const w = 560;
  const h = 220;
  const pad = { t: 16, r: 12, b: 28, l: 36 };
  const innerW = w - pad.l - pad.r;
  const innerH = h - pad.t - pad.b;
  const series = points.length
    ? points
    : [{ ts: new Date().toISOString(), online: 0, playing: 0, queue: 0 }];
  const maxY = Math.max(1, ...series.map((p) => Math.max(p.online, p.playing)));

  function xAt(i: number) {
    if (series.length <= 1) return pad.l + innerW / 2;
    return pad.l + (i / (series.length - 1)) * innerW;
  }
  function yAt(v: number) {
    return pad.t + innerH - (v / maxY) * innerH;
  }
  function pathFor(key: "online" | "playing") {
    return series
      .map((p, i) => `${i === 0 ? "M" : "L"} ${xAt(i).toFixed(1)} ${yAt(p[key]).toFixed(1)}`)
      .join(" ");
  }

  const yTicks = [0, Math.ceil(maxY / 2), maxY];

  return (
    <svg className="ops-chart-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="近60分钟活跃趋势">
      {yTicks.map((t) => (
        <g key={t}>
          <line
            x1={pad.l}
            x2={w - pad.r}
            y1={yAt(t)}
            y2={yAt(t)}
            className="ops-chart-grid"
          />
          <text x={pad.l - 8} y={yAt(t) + 4} className="ops-chart-axis" textAnchor="end">
            {t}
          </text>
        </g>
      ))}
      <path d={pathFor("online")} className="ops-chart-line online" fill="none" />
      <path d={pathFor("playing")} className="ops-chart-line playing" fill="none" />
      {series.length > 0 && (
        <>
          <circle cx={xAt(series.length - 1)} cy={yAt(series[series.length - 1].online)} r="3.5" className="ops-chart-dot online" />
          <circle cx={xAt(series.length - 1)} cy={yAt(series[series.length - 1].playing)} r="3.5" className="ops-chart-dot playing" />
        </>
      )}
      <text x={pad.l} y={h - 6} className="ops-chart-axis">
        近60分钟
      </text>
      <text x={w - pad.r} y={h - 6} className="ops-chart-axis" textAnchor="end">
        现在
      </text>
    </svg>
  );
}

export function AdminOpsPage() {
  const { toast } = useToast();
  const [data, setData] = useState<OpsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);

  async function load(silent = false) {
    if (!silent) setLoading(true);
    try {
      const next = await getOpsOverview();
      setData(next);
      setReady(true);
    } catch (e) {
      if (!silent) toast(e instanceof ApiError ? e.message : "加载运营总览失败");
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    load().catch(() => undefined);
    const timer = window.setInterval(() => {
      load(true).catch(() => undefined);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, []);

  if (!ready || !data) {
    return (
      <div className="page">
        <AdminListStatus loading page message={loading ? "正在加载运营总览…" : "暂无数据"} />
      </div>
    );
  }

  const { kpi, trend, funnel, scenes, alerts, updated_at, scope } = data;
  const maxFunnel = Math.max(1, ...funnel.map((f) => f.count));

  const cards: { label: string; value: string; hint: string }[] = [
    { label: "当前在线", value: String(kpi.online), hint: formatDelta(kpi.online_delta) },
    { label: "当前排队", value: String(kpi.queue), hint: formatDelta(kpi.queue_delta) },
    {
      label: "正在对局",
      value: String(kpi.playing_people),
      hint: `${kpi.playing_matches} 场进行中 · ${formatDelta(kpi.playing_delta, "场")}`,
    },
    { label: "今日新增", value: String(kpi.today_new), hint: "今日新注册参与者" },
    { label: "今日完成人数", value: String(kpi.today_completed), hint: "今日完成全部必做场景" },
  ];

  return (
    <div className="page ops-page">
      <div className="ops-meta">
        <span>{scope === "team" ? "团队范围" : "全平台"}</span>
        <span>最后更新于 {formatTime(updated_at)}</span>
        <span>约每 12 秒自动刷新</span>
      </div>

      <div className="statgrid ops-kpi">
        {cards.map((c) => (
          <div className="stat card" key={c.label}>
            <span>{c.label}</span>
            <b>{c.value}</b>
            <em>{c.hint}</em>
          </div>
        ))}
      </div>

      <div className="ops-row-2">
        <section className="card ops-panel">
          <div className="ops-panel-head">
            <h3>近60分钟平台活跃趋势</h3>
            <div className="ops-legend">
              <i className="online" /> 在线参与者
              <i className="playing" /> 正在进行的对局
            </div>
          </div>
          <ActivityChart points={trend} />
          {trend.length < 2 ? (
            <p className="ops-hint">保持本页打开后将持续采样；约一小时后可看到完整趋势。</p>
          ) : null}
        </section>

        <section className="card ops-panel">
          <div className="ops-panel-head">
            <h3>实验漏斗</h3>
          </div>
          <ul className="ops-funnel">
            {funnel.map((step) => (
              <li key={step.key}>
                <div className="ops-funnel-label">
                  <span>{step.label}</span>
                  <b>
                    {step.count}
                    <small>{step.rate}%</small>
                  </b>
                </div>
                <div className="ops-funnel-bar">
                  <i style={{ width: `${(step.count / maxFunnel) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="ops-row-2 ops-row-bottom">
        <section className="card ops-panel">
          <div className="ops-panel-head">
            <h3>实验运行情况</h3>
          </div>
          <div className="ops-scene-table">
            <div className="ops-scene-head">
              <span>场景</span>
              <span>开放状态</span>
              <span>参与人数</span>
              <span>完成率</span>
              <span>平均等待</span>
              <span>超时率</span>
            </div>
            {scenes.length === 0 ? (
              <AdminListStatus empty emptyText="暂无场景数据" />
            ) : (
              scenes.map((sc) => (
                <div className="ops-scene-row" key={sc.scene_id}>
                  <span>
                    {sc.no ? `${sc.no} ` : ""}
                    {sc.title}
                  </span>
                  <span>
                    <em className={sc.open ? "ops-pill open" : "ops-pill closed"}>
                      {sc.open ? "已开放" : "未开放"}
                    </em>
                  </span>
                  <span>{sc.participants}</span>
                  <span>{sc.completion_rate}%</span>
                  <span>{formatWait(sc.avg_wait_seconds)}</span>
                  <span>{sc.timeout_rate == null ? "—" : `${sc.timeout_rate}%`}</span>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="card ops-panel ops-alerts">
          <div className="ops-panel-head">
            <h3>运行提醒</h3>
          </div>
          <ul>
            {alerts.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
