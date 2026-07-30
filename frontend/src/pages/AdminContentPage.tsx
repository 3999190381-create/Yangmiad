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
import { useToast } from "../context/ToastContext";

type Tab = "announcements" | "blocks";

const BLOCK_LABELS: Record<string, string> = {
  "bfi.intro": "BFI 理论导读（页面提示）",
  "bfi.survey_hero": "BFI 作答页导语（页面提示）",
  "games.lobby": "博弈大厅（页面提示）",
  "rank.hero": "排行榜导语（页面提示）",
  "announcement.banner": "平台公告横幅（系统公告相关）",
};

const KIND_LABEL: Record<string, string> = {
  notice: "系统公告",
  changelog: "更新日志",
};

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
        <section className="hero card">
          <div>
            <div className="eyebrow">内容管理</div>
            <h2>{creatingAnn ? "新建公告" : "编辑公告"}</h2>
            <p>左侧编辑，右侧为参与端真实样式预览（含公告栏字体）。</p>
          </div>
        </section>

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
                <strong>参与端实时预览</strong>
                <span className="ops-hint" style={{ margin: 0 }}>
                  与公告栏字体、排版一致
                </span>
              </div>
              <div className="ann-editor-preview-frame notices-page">
                <article
                  className={`card notice-item${annForm.pinned ? " is-pinned" : ""}`}
                >
                  <div className="notice-meta">
                    <span className={`notice-kind kind-${annForm.kind}`}>
                      {KIND_LABEL[annForm.kind] || annForm.kind}
                    </span>
                    {annForm.pinned ? <span className="notice-pin">置顶</span> : null}
                    <span className="notice-pin">
                      {annForm.status === "published" ? "已发布" : "草稿预览"}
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
        <section className="hero card">
          <div>
            <div className="eyebrow">内容管理</div>
            <h2>{BLOCK_LABELS[editBlock.block_key] || editBlock.block_key}</h2>
            <p>{editBlock.block_key} · 修改后参与端立即生效</p>
          </div>
        </section>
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
      <section className="hero card">
        <div>
          <div className="eyebrow">内容管理</div>
          <h2 className="shell-title-dup">公告与公共文案</h2>
          <p>
            系统公告通过顶栏铃铛展示；页面提示展示在对应实验页面内。场景选项文案请到「场景管理」。
          </p>
        </div>
      </section>

      <section className="card version-editor">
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
        <section className="card">
          <div className="tablehead">
            <h3>系统公告（顶栏铃铛）</h3>
            <button className="primary" type="button" onClick={openCreateAnn}>
              新建公告
            </button>
          </div>
          <div className="manage-list">
            {loading ? (
              <AdminListStatus loading />
            ) : (
              <>
                {announcements.map((a) => (
                  <div className="manage-item" key={a.id}>
                    <i>{a.kind === "changelog" ? "↺" : "!"}</i>
                    <div>
                      <b>
                        {a.pinned ? "[置顶] " : ""}
                        {a.title}
                      </b>
                      <small>
                        {KIND_LABEL[a.kind] || a.kind} ·{" "}
                        {a.status === "published" ? "已发布" : "草稿"}
                        {a.published_at
                          ? ` · ${new Date(a.published_at).toLocaleString("zh-CN")}`
                          : ""}
                      </small>
                    </div>
                    <span className={`badge ${a.status === "published" ? "" : "warn"}`}>
                      {a.status === "published" ? "已发布" : "草稿"}
                    </span>
                    <div className="actions">
                      <button type="button" onClick={() => openEditAnn(a)}>
                        编辑
                      </button>
                      <button type="button" disabled={busy} onClick={() => removeAnn(a)}>
                        删除
                      </button>
                    </div>
                  </div>
                ))}
                {announcements.length === 0 && (
                  <AdminListStatus empty emptyText="暂无公告，点击右上角新建" />
                )}
              </>
            )}
          </div>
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
                    <b>{BLOCK_LABELS[b.block_key] || b.block_key}</b>
                    <small>
                      {b.block_key} · v{b.version} · {b.title || "无标题"}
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
