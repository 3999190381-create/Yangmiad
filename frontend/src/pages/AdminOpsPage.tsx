import { useEffect, useState, type ComponentType } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Swords,
  UserPlus,
  Users,
} from "lucide-react";
import { ApiError } from "../api/client";
import {
  getOpsOverview,
  type OpsAlertEvent,
  type OpsOverview,
  type OpsTrendPoint,
} from "../api/admin";
import { AdminListStatus } from "../components/AdminListStatus";
import type { View } from "../components/AppShell";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { isSuperAdmin } from "../lib/roles";

const POLL_MS = 12_000;

type IconType = ComponentType<{ className?: string; strokeWidth?: number; size?: number }>;

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function formatDelta(delta: number | null | undefined, unit = "人"): string {
  if (delta == null) return "较上一小时 —";
  if (delta === 0) return "较上一小时持平";
  const sign = delta > 0 ? "+" : "";
  return `较上一小时 ${sign}${delta}${unit}`;
}

function formatWait(sec: number | null): string {
  if (sec == null) return "—";
  if (sec < 60) return `${Math.round(sec)}秒`;
  return `${Math.round(sec / 60)}分${Math.round(sec % 60)}秒`;
}

function OpsStatCard({
  title,
  value,
  hint,
  icon: Icon,
  accent,
  trend,
}: {
  title: string;
  value: string;
  hint: string;
  icon: IconType;
  accent: "violet" | "cyan" | "mint" | "amber" | "rose";
  trend?: string;
}) {
  return (
    <article className={`ops-stat ops-stat-${accent}`}>
      <div className="ops-stat-bar" aria-hidden />
      <div className="ops-stat-top">
        <div>
          <p className="ops-stat-title">{title}</p>
          <p className="ops-stat-value">{value}</p>
        </div>
        <div className="ops-stat-icon">
          <Icon size={20} strokeWidth={2} />
        </div>
      </div>
      <div className="ops-stat-foot">
        <span>{hint}</span>
        {trend ? <em>{trend}</em> : null}
      </div>
    </article>
  );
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
          <line x1={pad.l} x2={w - pad.r} y1={yAt(t)} y2={yAt(t)} className="ops-chart-grid" />
          <text x={pad.l - 8} y={yAt(t) + 4} className="ops-chart-axis" textAnchor="end">
            {t}
          </text>
        </g>
      ))}
      <path d={pathFor("online")} className="ops-chart-line online" fill="none" />
      <path d={pathFor("playing")} className="ops-chart-line playing" fill="none" />
      {series.length > 0 && (
        <>
          <circle
            cx={xAt(series.length - 1)}
            cy={yAt(series[series.length - 1].online)}
            r="3.5"
            className="ops-chart-dot online"
          />
          <circle
            cx={xAt(series.length - 1)}
            cy={yAt(series[series.length - 1].playing)}
            r="3.5"
            className="ops-chart-dot playing"
          />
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

function EventCard({
  event,
  onAction,
}: {
  event: OpsAlertEvent;
  onAction: (view: View) => void;
}) {
  const view = event.action_view as View;
  return (
    <li className={`ops-event ops-event-${event.severity}`}>
      <div className="ops-event-mark" aria-hidden>
        <AlertTriangle size={14} strokeWidth={2.4} />
      </div>
      <div className="ops-event-body">
        <div className="ops-event-top">
          <strong>{event.title}</strong>
          <time>{formatTime(event.first_seen_at)}</time>
        </div>
        <p>{event.detail}</p>
        <button type="button" className="ops-event-action" onClick={() => onAction(view)}>
          {event.action_label} →
        </button>
      </div>
    </li>
  );
}

type Props = {
  onNavigate?: (view: View) => void;
};

export function AdminOpsPage({ onNavigate }: Props) {
  const { user } = useAuth();
  const { toast } = useToast();
  const superAdmin = isSuperAdmin(user?.role);
  const [data, setData] = useState<OpsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);

  // 移动端没有侧栏常驻提醒，首次发现新的运营告警时用弹窗提示管理员。
  useEffect(() => {
    if (!ready || !data?.events?.length || typeof window === "undefined") return;
    if (window.matchMedia("(max-width: 720px)").matches) {
      const key = "yangmind:last-admin-alert";
      const latest = data.events[0];
      const marker = `${latest.title}:${latest.first_seen_at}`;
      if (window.sessionStorage.getItem(key) !== marker) {
        window.sessionStorage.setItem(key, marker);
        window.alert(`管理员待处理提醒\n\n${latest.title}\n${latest.detail}`);
      }
    }
  }, [data, ready]);

  useEffect(() => {
    let cancelled = false;
    let running = false;
    let timer: number | null = null;
    const schedule = (delay: number) => {
      if (!cancelled) timer = window.setTimeout(() => void tick(true), delay);
    };
    const tick = async (silent: boolean) => {
      if (cancelled || running) return;
      if (document.visibilityState === "hidden") {
        schedule(POLL_MS);
        return;
      }
      running = true;
      if (!silent) setLoading(true);
      try {
        const next = await getOpsOverview();
        if (cancelled) return;
        setData(next);
        setReady(true);
      } catch (e) {
        if (!cancelled && !silent) {
          toast(e instanceof ApiError ? e.message : "加载运营总览失败");
        }
      } finally {
        if (!cancelled && !silent) setLoading(false);
        running = false;
        schedule(POLL_MS);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible" || running) return;
      if (timer != null) window.clearTimeout(timer);
      schedule(0);
    };

    void tick(false);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      if (timer != null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [toast]);

  if (!ready || !data) {
    return (
      <div className="page ops-page">
        <AdminListStatus loading page message={loading ? "正在加载运营总览…" : "暂无数据"} />
      </div>
    );
  }

  const { status, kpi, trend, funnel, scenes, events, updated_at, sampled_at, scope } = data;
  const maxFunnel = Math.max(1, ...funnel.map((f) => f.count));

  function go(view: View) {
    onNavigate?.(view);
  }

  const statusTone =
    status.level === "ok" ? "ok" : status.level === "critical" ? "critical" : "attention";

  return (
    <div className="page ops-page">
      <header className="ops-page-head">
        <div className="ops-page-head-main">
          <p className="ops-page-desc">
            {status.summary}
            <span className="ops-page-head-meta">
              {" "}
              · {scope === "team" ? "团队范围" : "全平台"} · 刷新 {formatTime(updated_at)} · 采样{" "}
              {formatTime(sampled_at)}
            </span>
          </p>
        </div>
        <span className={`ops-live-badge ops-live-${statusTone}`}>
          {status.level === "ok" ? (
            <Activity size={14} strokeWidth={2.4} />
          ) : (
            <AlertTriangle size={14} strokeWidth={2.4} />
          )}
          {status.label}
        </span>
      </header>

      <div className="ops-kpi-grid">
        <OpsStatCard
          title="当前在线"
          value={String(kpi.online)}
          hint="参与端心跳 · 近90秒"
          icon={Users}
          accent="violet"
          trend={formatDelta(kpi.online_delta)}
        />
        <OpsStatCard
          title="当前排队"
          value={String(kpi.queue)}
          hint="等待匹配中"
          icon={Clock3}
          accent="amber"
          trend={formatDelta(kpi.queue_delta)}
        />
        <OpsStatCard
          title="正在对局"
          value={String(kpi.playing_people)}
          hint={`${kpi.playing_matches} 场进行中`}
          icon={Swords}
          accent="cyan"
          trend={formatDelta(kpi.playing_delta, "场")}
        />
        <OpsStatCard
          title="今日新增"
          value={String(kpi.today_new)}
          hint="今日新注册参与者"
          icon={UserPlus}
          accent="mint"
        />
        <OpsStatCard
          title="今日完成"
          value={String(kpi.today_completed)}
          hint="完成全部必做场景"
          icon={CheckCircle2}
          accent="mint"
        />
      </div>

      <div className="ops-row ops-row-main">
        <section className="ops-panel ops-panel-wide">
          <div className="ops-panel-head">
            <div>
              <h2>近60分钟活跃趋势</h2>
              <p>在线人数与进行中对局 · 后端约15秒采样</p>
            </div>
            <div className="ops-legend">
              <span>
                <i className="online" /> 在线
              </span>
              <span>
                <i className="playing" /> 对局
              </span>
            </div>
          </div>
          <ActivityChart points={trend} />
          {trend.length < 3 ? (
            <p className="ops-hint">曲线正在积累采样点，约数分钟后更完整。</p>
          ) : null}
        </section>

        <section className="ops-panel">
          <div className="ops-panel-head">
            <div>
              <h2>运维告警</h2>
              <p>超时、积压与场景异常</p>
            </div>
            {events.length > 0 ? (
              <span className="ops-chip warn">{events.length} 条</span>
            ) : (
              <span className="ops-chip ok">正常</span>
            )}
          </div>
          {events.length === 0 ? (
            <div className="ops-events-ok">
              <strong>运行正常</strong>
              <p>当前没有需要处理的运维告警。</p>
            </div>
          ) : (
            <ul className="ops-events">
              {events.map((e) => (
                <EventCard key={e.id} event={e} onAction={go} />
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="ops-row ops-row-bottom">
        <section className="ops-panel ops-panel-wide">
          <div className="ops-panel-head">
            <div>
              <h2>场景运行健康</h2>
              <p>开放状态 · 完成率 · 等待与超时</p>
            </div>
            {superAdmin && scenes.some((s) => s.health !== "good") ? (
              <button type="button" className="ops-link-btn" onClick={() => go("experiments")}>
                去调整场景 →
              </button>
            ) : null}
          </div>
          <div className="ops-scene-table">
            <div className="ops-scene-head ops-scene-head-health">
              <span>场景</span>
              <span>健康</span>
              <span>开放</span>
              <span>参与</span>
              <span>完成率</span>
              <span>平均等待</span>
              <span>超时率</span>
            </div>
            {scenes.length === 0 ? (
              <AdminListStatus empty emptyText="暂无场景数据" />
            ) : (
              scenes.map((sc) => (
                <div
                  className={`ops-scene-row ops-scene-head-health ops-health-${sc.health}`}
                  key={sc.scene_id}
                >
                  <span>
                    {sc.no ? `${sc.no} ` : ""}
                    {sc.title}
                  </span>
                  <span>
                    <em className={`ops-pill health-${sc.health}`}>
                      {sc.health === "good" ? "正常" : sc.health === "warn" ? "关注" : "异常"}
                    </em>
                    <small className="ops-health-reason">{sc.health_reason}</small>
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

        <section className="ops-panel">
          <div className="ops-panel-head">
            <div>
              <h2>实验漏斗</h2>
              <p>看参与者卡在哪一步</p>
            </div>
          </div>
          <ul className="ops-funnel">
            {funnel.map((step) => (
              <li key={step.key} className={step.highlight_drop ? "ops-funnel-drop" : undefined}>
                <div className="ops-funnel-label">
                  <span>
                    {step.label}
                    {step.highlight_drop && step.drop_from_prev != null ? (
                      <small className="ops-drop-tag">较上阶少 {step.drop_from_prev} 人</small>
                    ) : null}
                  </span>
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
    </div>
  );
}
