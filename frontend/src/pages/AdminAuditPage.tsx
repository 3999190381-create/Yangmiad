import { useEffect, useMemo, useState } from "react";
import { ApiError } from "../api/client";
import { getAccountEvents, type AccountEvent } from "../api/admin";
import { AdminListStatus } from "../components/AdminListStatus";
import { Pagination } from "../components/Pagination";
import { useToast } from "../context/ToastContext";
import { displayLabel } from "../lib/displayLabels";

/** 总管：场景配置、参与者状态、权限与公告等后台操作记录 */
export function AdminAuditPage() {
  const { toast } = useToast();
  const [events, setEvents] = useState<AccountEvent[]>([]);
  const [page, setPage] = useState(1);
  const [eventType, setEventType] = useState("all");
  const [order, setOrder] = useState<"desc" | "asc">("desc");
  const [loading, setLoading] = useState(true);
  const pageSize = 10;
  const eventTypes = useMemo(
    () => [...new Set(events.map((event) => event.event_type))].sort((a, b) =>
      displayLabel("events", a, "未命名操作").localeCompare(displayLabel("events", b, "未命名操作"), "zh-CN"),
    ),
    [events],
  );
  const filteredEvents = useMemo(
    () => events
      .filter((event) => eventType === "all" || event.event_type === eventType)
      .sort((a, b) => {
        const left = a.created_at ? new Date(a.created_at).getTime() : 0;
        const right = b.created_at ? new Date(b.created_at).getTime() : 0;
        return order === "desc" ? right - left : left - right;
      }),
    [events, eventType, order],
  );
  const pageCount = Math.max(1, Math.ceil(filteredEvents.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const pageEvents = useMemo(
    () => filteredEvents.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredEvents, safePage],
  );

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
      <section className="table card" style={{ marginTop: 0 }}>
        <div className="tablehead">
          <div>
            <h3>操作记录</h3>
            <span className="user-result-count">{filteredEvents.length} / {events.length} 条</span>
          </div>
          <div className="audit-filters">
            <label>
              类型
              <select
                value={eventType}
                onChange={(e) => {
                  setEventType(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">全部操作</option>
                {eventTypes.map((type) => (
                  <option key={type} value={type}>{displayLabel("events", type, "未命名操作")}</option>
                ))}
              </select>
            </label>
            <label>
              时间
              <select
                value={order}
                onChange={(e) => {
                  setOrder(e.target.value as "desc" | "asc");
                  setPage(1);
                }}
              >
                <option value="desc">最新在前</option>
                <option value="asc">最早在前</option>
              </select>
            </label>
          </div>
        </div>
        <div className="row header event-row">
          <span>事件</span>
          <span>时间</span>
        </div>
        {loading ? (
          <AdminListStatus loading />
        ) : filteredEvents.length === 0 ? (
          <AdminListStatus empty emptyText="暂无操作记录" />
        ) : (
          pageEvents.map((ev) => (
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
        <Pagination page={safePage} pageCount={pageCount} onChange={setPage} label="操作记录分页" />
      </section>
    </div>
  );
}
