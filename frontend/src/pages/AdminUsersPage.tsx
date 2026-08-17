import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { ApiError } from "../api/client";
import {
  allowSurveyRetake,
  getAdminPersonality,
  getAdminUsers,
  getSurveyQualityReview,
  resetUserPassword,
  reviewUserProfile,
  reviewSurveyQuality,
  setUserStatus,
  updateUserProfile,
  type AdminPersonality,
  type AdminUser,
  type SurveyQualityReview,
} from "../api/admin";
import { AdminListStatus } from "../components/AdminListStatus";
import { Pagination } from "../components/Pagination";
import { ModalOverlay } from "../components/ModalPortal";
import { PersonalityPortrait } from "../components/PersonalityPortrait";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { normalizeAdminDimensions } from "../lib/personalityMeta";
import { isSuperAdmin } from "../lib/roles";
import { displayLabel } from "../lib/displayLabels";

type StatusFilter = "all" | "active" | "disabled";
type StageFilter = "all" | "survey_pending" | "survey_done" | "playing" | "quality";
type SortKey = "nickname" | "stage" | "sessions" | "status";

const PAGE_SIZE = 10;

function stageOf(u: AdminUser): string {
  if (u.quality_review_status === "pending") return "质量待复核";
  if (u.quality_passed === false || u.survey_status === "质量未过") return "质量未过";
  if (u.has_personality && u.sessions_count > 0) return "博弈中/已完成";
  if (u.has_submitted_survey || u.survey_status === "已完成") return "问卷已完成";
  return "问卷未完成";
}

function completionOf(u: AdminUser): string {
  if (u.sessions_count > 0) return `${u.sessions_count} 场`;
  if (u.has_submitted_survey) return "问卷完成";
  return "未开始";
}

function stageRank(u: AdminUser): number {
  if (u.quality_review_status === "pending") return 4;
  if (u.has_personality && u.sessions_count > 0) return 3;
  if (u.has_submitted_survey) return 2;
  return 1;
}


export function AdminUsersPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const superAdmin = isSuperAdmin(user?.role);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [stageFilter, setStageFilter] = useState<StageFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("nickname");
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [detail, setDetail] = useState<AdminUser | null>(null);
  const [profile, setProfile] = useState<AdminPersonality | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [qualityReview, setQualityReview] = useState<SurveyQualityReview | null>(null);
  const [qualityReviewUser, setQualityReviewUser] = useState<AdminUser | null>(null);
  const [reviewReason, setReviewReason] = useState("");
  const [profileEdit, setProfileEdit] = useState<AdminUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [moreOpenId, setMoreOpenId] = useState<number | null>(null);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const loadSeq = useRef(0);

  const load = useCallback(async (opts?: { search?: string; silent?: boolean }) => {
    const search = opts?.search;
    const silent = opts?.silent === true;
    const seq = ++loadSeq.current;
    if (!silent) setLoading(true);
    try {
      const u = await getAdminUsers(search, 1, 1000);
      if (seq !== loadSeq.current) return;
      setUsers(u.items);
      setReady(true);
    } finally {
      if (seq === loadSeq.current && !silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load().catch((e) => {
      setLoading(false);
      toast(e instanceof ApiError ? e.message : "加载失败");
    });
  }, [load, toast]);

  useEffect(() => {
    if (moreOpenId == null) return;
    function onDoc(e: MouseEvent) {
      if (!moreRef.current?.contains(e.target as Node)) setMoreOpenId(null);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [moreOpenId]);

  const hasActiveFilters =
    q.trim() !== "" || statusFilter !== "all" || stageFilter !== "all";

  const filtered = useMemo(() => {
    const list = users.filter((u) => {
      if (statusFilter === "active" && u.status !== "active") return false;
      if (statusFilter === "disabled" && u.status === "active") return false;
      if (stageFilter === "survey_pending" && u.has_submitted_survey) return false;
      if (stageFilter === "survey_done" && !u.has_submitted_survey) return false;
      if (stageFilter === "playing" && u.sessions_count <= 0) return false;
      if (stageFilter === "quality" && u.quality_review_status !== "pending") return false;
      return true;
    });
    const dir = sortAsc ? 1 : -1;
    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "nickname") cmp = a.nickname.localeCompare(b.nickname, "zh");
      else if (sortKey === "stage") cmp = stageRank(a) - stageRank(b);
      else if (sortKey === "sessions") cmp = a.sessions_count - b.sessions_count;
      else cmp = a.status.localeCompare(b.status);
      return cmp * dir || a.id - b.id;
    });
    return list;
  }, [users, statusFilter, stageFilter, sortKey, sortAsc]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageItems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [statusFilter, stageFilter, sortKey, sortAsc, users]);

  function clearFilters() {
    setQ("");
    setStatusFilter("all");
    setStageFilter("all");
    setPage(1);
    void load({ silent: true });
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  }

  function patchUserInList(userId: number, patch: Partial<AdminUser>) {
    setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, ...patch } : u)));
    setDetail((d) => (d && d.id === userId ? { ...d, ...patch } : d));
  }

  async function openDetail(u: AdminUser) {
    setDetail(u);
    setProfile(null);
    setMoreOpenId(null);
    if (!u.has_personality) return;
    setProfileLoading(true);
    try {
      setProfile(await getAdminPersonality(u.id));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "人格画像加载失败，请稍后重试");
    } finally {
      setProfileLoading(false);
    }
  }

  function requestQualityReview(u: AdminUser) {
    if (!u.has_submitted_survey) {
      toast("该参与者尚未完成问卷，暂无答卷可复核");
      return;
    }
    void openQualityReview(u);
  }

  function requestAllowRetake(u: AdminUser) {
    if (!u.can_retake_survey) {
      toast(
        u.retake_block_reason ||
          (!u.has_submitted_survey
            ? "该参与者尚未提交问卷，无法授权重做"
            : "当前不可授权重做"),
      );
      return;
    }
    void onAllowRetake(u);
  }

  async function toggleStatus(u: AdminUser) {
    const next = u.status === "active" ? "disabled" : "active";
    const ok = window.confirm(
      next === "disabled"
        ? `确定暂停参与者「${u.nickname}」的账号吗？`
        : `确定恢复参与者「${u.nickname}」的账号吗？`,
    );
    if (!ok) return;
    setBusy(true);
    patchUserInList(u.id, { status: next });
    try {
      await setUserStatus(u.id, next);
      toast(next === "active" ? "已启用账号" : "已暂停账号");
    } catch (e) {
      patchUserInList(u.id, { status: u.status });
      toast(e instanceof ApiError ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  async function batchSetStatus(next: "active" | "disabled") {
    const ids = [...selected];
    if (ids.length === 0) {
      toast("请先勾选参与者");
      return;
    }
    const label = next === "disabled" ? "暂停" : "启用";
    if (!window.confirm(`确定批量${label}已选的 ${ids.length} 个账号吗？`)) return;
    setBusy(true);
    let ok = 0;
    for (const id of ids) {
      const u = users.find((x) => x.id === id);
      if (!u || u.status === next) {
        ok += 1;
        continue;
      }
      try {
        await setUserStatus(id, next);
        patchUserInList(id, { status: next });
        ok += 1;
      } catch {
        /* continue others */
      }
    }
    setBusy(false);
    setSelected(new Set());
    toast(`已处理 ${ok}/${ids.length} 人`);
  }

  async function onResetPassword(u: AdminUser) {
    const pwd = window.prompt(`为 ${u.nickname} 设置新密码（至少 6 位）`);
    if (!pwd) return;
    if (pwd.length < 6) {
      toast("密码至少 6 位");
      return;
    }
    setBusy(true);
    try {
      await resetUserPassword(u.id, pwd);
      toast("密码已重置");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "重置失败");
    } finally {
      setBusy(false);
    }
  }

  async function onAllowRetake(u: AdminUser) {
    const confirmed = window.confirm(
      `确定授权「${u.nickname}」重新作答人格问卷吗？\n\n原正式答卷会留档，新答卷将成为后续分析使用的答卷。`,
    );
    if (!confirmed) return;
    setBusy(true);
    try {
      const result = await allowSurveyRetake(u.id);
      toast(`已授权重做（第 ${result.retake_count} 次），原答卷已归档`);
      setProfile(null);
      await load({ search: q || undefined, silent: true });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "授权失败");
    } finally {
      setBusy(false);
    }
  }

  async function openQualityReview(u: AdminUser) {
    try {
      const review = await getSurveyQualityReview(u.id);
      setQualityReviewUser(u);
      setQualityReview(review);
      setReviewReason(review.review_reason || "");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "加载质量信息失败");
    }
  }

  async function submitQualityReview(status: "kept" | "excluded") {
    if (!qualityReviewUser) return;
    if (reviewReason.trim().length < 2) {
      toast("请填写至少 2 个字的复核理由");
      return;
    }
    setBusy(true);
    try {
      await reviewSurveyQuality(
        qualityReviewUser.id,
        status,
        reviewReason.trim(),
      );
      setQualityReview(await getSurveyQualityReview(qualityReviewUser.id));
      toast(status === "kept" ? "已复核为保留答卷" : "已复核为排除答卷");
      await load({ search: q || undefined, silent: true });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "复核失败");
    } finally {
      setBusy(false);
    }
  }

  async function submitProfileReview(target: AdminUser, status: "approved" | "rejected") {
    const note = status === "rejected"
      ? window.prompt("请输入需要参与者修改的内容")?.trim() || ""
      : "资料信息完整，审核通过";
    if (status === "rejected" && note.length < 2) {
      toast("退回修改时请填写审核意见");
      return;
    }
    setBusy(true);
    try {
      await reviewUserProfile(target.id, status, note);
      patchUserInList(target.id, { profile_review_status: status, profile_review_note: note });
      toast(status === "approved" ? "个人资料已审核通过" : "已退回参与者修改");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "个人资料审核失败");
    } finally {
      setBusy(false);
    }
  }

  async function saveProfileEdit() {
    if (!profileEdit) return;
    setBusy(true);
    try {
      const updated = await updateUserProfile(profileEdit.id, {
        full_name: profileEdit.full_name || "",
        birth_date: profileEdit.birth_date || "",
        gender: profileEdit.gender || "",
        major: profileEdit.major || "",
        class_name: profileEdit.class_name || "",
        student_id: profileEdit.student_id || "",
      });
      patchUserInList(updated.id, updated);
      setProfileEdit(null);
      toast("参与者资料已修正");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "资料修改失败");
    } finally {
      setBusy(false);
    }
  }

  const pageIds = pageItems.map((u) => u.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));

  function toggleSelectAllPage() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPageSelected) pageIds.forEach((id) => next.delete(id));
      else pageIds.forEach((id) => next.add(id));
      return next;
    });
  }

  function toggleSelect(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function sortMark(key: SortKey) {
    if (sortKey !== key) return "";
    return sortAsc ? " ↑" : " ↓";
  }

  return (
    <div className="page">
      {!ready ? (
        <AdminListStatus loading page message="正在加载参与者…" />
      ) : (
        <section className="table card user-table user-manage">
          <div className="tablehead user-filters">
            <div className="user-manage-title">
              <h3>{superAdmin ? "参与者" : "我的参与者"}</h3>
              <span className="user-result-count">
                共 {filtered.length} 条结果
                {filtered.length !== users.length ? `（全部 ${users.length}）` : ""}
              </span>
            </div>
            <div className="user-filter-bar">
              <input
                className="search"
                placeholder="搜索姓名 / ID / 邮箱"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    setPage(1);
                    load({ search: q || undefined }).catch(() => undefined);
                  }
                }}
                disabled={loading}
              />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                aria-label="状态筛选"
              >
                <option value="all">全部状态</option>
                <option value="active">正常</option>
                <option value="disabled">已暂停</option>
              </select>
              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value as StageFilter)}
                aria-label="阶段筛选"
              >
                <option value="all">全部阶段</option>
                <option value="survey_pending">问卷未完成</option>
                <option value="survey_done">问卷已完成</option>
                <option value="playing">已有对局</option>
                <option value="quality">质量待复核</option>
              </select>
              <button
                type="button"
                className="secondary"
                disabled={loading}
                onClick={() => {
                  setPage(1);
                  load({ search: q || undefined });
                }}
              >
                搜索
              </button>
              <button
                type="button"
                className="secondary"
                disabled={!hasActiveFilters || loading}
                onClick={clearFilters}
              >
                清空筛选
              </button>
            </div>
          </div>

          {selected.size > 0 ? (
            <div className="user-batch-bar">
              <span>已选 {selected.size} 人</span>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => batchSetStatus("active")}
              >
                批量启用
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => batchSetStatus("disabled")}
              >
                批量暂停
              </button>
              <button type="button" className="secondary" onClick={() => setSelected(new Set())}>
                取消选择
              </button>
            </div>
          ) : null}

          <div className="row header admin-user-head admin-user-head-manage">
            <span className="user-check-cell">
              <input
                type="checkbox"
                checked={allPageSelected}
                onChange={toggleSelectAllPage}
                aria-label="全选本页"
              />
            </span>
            <button type="button" className="user-sort-btn" onClick={() => toggleSort("nickname")}>
              姓名{sortMark("nickname")}
            </button>
            <span>团队</span>
            <button type="button" className="user-sort-btn" onClick={() => toggleSort("stage")}>
              当前阶段{sortMark("stage")}
            </button>
            <button type="button" className="user-sort-btn" onClick={() => toggleSort("sessions")}>
              完成度{sortMark("sessions")}
            </button>
            <button type="button" className="user-sort-btn" onClick={() => toggleSort("status")}>
              状态{sortMark("status")}
            </button>
            <span>最近活动</span>
            <span>操作</span>
          </div>

          {loading ? (
            <AdminListStatus loading message="正在刷新…" />
          ) : pageItems.length === 0 ? (
            <AdminListStatus empty emptyText="暂无参与者" />
          ) : (
            pageItems.map((u) => (
              <div
                className={`row admin-user-row admin-user-row-manage${detail?.id === u.id ? " is-open" : ""}`}
                key={u.id}
                role="button"
                tabIndex={0}
                onClick={() => openDetail(u)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openDetail(u);
                  }
                }}
              >
                <span
                  className="user-check-cell"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={selected.has(u.id)}
                    onChange={() => toggleSelect(u.id)}
                    aria-label={`选择 ${u.nickname}`}
                  />
                </span>
                <span className="user">
                  <i>{u.nickname.slice(0, 1)}</i>
                  <b>
                    {u.nickname}
                  {import.meta.env.DEV && u.is_debug ? (
                      <span className="badge debug" style={{ marginLeft: 8 }}>
                        调试
                      </span>
                    ) : null}
                    <small style={{ display: "block", color: "#999" }}>{u.public_id}</small>
                  </b>
                </span>
                <span>—</span>
                <span>{stageOf(u)}</span>
                <span>{completionOf(u)}</span>
                <span className={`badge ${u.status === "active" ? "" : "warn"}`}>
                    {displayLabel("account_status", u.status)}
                </span>
                <span>—</span>
                <div
                  className="admin-row-actions"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <div className="row-more" ref={moreOpenId === u.id ? moreRef : undefined}>
                    <button
                      type="button"
                      className="secondary row-more-btn"
                      disabled={busy}
                      aria-label="更多操作"
                      onClick={() => setMoreOpenId((id) => (id === u.id ? null : u.id))}
                    >
                      <MoreHorizontal size={16} strokeWidth={2} aria-hidden />
                    </button>
                    {moreOpenId === u.id ? (
                      <div className="row-more-menu" role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          disabled={busy}
                          onClick={() => {
                            setMoreOpenId(null);
                            openDetail(u);
                          }}
                        >
                          查看详情
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={busy}
                          onClick={() => {
                            setMoreOpenId(null);
                            void toggleStatus(u);
                          }}
                        >
                          {u.status === "active" ? "暂停账号" : "启用账号"}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={busy}
                          onClick={() => {
                            setMoreOpenId(null);
                            void onResetPassword(u);
                          }}
                        >
                          重置密码
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={busy}
                          title={u.retake_block_reason || undefined}
                          onClick={() => {
                            setMoreOpenId(null);
                            requestAllowRetake(u);
                          }}
                        >
                          授权重做
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={busy}
                          onClick={() => {
                            setMoreOpenId(null);
                            requestQualityReview(u);
                          }}
                        >
                          质量复核
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            ))
          )}

          <Pagination page={safePage} pageCount={pageCount} onChange={setPage} label="参与者列表分页" />
        </section>
      )}

      {detail ? (
        <ModalOverlay className="drawer-overlay" onClose={() => setDetail(null)}>
          <aside
            className="side-drawer user-detail-drawer"
            role="dialog"
            aria-label="参与者详情"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="side-drawer-head">
              <div className="profile-person">
                <i>{detail.nickname.slice(0, 1)}</i>
                <div>
                  <b>{detail.nickname}</b>
                  <small>
                    {detail.public_id} · {detail.email}
                  </small>
                </div>
              </div>
              <button type="button" onClick={() => setDetail(null)} aria-label="关闭">
                ×
              </button>
            </header>
            <div className="side-drawer-body">
              <div className="user-detail-grid">
                <article className="score-card">
                  <div className="score-title">
                    <b>基础信息</b>
                  </div>
                  <p>
                    状态：{displayLabel("account_status", detail.status)}
                    <br />
                    阶段：{stageOf(detail)}
                    <br />
                    得分：{detail.total_score} · 场次：{detail.sessions_count}
                    <br />
                    问卷：{displayLabel("survey_status", detail.survey_status)}
                    {detail.retake_count ? ` · 已重做 ${detail.retake_count} 次` : ""}
                  </p>
                </article>
                <article className="score-card">
                  <div className="score-title"><b>个人资料</b></div>
                  <p>
                    姓名：{detail.full_name || "未填写"}<br />
                    年龄：{detail.age ?? "—"} · 出生日期：{detail.birth_date || "—"}<br />
                    性别：{displayLabel("gender", detail.gender)}<br />
                    专业：{detail.major || "—"}<br />
                    班级：{detail.class_name || "—"}<br />
                    学号：{detail.student_id || "—"}<br />
                    当前负责人：{detail.current_manager_nickname ? `${detail.current_manager_nickname}（${detail.current_manager_public_id || "—"}）` : "未分配"}<br />
                    历史负责人：{detail.manager_history?.length ? detail.manager_history.map((item) => `${item.manager_nickname || "—"}（${item.manager_public_id || "—"}）`).join(" → ") : "无"}<br />
                    审核状态：{displayLabel("profile_review_status", detail.profile_review_status || "incomplete")}
                    {detail.profile_review_note ? <><br />审核意见：{detail.profile_review_note}</> : null}
                  </p>
                </article>
                <article className="score-card">
                  <div className="score-title">
                    <b>数据质量</b>
                  </div>
                  <p>
                    质量通过：
                    {detail.quality_passed == null
                      ? "—"
                      : detail.quality_passed
                        ? "是"
                        : "否"}
                    <br />
                    复核状态：{displayLabel("quality_review_status", detail.quality_review_status || "not_needed")}
                    <br />
                    软标记：{detail.quality_soft_flags?.join("、") || "无"}
                  </p>
                </article>
              </div>

              {profile ? (
                <PersonalityPortrait
                  summaryLabel={profile.summary_label}
                  dimensions={normalizeAdminDimensions(profile.dimensions)}
                  qualityFailed={profile.quality_passed === false}
                />
              ) : (
                <p className="ops-hint" style={{ marginTop: 16 }}>
                  {profileLoading
                    ? "人格画像加载中…"
                    : detail.has_personality
                      ? "人格画像暂不可用"
                      : "该参与者尚未完成问卷，暂无人格画像与博弈记录。"}
                </p>
              )}

              <div className="user-detail-actions">
                <button className="secondary" type="button" disabled={busy} onClick={() => setProfileEdit({ ...detail })}>修正资料</button>
                <button className="primary" type="button" disabled={busy || !detail.full_name || !detail.class_name || !detail.student_id} onClick={() => submitProfileReview(detail, "approved")}>资料通过</button>
                <button className="secondary" type="button" disabled={busy || !detail.full_name || !detail.class_name || !detail.student_id} onClick={() => submitProfileReview(detail, "rejected")}>退回资料</button>
                <button
                  className="secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => requestQualityReview(detail)}
                >
                  质量复核
                </button>
                <button
                  className="secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => toggleStatus(detail)}
                >
                  {detail.status === "active" ? "暂停账号" : "启用账号"}
                </button>
                <button
                  className="secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => onResetPassword(detail)}
                >
                  重置密码
                </button>
                <button
                  className="secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => requestAllowRetake(detail)}
                >
                  授权重做
                </button>
              </div>
            </div>
          </aside>
        </ModalOverlay>
      ) : null}

      {profileEdit ? (
        <ModalOverlay onClose={() => setProfileEdit(null)}>
          <section className="profile-modal" role="dialog" onClick={(event) => event.stopPropagation()}>
            <header className="profile-modal-head">
              <div><b>修正参与者资料</b><small>{profileEdit.nickname} · {profileEdit.public_id}</small></div>
              <button type="button" onClick={() => setProfileEdit(null)} aria-label="关闭">×</button>
            </header>
            <div className="profile-modal-body cms-form">
              <label className="field">姓名<input value={profileEdit.full_name || ""} onChange={(event) => setProfileEdit({ ...profileEdit, full_name: event.target.value })} /></label>
              <label className="field">出生日期<input type="date" value={profileEdit.birth_date || ""} onChange={(event) => setProfileEdit({ ...profileEdit, birth_date: event.target.value })} /></label>
              <label className="field">性别<select value={profileEdit.gender || ""} onChange={(event) => setProfileEdit({ ...profileEdit, gender: event.target.value })}><option value="">请选择</option><option value="female">女</option><option value="male">男</option><option value="non_binary">非二元/其他</option><option value="prefer_not_to_say">不愿透露</option></select></label>
              <label className="field">专业<input value={profileEdit.major || ""} onChange={(event) => setProfileEdit({ ...profileEdit, major: event.target.value })} /></label>
              <label className="field">班级<input value={profileEdit.class_name || ""} onChange={(event) => setProfileEdit({ ...profileEdit, class_name: event.target.value })} /></label>
              <label className="field">学号<input value={profileEdit.student_id || ""} maxLength={10} onChange={(event) => setProfileEdit({ ...profileEdit, student_id: event.target.value.replace(/\D/g, "").slice(0, 10) })} /></label>
              <div className="cms-form-actions"><button className="secondary" type="button" onClick={() => setProfileEdit(null)}>取消</button><button className="primary" type="button" disabled={busy} onClick={saveProfileEdit}>{busy ? "保存中…" : "保存修正"}</button></div>
            </div>
          </section>
        </ModalOverlay>
      ) : null}

      {qualityReview && qualityReviewUser && (
        <ModalOverlay onClose={() => setQualityReview(null)}>
          <section className="profile-modal" role="dialog" onClick={(e) => e.stopPropagation()}>
            <header className="profile-modal-head">
              <div className="profile-person">
                <i>{qualityReviewUser.nickname.slice(0, 1)}</i>
                <div>
                  <b>{qualityReviewUser.nickname} · 问卷质量复核</b>
                  <small>
                    答卷 #{qualityReview.response_id} · {displayLabel("quality_review_status", qualityReview.review_status)}
                  </small>
                </div>
              </div>
              <button type="button" onClick={() => setQualityReview(null)} aria-label="关闭">
                ×
              </button>
            </header>
            <div className="profile-modal-body">
              <div className="quality-fail-banner" role="status">
                <b>{qualityReview.hard_exclusion ? "存在硬性排除原因" : "质量信号汇总"}</b>
                <span>
                  软标记：{qualityReview.soft_flags.join("、") || "无"}；失焦次数：
                  {qualityReview.blur_count}
                </span>
              </div>
              <div className="review-summary-grid">
                <article><small>开始时间</small><b>{qualityReview.started_at ? new Date(qualityReview.started_at).toLocaleString() : "—"}</b></article>
                <article><small>提交时间</small><b>{qualityReview.submitted_at ? new Date(qualityReview.submitted_at).toLocaleString() : "—"}</b></article>
                <article><small>总用时</small><b>{qualityReview.duration_seconds == null ? "—" : `${Math.floor(qualityReview.duration_seconds / 60)} 分 ${qualityReview.duration_seconds % 60} 秒`}</b></article>
                <article><small>有效点击</small><b>{qualityReview.click_count} 次</b></article>
              </div>
              <div className="personality-scores">
                <article className="score-card">
                  <div className="score-title">
                    <b>注意力检查</b>
                  </div>
                  <p>已记录 {Object.keys(qualityReview.attention_answers).length} 项</p>
                </article>
                <article className="score-card">
                  <div className="score-title">
                    <b>自报认真程度</b>
                  </div>
                  <p>已记录 {Object.keys(qualityReview.diligence_answers).length} 项</p>
                </article>
                <article className="score-card">
                  <div className="score-title">
                    <b>各组作答时间（秒）</b>
                  </div>
                  <p>
                    共 {Object.values(qualityReview.page_timings_seconds).reduce((sum, seconds) => sum + seconds, 0).toFixed(1)} 秒
                  </p>
                </article>
              </div>
              <details className="review-details" open>
                <summary>查看 44 题具体作答</summary>
                <div className="answer-review-list">
                  {qualityReview.answers.map((answer) => (
                    <div key={answer.item_no}><b>{String(answer.item_no).padStart(2, "0")}</b><span>{answer.stem}</span><em>{answer.value} 分</em><small>{answer.answered_at ? new Date(answer.answered_at).toLocaleTimeString() : ""}</small></div>
                  ))}
                </div>
              </details>
              <details className="review-details">
                <summary>查看作答过程（{qualityReview.audit_events.length} 条）</summary>
                <div className="audit-event-list">
                  {qualityReview.audit_events.map((event, index) => (
                    <div key={`${event.type}-${index}`}><b>第 {event.page} 组</b><span>作答过程</span><small>{Math.round(Number(event.elapsed_ms) / 1000)} 秒</small></div>
                  ))}
                </div>
              </details>
              <label className="field" style={{ marginTop: 16 }}>
                复核理由
                <textarea
                  rows={3}
                  value={reviewReason}
                  onChange={(event) => setReviewReason(event.target.value)}
                  placeholder="例如：注意力题正确、总时长正常，保留答卷"
                />
              </label>
              <div className="export-actions" style={{ marginTop: 14 }}>
                <button
                  className="primary"
                  type="button"
                  disabled={busy}
                  onClick={() => submitQualityReview("kept")}
                >
                  保留答卷
                </button>
                <button
                  className="secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => submitQualityReview("excluded")}
                >
                  排除答卷
                </button>
              </div>
            </div>
          </section>
        </ModalOverlay>
      )}
    </div>
  );
}
