import { useEffect, useState } from "react";
import { ApiError } from "../api/client";
import { getAccountEvents, type AccountEvent } from "../api/admin";
import { AdminListStatus } from "../components/AdminListStatus";
import { useToast } from "../context/ToastContext";
import { displayLabel } from "../lib/displayLabels";

/** 总管：场景配置、参与者状态、权限与公告等后台操作记录 */
export function AdminAuditPage() {
  const { toast } = useToast();
  const [events, setEvents] = useState<AccountEvent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const list = await getAccountEvents();
        if (!cancelled) setEvents(list);
      } catch (e) {
        if (!cancelled) {
          toast(e instanceof ApiError ? e.message : "加载失败");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toast]);

  return (
    <div className="page">
      <section className="hero card">
        <div>
          <div className="eyebrow">系统</div>
          <h2 className="shell-title-dup">操作记录</h2>
          <p>
            追踪场景配置、开放/暂停/归档、参与者状态、进度重置、权限与公告文案等变更。
          </p>
        </div>
      </section>
      <div className="settings" style={{ marginTop: 18 }}>
        <article className="setting card">
          <i>录</i>
          <h3>这是什么</h3>
          <p>邀请码、子管、场景与公告等后台操作会记在这里，方便事后核对，不是登录记录。</p>
        </article>
      </div>

      <section className="table card" style={{ marginTop: 18 }}>
        <div className="tablehead">
          <h3>操作记录</h3>
          <span style={{ opacity: 0.65, fontSize: 13 }}>{events.length} 条</span>
        </div>
        <div className="row header event-row">
          <span>事件</span>
          <span>时间</span>
        </div>
        {loading ? (
          <AdminListStatus loading />
        ) : events.length === 0 ? (
          <AdminListStatus empty emptyText="暂无操作记录" />
        ) : (
          events.map((ev) => (
            <div className="row event-row" key={ev.id}>
              <span className="event-copy">
                <b>{ev.title || displayLabel("events", ev.event_type, "未命名操作")}</b>
                <small>{ev.detail || "无更多说明"}</small>
              </span>
              <span className="event-time">
                {ev.created_at
                  ? new Date(ev.created_at).toLocaleString("zh-CN", {
                      year: "numeric",
                      month: "2-digit",
                      day: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "—"}
              </span>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
