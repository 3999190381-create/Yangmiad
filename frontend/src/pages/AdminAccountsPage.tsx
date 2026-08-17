import { useCallback, useEffect, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { ApiError } from "../api/client";
import {
  assignInviteCode,
  createInviteCode,
  getInviteCodes,
  getSubAdmins,
  setUserStatus,
  toggleInviteCode,
  type InviteCode,
  type SubAdmin,
} from "../api/admin";
import { AdminListStatus } from "../components/AdminListStatus";
import { Pagination } from "../components/Pagination";
import { ModalOverlay } from "../components/ModalPortal";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { copyText } from "../lib/clipboard";
import { isSuperAdmin } from "../lib/roles";
import { displayLabel } from "../lib/displayLabels";

type Props = {
  /** 侧栏入口：邀请码 / 子管理员 */
  section?: "invites" | "sub_admins";
};

function formatCreated(iso?: string | null) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("zh-CN");
  } catch {
    return "—";
  }
}

export function AdminAccountsPage({ section = "invites" }: Props) {
  const { user } = useAuth();
  const { toast } = useToast();
  const superAdmin = isSuperAdmin(user?.role);
  const showInvites = section === "invites";
  const showSubAdmins = section === "sub_admins" && superAdmin;

  const [invites, setInvites] = useState<InviteCode[]>([]);
  const [subAdmins, setSubAdmins] = useState<SubAdmin[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<"sub_admin" | "participant">("participant");
  const [maxUses, setMaxUses] = useState(0);
  const [note, setNote] = useState("");
  const [ownerId, setOwnerId] = useState<number | "">("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [moreOpenId, setMoreOpenId] = useState<number | null>(null);
  const [invitePage, setInvitePage] = useState(1);
  const [subAdminPage, setSubAdminPage] = useState(1);
  const [subAdminStatus, setSubAdminStatus] = useState<"active" | "disabled">("active");
  const [disableCandidate, setDisableCandidate] = useState<SubAdmin | null>(null);
  const [transferTargetId, setTransferTargetId] = useState<number | "">("");
  const listPageSize = 10;
  const invitePageCount = Math.max(1, Math.ceil(invites.length / listPageSize));
  const filteredSubAdmins = subAdmins.filter((item) => item.status === subAdminStatus);
  const subAdminPageCount = Math.max(1, Math.ceil(filteredSubAdmins.length / listPageSize));
  const visibleInvites = invites.slice((invitePage - 1) * listPageSize, invitePage * listPageSize);
  const visibleSubAdmins = filteredSubAdmins.slice((subAdminPage - 1) * listPageSize, subAdminPage * listPageSize);
  const [assignId, setAssignId] = useState<number | null>(null);
  const moreRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(
    async (opts?: { silent?: boolean }) => {
      const silent = opts?.silent === true;
      if (!silent) setLoading(true);
      try {
        if (showInvites || showSubAdmins) {
          const i = await getInviteCodes();
          setInvites(i);
        }
        if (superAdmin) {
          setSubAdmins(await getSubAdmins());
        } else {
          setSubAdmins([]);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [showInvites, showSubAdmins, superAdmin],
  );

  useEffect(() => {
    load().catch((err) => {
      setLoading(false);
      toast(err instanceof ApiError ? err.message : "加载失败");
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

  async function onCreate() {
    if (!code.trim()) {
      toast("请输入邀请码");
      return;
    }
    setBusy(true);
    try {
      await createInviteCode({
        code: code.trim(),
        kind,
        max_uses: maxUses,
        note,
        owner_id: kind === "participant" && ownerId !== "" ? Number(ownerId) : null,
      });
      setCode("");
      setNote("");
      setMaxUses(0);
      setOwnerId("");
      setCreateOpen(false);
      await load({ silent: true });
      toast("邀请码已创建");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "创建失败");
    } finally {
      setBusy(false);
    }
  }

  async function onAssign(inv: InviteCode, nextOwner: string) {
    const value = nextOwner === "" ? null : Number(nextOwner);
    try {
      await assignInviteCode(inv.id, value);
      await load({ silent: true });
      toast(value == null ? "已取消分配" : "已分配给子管理员");
      setAssignId(null);
      setMoreOpenId(null);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "分配失败");
    }
  }

  async function toggleSubAdmin(s: SubAdmin) {
    const next = s.status === "active" ? "disabled" : "active";
    if (next === "disabled") {
      setDisableCandidate(s);
      setTransferTargetId("");
      return;
    }
    setBusy(true);
    try {
      await setUserStatus(s.id, next);
      await load({ silent: true });
      toast(next === "active" ? "已启用子管理员" : "已禁用子管理员");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDisableSubAdmin() {
    if (!disableCandidate) return;
    setBusy(true);
    try {
      await setUserStatus(
        disableCandidate.id,
        "disabled",
        transferTargetId === "" ? undefined : Number(transferTargetId),
      );
      setDisableCandidate(null);
      setTransferTargetId("");
      setSubAdminStatus("disabled");
      setSubAdminPage(1);
      await load({ silent: true });
      toast("已禁用子管理员，相关团队已按选择完成处理");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "禁用失败");
    } finally {
      setBusy(false);
    }
  }

  async function copyCode(text: string) {
    const ok = await copyText(text);
    if (ok) toast("邀请码已复制");
    else toast(`复制失败，请手动复制：${text}`);
  }

  async function onToggleInvite(inv: InviteCode) {
    try {
      await toggleInviteCode(inv.id, !inv.enabled);
      await load({ silent: true });
      toast(inv.enabled ? "已停用" : "已启用");
      setMoreOpenId(null);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "失败");
    }
  }

  const activeSubAdmins = subAdmins.filter((s) => s.status === "active");

  function ownerLabel(inv: InviteCode): string {
    if (inv.kind === "participant") {
      return inv.owner_nickname || "未分配";
    }
    const regs = subAdmins
      .filter((s) => s.invite_code_id === inv.id)
      .map((s) => s.nickname);
    return regs.join("、") || "—";
  }

  return (
    <div className="page">
      {showSubAdmins ? (
        <section className="table card" style={{ marginTop: 0 }}>
          <div className="tablehead">
            <div>
              <h3>子管理员</h3>
              <div className="cms-tabs" style={{ marginTop: 10 }}>
                <button className={subAdminStatus === "active" ? "active" : ""} type="button" onClick={() => { setSubAdminStatus("active"); setSubAdminPage(1); }}>启用列表</button>
                <button className={subAdminStatus === "disabled" ? "active" : ""} type="button" onClick={() => { setSubAdminStatus("disabled"); setSubAdminPage(1); }}>禁用列表</button>
              </div>
            </div>
            <span style={{ opacity: 0.65, fontSize: 13 }}>{filteredSubAdmins.length} 人</span>
          </div>
          <div
            className="row header sub-admin-head"
            style={{ gridTemplateColumns: "1fr 1.2fr 0.9fr 0.8fr 0.7fr 0.8fr" }}
          >
            <span>昵称 / ID</span>
            <span>邮箱</span>
            <span>注册所用子管码</span>
            <span>名下参与者码</span>
            <span>状态</span>
            <span>操作</span>
          </div>
          {loading ? (
            <AdminListStatus loading />
          ) : filteredSubAdmins.length === 0 ? (
            <AdminListStatus
              empty
              emptyText={subAdminStatus === "active" ? "当前没有启用的子管理员" : "当前没有已禁用的子管理员"}
            />
          ) : (
            visibleSubAdmins.map((s) => (
              <div
                className="row sub-admin-row"
                key={s.id}
                style={{ gridTemplateColumns: "1fr 1.2fr 0.9fr 0.8fr 0.7fr 0.8fr" }}
              >
                <span>
                  <b>{s.nickname}</b>
                  {import.meta.env.DEV && s.is_debug ? (
                    <small style={{ display: "block", color: "#8a5a10" }}>调试账号</small>
                  ) : null}
                  <small style={{ display: "block", opacity: 0.7 }}>{s.public_id}</small>
                </span>
                <span>{s.email}</span>
                <span>{s.invite_code || "—"}</span>
                <span>{s.owned_invite_count ?? 0}</span>
                <span className={`badge ${s.status === "active" ? "" : "warn"}`}>
                  {displayLabel("account_status", s.status)}
                </span>
                <div>
                  <button
                    className="secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => toggleSubAdmin(s)}
                  >
                    {s.status === "active" ? "禁用" : "启用"}
                  </button>
                </div>
              </div>
            ))
          )}
          <Pagination page={Math.min(subAdminPage, subAdminPageCount)} pageCount={subAdminPageCount} onChange={setSubAdminPage} label="子管理员列表分页" />
        </section>
      ) : null}

      {showInvites ? (
        <section className="table card invite-manage">
          <div className="tablehead invite-manage-head">
            <div>
              <h3>{superAdmin ? "邀请码" : "可转发的邀请码"}</h3>
              <span className="user-result-count">{invites.length} 条</span>
            </div>
            {superAdmin ? (
              <button
                type="button"
                className="primary"
                onClick={() => setCreateOpen(true)}
              >
                新建邀请码
              </button>
            ) : null}
          </div>

          <div className="row header invite-head invite-head-compact">
            <span>邀请码</span>
            <span>类型</span>
            <span>负责人</span>
            <span>使用量</span>
            <span>有效期</span>
            <span>状态</span>
            <span>最近使用</span>
            <span>操作</span>
          </div>

          {loading ? (
            <AdminListStatus loading />
          ) : invites.length === 0 ? (
            <AdminListStatus
              empty
              emptyText={superAdmin ? "暂无邀请码，点击右上角新建" : "总管还没给你分配邀请码"}
            />
          ) : (
            visibleInvites.map((inv) => (
              <div className="row invite-row invite-row-compact" key={inv.id}>
                <b className="invite-code-cell">
                  {inv.code}
                  {import.meta.env.DEV && inv.is_debug ? <small className="invite-debug-tag">调试</small> : null}
                  {inv.note ? <small className="invite-note-tag">{inv.note}</small> : null}
                </b>
                <span>{displayLabel("invite_kind", inv.kind)}</span>
                <span>{ownerLabel(inv)}</span>
                <span>
                  {inv.used_count}
                  {inv.max_uses > 0 ? ` / ${inv.max_uses}` : " / ∞"}
                </span>
                <span>不限</span>
                <span className={`badge ${inv.enabled ? "" : "warn"}`}>
                  {inv.enabled ? "启用" : "停用"}
                </span>
                <span title={inv.created_at ? `创建于 ${formatCreated(inv.created_at)}` : undefined}>
                  {inv.used_count > 0 ? `已用 ${inv.used_count} 次` : "—"}
                </span>
                <div className="invite-row-actions">
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => copyCode(inv.code)}
                  >
                    复制
                  </button>
                  {superAdmin ? (
                    <div
                      className="row-more"
                      ref={moreOpenId === inv.id ? moreRef : undefined}
                    >
                      <button
                        type="button"
                        className="secondary row-more-btn"
                        aria-label="更多操作"
                        onClick={() =>
                          setMoreOpenId((id) => (id === inv.id ? null : inv.id))
                        }
                      >
                        <MoreHorizontal size={16} strokeWidth={2} aria-hidden />
                      </button>
                      {moreOpenId === inv.id ? (
                        <div className="row-more-menu" role="menu">
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => void onToggleInvite(inv)}
                          >
                            {inv.enabled ? "停用" : "启用"}
                          </button>
                          {inv.kind === "participant" ? (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setAssignId(inv.id);
                                setMoreOpenId(null);
                              }}
                            >
                              分配负责人
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            ))
          )}
          <Pagination page={Math.min(invitePage, invitePageCount)} pageCount={invitePageCount} onChange={setInvitePage} label="邀请码列表分页" />
        </section>
      ) : null}

      {createOpen && superAdmin ? (
        <ModalOverlay className="drawer-overlay" onClose={() => setCreateOpen(false)}>
          <aside
            className="side-drawer invite-create-drawer"
            role="dialog"
            aria-label="新建邀请码"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="side-drawer-head">
              <div>
                <b>新建邀请码</b>
                <small>创建后可在列表中复制、停用或分配</small>
              </div>
              <button type="button" onClick={() => setCreateOpen(false)} aria-label="关闭">
                ×
              </button>
            </header>
            <div className="side-drawer-body invite-create-form">
              <label className="field">
                邀请码
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="例如 YM-SUB-01"
                />
              </label>
              <label className="field">
                类型
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as "sub_admin" | "participant")}
                >
                  <option value="participant">参与者邀请码</option>
                  <option value="sub_admin">子管邀请码</option>
                </select>
              </label>
              <label className="field">
                最大使用次数（0=不限）
                <input
                  type="number"
                  min={0}
                  value={maxUses}
                  onChange={(e) => setMaxUses(Number(e.target.value) || 0)}
                />
              </label>
              <label className="field">
                备注
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="班级 / 批次"
                />
              </label>
              {kind === "participant" ? (
                <label className="field">
                  分配给子管理员（可稍后分配）
                  <select
                    value={ownerId === "" ? "" : String(ownerId)}
                    onChange={(e) =>
                      setOwnerId(e.target.value === "" ? "" : Number(e.target.value))
                    }
                  >
                    <option value="">暂不分配</option>
                    {activeSubAdmins.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nickname} · {s.email}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <div className="invite-create-actions">
                <button
                  className="secondary"
                  type="button"
                  onClick={() => setCreateOpen(false)}
                >
                  取消
                </button>
                <button className="primary" type="button" disabled={busy} onClick={onCreate}>
                  创建
                </button>
              </div>
            </div>
          </aside>
        </ModalOverlay>
      ) : null}

      {assignId != null && superAdmin ? (
        <ModalOverlay onClose={() => setAssignId(null)}>
          <section
            className="profile-modal invite-assign-modal"
            role="dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="profile-modal-head">
              <div>
                <b>分配负责人</b>
                <small>将参与者邀请码分配给子管理员转发</small>
              </div>
              <button type="button" onClick={() => setAssignId(null)} aria-label="关闭">
                ×
              </button>
            </header>
            <div className="profile-modal-body">
              {(() => {
                const inv = invites.find((x) => x.id === assignId);
                if (!inv) return <p>邀请码不存在</p>;
                return (
                  <label className="field">
                    负责人
                    <select
                      defaultValue={inv.owner_id ?? ""}
                      onChange={(e) => void onAssign(inv, e.target.value)}
                    >
                      <option value="">未分配</option>
                      {subAdmins.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.nickname}
                          {s.status !== "active" ? "（已禁用）" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })()}
            </div>
          </section>
        </ModalOverlay>
      ) : null}

      {disableCandidate ? (
        <ModalOverlay onClose={() => setDisableCandidate(null)}>
          <section className="profile-modal" role="dialog" onClick={(event) => event.stopPropagation()}>
            <header className="profile-modal-head">
              <div>
                <b>禁用子管理员</b>
                <small>{disableCandidate.nickname} · {disableCandidate.public_id}</small>
              </div>
              <button type="button" onClick={() => setDisableCandidate(null)} aria-label="关闭">×</button>
            </header>
            <div className="profile-modal-body">
              <p>该账号禁用后会移入“禁用列表”，编号永久保留。若其名下仍有参与者或邀请码，必须先选择接收团队的子管。</p>
              <label className="field">
                团队接收人
                <select value={transferTargetId} onChange={(event) => setTransferTargetId(event.target.value === "" ? "" : Number(event.target.value))}>
                  <option value="">没有团队时可直接禁用</option>
                  {activeSubAdmins.filter((item) => item.id !== disableCandidate.id).map((item) => (
                    <option key={item.id} value={item.id}>{item.nickname} · {item.public_id}</option>
                  ))}
                </select>
              </label>
              <div className="cms-form-actions">
                <button className="secondary" type="button" onClick={() => setDisableCandidate(null)}>取消</button>
                <button className="primary" type="button" disabled={busy} onClick={confirmDisableSubAdmin}>{busy ? "处理中…" : "确认禁用"}</button>
              </div>
            </div>
          </section>
        </ModalOverlay>
      ) : null}
    </div>
  );
}
