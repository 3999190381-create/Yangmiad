import { useEffect, useState } from "react";
import { ApiError } from "../api/client";
import {
  getTeamOverview,
  type TeamOverview,
  type TeamTrendDay,
} from "../api/admin";
import { AdminListStatus } from "../components/AdminListStatus";
import type { View } from "../components/AppShell";
import { useToast } from "../context/ToastContext";

const POLL_MS = 20_000;

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function TrendBars({ days }: { days: TeamTrendDay[] }) {
  const max = Math.max(1, ...days.map((d) => Math.max(d.recruited, d.completed)));
  return (
    <div className="team-trend">
      {days.map((d) => (
        <div className="team-trend-col" key={d.date}>
          <div className="team-trend-bars">
            <i
              className="recruited"
              style={{ height: `${(d.recruited / max) * 100}%` }}
              title={`招募 ${d.recruited}`}
            />
            <i
              className="completed"
              style={{ height: `${(d.completed / max) * 100}%` }}
              title={`完成 ${d.completed}`}
            />
          </div>
          <span>{d.label}</span>
          <small>
            {d.recruited}/{d.completed}
          </small>
        </div>
      ))}
    </div>
  );
}

type Props = {
  onNavigate?: (view: View) => void;
};

export function AdminTeamPage({ onNavigate }: Props) {
  const { toast } = useToast();
  const [data, setData] = useState<TeamOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);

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
        const next = await getTeamOverview();
        if (cancelled) return;
        setData(next);
        setReady(true);
      } catch (e) {
        if (!cancelled && !silent) {
          toast(e instanceof ApiError ? e.message : "加载团队概览失败");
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
      <div className="page">
        <AdminListStatus loading page message={loading ? "正在加载团队概览…" : "暂无数据"} />
      </div>
    );
  }

  const { kpi, trend_7d, invites, stages, incomplete, incomplete_total, updated_at } = data;
  const stageMax = Math.max(1, ...stages.map((s) => s.count));

  return (
    <div className="page team-page">
      <section className="hero card" style={{ marginBottom: 18 }}>
        <div>
          <div className="eyebrow">我的团队</div>
          <h2 className="shell-title-dup">团队概览</h2>
          <p>只展示团队层面的进展与异常。具体人员请到「我的参与者」查找与管理。</p>
        </div>
      </section>
      <div className="ops-meta">
        <span>仅统计你转发的邀请码招募的参与者</span>
        <span>更新于 {formatTime(updated_at)}</span>
      </div>

      <div className="statgrid team-kpi">
        {[
          ["我的参与者", String(kpi.participants), "名下全部参与者"],
          ["当前在线", String(kpi.online), "心跳在线"],
          ["已完成问卷", String(kpi.survey_done), "已提交问卷"],
          ["已完成实验", String(kpi.experiment_done), "完成全部必做场景"],
        ].map(([label, value, hint]) => (
          <div className="stat card" key={label}>
            <span>{label}</span>
            <b>{value}</b>
            <em>{hint}</em>
          </div>
        ))}
      </div>

      <div className="ops-row-2">
        <section className="card ops-panel">
          <div className="ops-panel-head">
            <h3>近7天招募与完成</h3>
            <div className="ops-legend">
              <i className="online" /> 招募
              <i className="playing" /> 完成实验
            </div>
          </div>
          <TrendBars days={trend_7d} />
          <p className="ops-hint">柱下数字为「当日招募 / 当日完成」</p>
        </section>

        <section className="card ops-panel">
          <div className="ops-panel-head">
            <h3>邀请码使用进度</h3>
            <button type="button" className="ops-link-btn" onClick={() => onNavigate?.("invites")}>
              管理邀请码 →
            </button>
          </div>
          {invites.length === 0 ? (
            <AdminListStatus empty emptyText="暂无归属你的邀请码" />
          ) : (
            <ul className="team-invites">
              {invites.map((inv) => (
                <li key={inv.id}>
                  <div className="team-invite-top">
                    <strong>{inv.code}</strong>
                    <span>
                      {inv.unlimited
                        ? `已用 ${inv.used_count} · 不限次`
                        : `${inv.used_count} / ${inv.max_uses}`}
                    </span>
                  </div>
                  {inv.note ? <p className="team-invite-note">{inv.note}</p> : null}
                  <div className="ops-funnel-bar">
                    <i
                      style={{
                        width: inv.unlimited
                          ? `${Math.min(100, inv.used_count * 8)}%`
                          : `${inv.progress_pct ?? 0}%`,
                      }}
                    />
                  </div>
                  {!inv.enabled ? <small className="team-invite-off">已暂停</small> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="ops-row-2 ops-row-bottom">
        <section className="card ops-panel">
          <div className="ops-panel-head">
            <h3>参与者阶段分布</h3>
          </div>
          <ul className="ops-funnel">
            {stages.map((s) => (
              <li key={s.key}>
                <div className="ops-funnel-label">
                  <span>{s.label}</span>
                  <b>{s.count}</b>
                </div>
                <div className="ops-funnel-bar">
                  <i style={{ width: `${(s.count / stageMax) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="card ops-panel">
          <div className="ops-panel-head">
            <h3>尚未完成实验</h3>
            <button type="button" className="ops-link-btn" onClick={() => onNavigate?.("users")}>
              全部参与者 →
            </button>
          </div>
          {incomplete.length === 0 ? (
            <div className="ops-events-ok">
              <strong>全部完成</strong>
              <p>名下参与者均已完成实验，或尚无参与者。</p>
            </div>
          ) : (
            <>
              <div className="team-incomplete-table">
                <div className="team-incomplete-head">
                  <span>参与者</span>
                  <span>当前进度</span>
                  <span>最近活动</span>
                </div>
                {incomplete.map((row) => (
                  <div className="team-incomplete-row" key={row.user_id}>
                    <span className="user">
                      <i>{row.nickname.slice(0, 1)}</i>
                      <b>
                        {row.nickname}
                        {row.online ? <em className="team-online-dot">在线</em> : null}
                      </b>
                    </span>
                    <span>{row.progress}</span>
                    <span>{row.last_active_label}</span>
                  </div>
                ))}
              </div>
              {incomplete_total > incomplete.length ? (
                <p className="ops-hint">仅显示最近活动的 {incomplete.length} 人，共 {incomplete_total} 人未完成</p>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
