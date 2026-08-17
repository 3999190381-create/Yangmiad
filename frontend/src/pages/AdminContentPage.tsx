import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../api/client";
import {
  createAdminAnnouncement,
  deleteAdminAnnouncement,
  getAdminAnnouncements,
  getAdminAppVersion,
  getAdminContentBlocks,
  patchAdminAnnouncement,
  patchAdminAppVersion,
  patchAdminContentBlock,
  type AdminAnnouncement,
  type AdminContentBlock,
  type AnnouncementKind,
  type AnnouncementStatus,
} from "../api/admin";
import { AdminListStatus } from "../components/AdminListStatus";
import { MarkdownBody } from "../components/MarkdownBody";
import { Pagination } from "../components/Pagination";
import { useToast } from "../context/ToastContext";
import { displayLabel } from "../lib/displayLabels";

type Tab = "announcements" | "blocks";

const emptyAnnForm = {
  kind: "notice" as AnnouncementKind,
  title: "",
  body: "",
  status: "draft" as AnnouncementStatus,
  pinned: false,
};

export function AdminContentPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>("announcements");
  const [blocks, setBlocks] = useState<AdminContentBlock[]>([]);
  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [selectedAnnId, setSelectedAnnId] = useState<number | null>(null);
  const [announcementFilter, setAnnouncementFilter] = useState<"all" | AnnouncementKind>("all");
  const [announcementSearch, setAnnouncementSearch] = useState("");
  const [announcementPage, setAnnouncementPage] = useState(1);
  const [editBlock, setEditBlock] = useState<AdminContentBlock | null>(null);
  const [editAnn, setEditAnn] = useState<AdminAnnouncement | null>(null);
  const [creatingAnn, setCreatingAnn] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [annForm, setAnnForm] = useState(emptyAnnForm);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [appVersion, setAppVersion] = useState("v0.4.1");
  const [versionDraft, setVersionDraft] = useState("v0.4.1");
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  function insertMarkdown(before: string, after = "", placeholder = "") {
    const el = bodyRef.current;
    const value = annForm.body;
    if (!el) {
      setAnnForm((f) => ({ ...f, body: `${value}${before}${placeholder}${after}` }));
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || placeholder;
    const next = value.slice(0, start) + before + selected + after + value.slice(end);
    setAnnForm((f) => ({ ...f, body: next }));
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + before.length + selected.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function load(opts?: { silent?: boolean }) {
    const silent = opts?.silent === true;
    if (!silent) setLoading(true);
    try {
      const [b, anns, ver] = await Promise.all([
        getAdminContentBlocks(),
        getAdminAnnouncements(),
        getAdminAppVersion().catch(() => ({ version: "v0.4.1" })),
      ]);
      setBlocks(b);
      setAnnouncements(anns);
      setAppVersion(ver.version);
      setVersionDraft(ver.version);
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    load().catch((e) => {
      setLoading(false);
      toast(e instanceof ApiError ? e.message : "加载失败");
    });
  }, [toast]);

  const sortedBlocks = useMemo(
    () => [...blocks].sort((a, b) => a.block_key.localeCompare(b.block_key)),
    [blocks],
  );

  const filteredAnnouncements = useMemo(
    () => announcements.filter((announcement) => {
      const matchesKind = announcementFilter === "all" || announcement.kind === announcementFilter;
      const query = announcementSearch.trim().toLowerCase();
      return matchesKind && (!query || announcement.title.toLowerCase().includes(query));
    }),
    [announcements, announcementFilter, announcementSearch],
  );
  const selectedAnn = announcements.find((announcement) => announcement.id === selectedAnnId) || null;
  const announcementPageSize = 6;
  const announcementPageCount = Math.max(1, Math.ceil(filteredAnnouncements.length / announcementPageSize));
  const safeAnnouncementPage = Math.min(announcementPage, announcementPageCount);
  const pageAnnouncements = useMemo(
    () => filteredAnnouncements.slice((safeAnnouncementPage - 1) * announcementPageSize, safeAnnouncementPage * announcementPageSize),
    [filteredAnnouncements, safeAnnouncementPage],
  );

  function openBlock(b: AdminContentBlock) {
    setEditBlock(b);
    setTitle(b.title);
    setBody(b.body);
  }

  function openCreateAnn() {
    setEditAnn(null);
    setAnnForm(emptyAnnForm);
    setCreatingAnn(true);
  }

  function openEditAnn(a: AdminAnnouncement) {
    setCreatingAnn(false);
    setEditAnn(a);
    setAnnForm({
      kind: (a.kind === "changelog" ? "changelog" : "notice") as AnnouncementKind,
      title: a.title,
      body: a.body,
      status: (a.status === "published" ? "published" : "draft") as AnnouncementStatus,
      pinned: a.pinned,
    });
  }

  function closeAnnModal() {
    setCreatingAnn(false);
    setEditAnn(null);
  }

  async function saveBlock() {
    if (!editBlock) return;
    setBusy(true);
    try {
      await patchAdminContentBlock(editBlock.id, { title, body });
      setEditBlock(null);
      await load({ silent: true });
      toast("内容已保存");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function saveAnn() {
    if (!annForm.title.trim()) {
      toast("请填写标题");
      return;
    }
    setBusy(true);
    try {
      if (creatingAnn) {
        await createAdminAnnouncement({
          kind: annForm.kind,
          title: annForm.title.trim(),
          body: annForm.body,
          status: annForm.status,
          pinned: annForm.pinned,
        });
        toast("公告已创建");
      } else if (editAnn) {
        await patchAdminAnnouncement(editAnn.id, {
          kind: annForm.kind,
          title: annForm.title.trim(),
          body: annForm.body,
          status: annForm.status,
          pinned: annForm.pinned,
        });
        toast("公告已保存");
      }
      closeAnnModal();
      await load({ silent: true });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function removeAnn(a: AdminAnnouncement) {
    if (!window.confirm(`确认删除「${a.title}」？`)) return;
    setBusy(true);
    try {
      await deleteAdminAnnouncement(a.id);
      await load({ silent: true });
      toast("已删除");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "删除失败");
    } finally {
      setBusy(false);
    }
  }

  async function saveAppVersion() {
    const next = versionDraft.trim();
    if (!next) {
      toast("请输入版本号");
      return;
    }
    setBusy(true);
    try {
      const res = await patchAdminAppVersion(next);
      setAppVersion(res.version);
      setVersionDraft(res.version);
      toast(`版本号已更新为 ${res.version}`);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  const annEditorOpen = creatingAnn || editAnn != null;

  if (annEditorOpen) {
    return (
      <div className="page editor-page">
        <button className="backbtn" type="button" onClick={closeAnnModal} disabled={busy}>
          ← 返回公告列表
        </button>
        <section className="card editor-workspace">
          <div className="scene-editor-body editor-split">
            <div className="scene-editor-form cms-form">
              <label className="field">
                类型
                <select
                  value={annForm.kind}
                  onChange={(e) =>
                    setAnnForm((f) => ({
                      ...f,
                      kind: e.target.value as AnnouncementKind,
                    }))
                  }
                >
                  <option value="notice">系统公告（顶栏铃铛）</option>
                  <option value="changelog">更新日志（顶栏铃铛）</option>
                </select>
              </label>
              <label className="field">
                标题
                <input
                  value={annForm.title}
                  onChange={(e) => setAnnForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="例如：本周测试安排 / v0.2 更新说明"
                />
              </label>
              <div className="field">
                <span>正文（Markdown）</span>
                <div className="md-toolbar">
                  <button type="button" onClick={() => insertMarkdown("**", "**", "加粗文字")}>
                    加粗
                  </button>
                  <button type="button" onClick={() => insertMarkdown("## ", "", "小标题")}>
                    标题
                  </button>
                  <button type="button" onClick={() => insertMarkdown("- ", "", "列表项")}>
                    列表
                  </button>
                  <button
                    type="button"
                    onClick={() => insertMarkdown("[", "](https://)", "链接文字")}
                  >
                    链接
                  </button>
                </div>
                <textarea
                  ref={bodyRef}
                  rows={12}
                  value={annForm.body}
                  onChange={(e) => setAnnForm((f) => ({ ...f, body: e.target.value }))}
                  placeholder={"支持 Markdown，例如：\n## 更新要点\n- 第一项\n- **重点**"}
                />
              </div>
              <label className="field">
                状态
                <select
                  value={annForm.status}
                  onChange={(e) =>
                    setAnnForm((f) => ({
                      ...f,
                      status: e.target.value as AnnouncementStatus,
                    }))
                  }
                >
                  <option value="draft">草稿（仅管理可见）</option>
                  <option value="published">发布（参与端可见）</option>
                </select>
              </label>
              <label
                className="field"
                style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
              >
                <input
                  type="checkbox"
                  checked={annForm.pinned}
                  onChange={(e) => setAnnForm((f) => ({ ...f, pinned: e.target.checked }))}
                />
                置顶显示
              </label>
            </div>

            <aside className="scene-editor-preview">
              <div className="scene-preview-toolbar">
                <strong>预览</strong>
              </div>
              <div className="ann-editor-preview-frame notices-page">
                <article
                  className={`card notice-item${annForm.pinned ? " is-pinned" : ""}`}
                >
                  <div className="notice-meta">
                    <span className={`notice-kind kind-${annForm.kind}`}>
{displayLabel("announcement_kind", annForm.kind)}
                    </span>
                    {annForm.pinned ? <span className="notice-pin">置顶</span> : null}
                    <span className="notice-pin">
{annForm.status === "published" ? displayLabel("content_status", "published") : "草稿预览"}
                    </span>
                    <time>
                      {new Date().toLocaleString("zh-CN", {
                        year: "numeric",
                        month: "2-digit",
                        day: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </div>
                  <h3 className="ann-title">{annForm.title.trim() || "公告标题"}</h3>
                  <MarkdownBody content={annForm.body || ""} className="ann-md" />
                </article>
              </div>
            </aside>
          </div>

          <div className="editor-page-foot">
            <button className="secondary" type="button" onClick={closeAnnModal} disabled={busy}>
              取消
            </button>
            <button className="primary" type="button" disabled={busy} onClick={saveAnn}>
              {busy ? "保存中…" : "保存"}
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (editBlock) {
    return (
      <div className="page editor-page">
        <button
          className="backbtn"
          type="button"
          onClick={() => setEditBlock(null)}
          disabled={busy}
        >
          ← 返回平台文案
        </button>
        <section className="card editor-workspace editor-simple">
          <div className="cms-form" style={{ padding: "18px 22px" }}>
            <label className="field">
              标题
              <input value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="field">
              正文
              <textarea
                rows={12}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="支持多行。公告留空则不展示横幅。"
              />
            </label>
          </div>
          <div className="editor-page-foot">
            <button
              className="secondary"
              type="button"
              onClick={() => setEditBlock(null)}
              disabled={busy}
            >
              取消
            </button>
            <button className="primary" type="button" disabled={busy} onClick={saveBlock}>
              {busy ? "保存中…" : "保存"}
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="page">
      <section className="card version-editor" style={{ marginTop: 0 }}>
        <div className="tablehead">
          <div>
            <h3>平台显示版本号</h3>
            <small>当前：{appVersion} · 会出现在登录页等位置</small>
          </div>
        </div>
        <div className="version-editor-row">
          <label className="field" style={{ flex: 1, margin: 0 }}>
            版本号
            <input
              value={versionDraft}
              onChange={(e) => setVersionDraft(e.target.value)}
              placeholder="例如 v0.4.1"
              disabled={busy || loading}
            />
          </label>
          <button
            className="primary"
            type="button"
            disabled={busy || loading}
            onClick={() => {
              if (versionDraft.trim() === appVersion) {
                toast("版本号未修改");
                return;
              }
              void saveAppVersion();
            }}
          >
            保存版本号
          </button>
        </div>
      </section>

      <div className="cms-tabs">
        <button
          type="button"
          className={tab === "announcements" ? "active" : ""}
          onClick={() => setTab("announcements")}
        >
          系统公告
        </button>
        <button
          type="button"
          className={tab === "blocks" ? "active" : ""}
          onClick={() => setTab("blocks")}
        >
          页面提示与公共文案
        </button>
      </div>

      {tab === "announcements" && (
        <section className="card announcement-center">
          <div className="tablehead">
            <h3>公告中心</h3>
            <button className="primary" type="button" onClick={openCreateAnn}>
              新建公告
            </button>
          </div>
          <div className="announcement-toolbar">
            <div className="cms-tabs">
              <button type="button" className={announcementFilter === "all" ? "active" : ""} onClick={() => { setAnnouncementFilter("all"); setAnnouncementPage(1); }}>全部</button>
              <button type="button" className={announcementFilter === "notice" ? "active" : ""} onClick={() => { setAnnouncementFilter("notice"); setAnnouncementPage(1); }}>系统公告</button>
              <button type="button" className={announcementFilter === "changelog" ? "active" : ""} onClick={() => { setAnnouncementFilter("changelog"); setAnnouncementPage(1); }}>更新日志</button>
            </div>
            <input className="search announcement-search" value={announcementSearch} onChange={(event) => { setAnnouncementSearch(event.target.value); setAnnouncementPage(1); }} placeholder="搜索标题" />
          </div>
          <div className="announcement-list-panel">
            <div className="manage-list">
              {loading ? (
                <AdminListStatus loading />
              ) : (
                <>
                  {pageAnnouncements.map((a) => (
                  <button className={`announcement-row${a.id === selectedAnnId ? " selected" : ""}`} key={a.id} type="button" onClick={() => setSelectedAnnId(a.id)}>
                    <i>{a.kind === "changelog" ? "↺" : "!"}</i>
                    <div>
                      <b>
                        {a.title}
                        {a.pinned ? <span className="announcement-pin">置顶</span> : null}
                      </b>
                      <small>
{displayLabel("announcement_kind", a.kind)} ·{" "}
{displayLabel("content_status", a.status)}
                        {a.published_at
                          ? ` · ${new Date(a.published_at).toLocaleString("zh-CN")}`
                          : ""}
                      </small>
                    </div>
                    <span className={`badge ${a.status === "published" ? "" : "warn"}`}>
{displayLabel("content_status", a.status)}
                    </span>
                    <span className="announcement-more">›</span>
                  </button>
                ))}
                  {filteredAnnouncements.length === 0 && (
                    <AdminListStatus empty emptyText="暂无公告，点击右上角新建" />
                  )}
                </>
              )}
            </div>
            <Pagination page={safeAnnouncementPage} pageCount={announcementPageCount} onChange={setAnnouncementPage} label="公告列表分页" />
          </div>
          <aside className="announcement-detail">
            {selectedAnn ? (
              <>
                <div className="announcement-detail-head">
                  <div>
                    <span className="announcement-kind-label">{displayLabel("announcement_kind", selectedAnn.kind)}</span>
                    <h3>{selectedAnn.title}</h3>
                    <small>{selectedAnn.published_at ? new Date(selectedAnn.published_at).toLocaleString("zh-CN") : "未发布"}</small>
                  </div>
                  <span className={`badge ${selectedAnn.status === "published" ? "" : "warn"}`}>{displayLabel("content_status", selectedAnn.status)}</span>
                </div>
                <div className="announcement-detail-body">
                  <MarkdownBody content={selectedAnn.body || "暂无正文"} />
                </div>
                <div className="announcement-detail-actions">
                  <button className="primary" type="button" onClick={() => openEditAnn(selectedAnn)}>编辑</button>
                  <button className="secondary" type="button" disabled={busy} onClick={() => removeAnn(selectedAnn)}>删除</button>
                </div>
              </>
            ) : <p className="announcement-detail-empty">选择一条公告查看详情</p>}
          </aside>
        </section>
      )}

      {tab === "blocks" && (
        <section className="card">
          <div className="tablehead">
            <h3>页面提示与公共文案</h3>
            <span style={{ fontSize: 12, color: "#999" }}>
              展示在对应实验页面内，与顶栏系统公告分开管理
            </span>
          </div>
          <div className="manage-list">
            {loading ? (
              <AdminListStatus loading />
            ) : sortedBlocks.length === 0 ? (
              <AdminListStatus empty emptyText="暂无内容块" />
            ) : (
              sortedBlocks.map((b) => (
                <div className="manage-item" key={b.id}>
                  <i>✦</i>
                  <div>
<b>{displayLabel("block_keys", b.block_key, "未命名内容")}</b>
                    <small>
版本 v{b.version} · {b.title || "无标题"}
                    </small>
                  </div>
                  <span className="badge">{b.body.trim() ? "有内容" : "空"}</span>
                  <div className="actions">
                    <button type="button" onClick={() => openBlock(b)}>
                      编辑
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

    </div>
  );
}
