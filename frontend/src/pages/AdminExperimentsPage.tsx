import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { ApiError } from "../api/client";
import {
  getAdminExperiments,
  getOpsOverview,
  moveExperiment,
  patchExperiment,
  patchScene,
  type AdminExperiment,
  type AdminScene,
  type OpsSceneRow,
} from "../api/admin";
import { AdminListStatus } from "../components/AdminListStatus";
import { useToast } from "../context/ToastContext";
import { displayLabel } from "../lib/displayLabels";

type SceneForm = {
  title: string;
  short_desc: string;
  option_a: string;
  option_b: string;
  option_a_text: string;
  option_b_text: string;
  image_url: string;
  enabled: boolean;
  required: boolean;
};

function formFromScene(s: AdminScene): SceneForm {
  const content = { ...s, ...(s.draft_content ?? {}) };
  return {
    title: content.title,
    short_desc: content.short_desc,
    option_a: content.option_a,
    option_b: content.option_b,
    option_a_text: content.option_a_text,
    option_b_text: content.option_b_text,
    image_url: content.image_url ?? "",
    enabled: content.enabled,
    required: content.required,
  };
}

/** 统一状态：草稿 / 开放 / 暂停 / 归档 */
function experimentStatusLabel(status: string): string {
  return displayLabel("experiment_status", status, "未知状态");
}

function experimentStatusBadgeClass(status: string): string {
  if (status === "active") return "";
  if (status === "archived") return "danger";
  return "warn";
}

function sceneRunLabel(enabled: boolean, expStatus: string): string {
  if (expStatus === "archived") return "归档";
  if (expStatus !== "active") return "暂停";
  return enabled ? "开放" : "暂停";
}

function ScenePreview({
  scene,
  form,
  rounds,
  previewMode,
  onPreviewModeChange,
}: {
  scene: AdminScene;
  form: SceneForm;
  rounds: number;
  previewMode: "desktop" | "mobile";
  onPreviewModeChange: (mode: "desktop" | "mobile") => void;
}) {
  return (
    <aside className="scene-editor-preview">
      <div className="scene-preview-toolbar">
        <strong>参与端效果</strong>
        <div className="scene-preview-modes" aria-label="预览尺寸">
          <button
            type="button"
            className={previewMode === "desktop" ? "active" : ""}
            onClick={() => onPreviewModeChange("desktop")}
          >
            桌面端
          </button>
          <button
            type="button"
            className={previewMode === "mobile" ? "active" : ""}
            onClick={() => onPreviewModeChange("mobile")}
          >
            移动端
          </button>
        </div>
      </div>
      <div className={`scene-preview-frame${previewMode === "mobile" ? " is-mobile" : ""}`}>
        <article
          className={`scenario-card card${form.enabled ? "" : " scene-preview-disabled"}`}
          data-no={scene.no}
        >
          {form.image_url ? (
            <img className="scene-preview-image" src={form.image_url} alt={`${form.title || "场景"}提示`} />
          ) : (
            <div className="scene-image-placeholder">场景提示图片将在这里显示</div>
          )}
          <span className="scenario-status">{form.enabled ? "① 从此场景开始" : "暂停"}</span>
          <h3>{form.title || "场景标题"}</h3>
          <p>{form.short_desc || "场景简介将显示在这里"}</p>
          <div className="scenario-meta">
            <i>{rounds} 轮</i>
            <i>真人同步</i>
            <i>A / B</i>
            <i>{form.required ? "必做" : "选做"}</i>
          </div>
          <button
            className={`primary scene-preview-cta${form.enabled ? "" : " is-closed"}`}
            type="button"
            tabIndex={-1}
          >
            {form.enabled ? "开始唯一一次匹配 →" : "场景已暂停"}
          </button>
        </article>

        <div className="scene-preview-choices">
          <div className="choice-buttons">
            <button className="choice-btn" type="button" tabIndex={-1}>
              <b>A · {form.option_a || "选项 A"}</b>
              <span>{form.option_a_text || "选项 A 说明"}</span>
            </button>
            <button className="choice-btn" type="button" tabIndex={-1}>
              <b>B · {form.option_b || "选项 B"}</b>
              <span>{form.option_b_text || "选项 B 说明"}</span>
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}

type Props = {
  onViewParticipant?: () => void | Promise<void>;
};

function MoreMenu({
  busy,
  children,
}: {
  busy: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div className="row-more" ref={ref}>
      <button
        type="button"
        className="secondary row-more-btn"
        disabled={busy}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        title="更多操作"
      >
        <MoreHorizontal size={16} strokeWidth={2} aria-hidden />
        更多
      </button>
      {open ? (
        <div className="row-more-menu" role="menu" onClick={() => setOpen(false)}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function AdminExperimentsPage({ onViewParticipant }: Props) {
  const { toast } = useToast();
  const [items, setItems] = useState<AdminExperiment[]>([]);
  const [opsScenes, setOpsScenes] = useState<OpsSceneRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editScene, setEditScene] = useState<AdminScene | null>(null);
  const [editExp, setEditExp] = useState<AdminExperiment | null>(null);
  const [form, setForm] = useState<SceneForm | null>(null);
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");
  const [editorMode, setEditorMode] = useState<"preview" | "edit">("preview");

  const opsById = useMemo(() => {
    const m = new Map<number, OpsSceneRow>();
    opsScenes.forEach((s) => m.set(s.scene_id, s));
    return m;
  }, [opsScenes]);

  async function load(opts?: { silent?: boolean }) {
    const silent = opts?.silent === true;
    if (!silent) setLoading(true);
    try {
      const [exps, ops] = await Promise.all([
        getAdminExperiments(),
        getOpsOverview().catch(() => null),
      ]);
      setItems(exps);
      setOpsScenes(ops?.scenes ?? []);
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

  /** 操作后静默刷新，避免整表进入 loading 造成「页面刷新」感 */
  async function run(fn: () => Promise<unknown>, okMsg: string) {
    setBusy(true);
    try {
      await fn();
      await load({ silent: true });
      toast(okMsg);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  function patchSceneInList(scene: AdminScene) {
    setItems((prev) =>
      prev.map((exp) => ({
        ...exp,
        scenes: exp.scenes.map((s) => (s.id === scene.id ? { ...s, ...scene } : s)),
      })),
    );
    setOpsScenes((prev) =>
      prev.map((row) =>
        row.scene_id === scene.id ? { ...row, open: scene.enabled } : row,
      ),
    );
  }

  async function toggleSceneOpen(scene: AdminScene, expStatus: string) {
    if (busy) return;
    if (expStatus === "archived") {
      toast("实验已归档，无法单独开放或暂停场景");
      return;
    }
    setBusy(true);
    const nextEnabled = !scene.enabled;
    // 先本地切换，请求失败再回滚
    patchSceneInList({ ...scene, enabled: nextEnabled });
    try {
      const saved = await patchScene(scene.id, { enabled: nextEnabled });
      patchSceneInList(saved);
      toast(nextEnabled ? "已开放" : "已暂停");
    } catch (e) {
      patchSceneInList(scene);
      toast(e instanceof ApiError ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  function previewParticipant() {
    if (!onViewParticipant) {
      toast("当前无法进入预览参与端，请从侧栏底部进入");
      return;
    }
    void onViewParticipant();
  }

  function openEdit(exp: AdminExperiment, scene: AdminScene) {
    setEditExp(exp);
    setEditScene(scene);
    setForm(formFromScene(scene));
    setPreviewMode("desktop");
    setEditorMode("preview");
  }

  function closeEdit() {
    setEditScene(null);
    setEditExp(null);
    setForm(null);
  }

  async function saveScene(mode: "draft" | "publish", thenViewParticipant = false) {
    if (!editScene || !form) return;
    if (!form.title.trim()) {
      toast("请填写场景标题");
      return;
    }
    setBusy(true);
    try {
      const saved = await patchScene(editScene.id, {
        title: form.title.trim(),
        short_desc: form.short_desc,
        option_a: form.option_a,
        option_b: form.option_b,
        option_a_text: form.option_a_text,
        option_b_text: form.option_b_text,
        image_url: form.image_url,
        enabled: form.enabled,
        required: form.required,
        save_as_draft: mode === "draft",
      });
      patchSceneInList(saved);
      toast(mode === "draft" ? "草稿已保存，参与端不会同步刷新" : "场景已发布到参与端");
      if (mode === "publish") closeEdit();
      if (thenViewParticipant && onViewParticipant) {
        await onViewParticipant();
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  function duplicateSceneHint(scene: AdminScene) {
    toast(`「${scene.title}」复制需后端支持，当前请手动新建后粘贴文案`);
  }

  const rounds = editExp?.rounds_per_scene ?? 10;

  if (editScene && form) {
    return (
      <div className="page editor-page">
        <div className="scene-detail-head">
          <div>
            <button className="backbtn" type="button" onClick={closeEdit} disabled={busy}>
              ← 返回场景列表
            </button>
            <div className="scene-detail-title">
              <h2>场景{String(editScene.no).padStart(2, "0")}：{form.title || "未命名场景"}</h2>
              <span className={form.enabled ? "ops-pill open" : "ops-pill closed"}>
                {form.enabled ? "开放" : "暂停"}
              </span>
              <span className="ops-pill">{form.required ? "必做" : "选做"}</span>
              {editScene.draft_content ? <span className="ops-pill closed">有未发布草稿</span> : null}
            </div>
            <p>{editorMode === "preview" ? "检查参与者实际看到的场景内容。" : "修改左侧内容，右侧会同步显示参与端效果。"}</p>
          </div>
          {editorMode === "preview" ? (
            <button className="primary" type="button" onClick={() => setEditorMode("edit")}>
              编辑此场景
            </button>
          ) : (
            <button className="secondary" type="button" onClick={() => setEditorMode("preview")} disabled={busy}>
              返回预览
            </button>
          )}
        </div>

        {editorMode === "preview" ? (
          <section className="card scene-preview-page">
            <ScenePreview
              scene={editScene}
              form={form}
              rounds={rounds}
              previewMode={previewMode}
              onPreviewModeChange={setPreviewMode}
            />
          </section>
        ) : (
          <section className="card editor-workspace">
            <div className="scene-editor-body editor-split">
              <div className="scene-editor-form cms-form">
                <section className="scene-form-section">
                  <div className="scene-form-section-head">
                    <b>场景展示</b>
                    <small>{displayLabel("scene_keys", editScene.scene_key, "未命名场景")}</small>
                  </div>
                  <label className="field">
                    场景标题
                    <input value={form.title} onChange={(e) => setForm((f) => (f ? { ...f, title: e.target.value } : f))} />
                  </label>
                  <label className="field">
                    场景简介
                    <textarea rows={3} value={form.short_desc} onChange={(e) => setForm((f) => (f ? { ...f, short_desc: e.target.value } : f))} />
                  </label>
                  <label className="field">
                    场景提示图片 URL（可选）
                    <input type="url" placeholder="https://example.com/scene.jpg" value={form.image_url} onChange={(e) => setForm((f) => (f ? { ...f, image_url: e.target.value } : f))} />
                    <small>使用帮助参与者理解情境的图片，避免纯装饰素材。</small>
                  </label>
                </section>

                <section className="scene-form-section">
                  <div className="scene-form-section-head"><b>参与者选择</b></div>
                  <div className="cms-option-grid">
                    <label className="field">
                      选项 A 名称
                      <input value={form.option_a} onChange={(e) => setForm((f) => (f ? { ...f, option_a: e.target.value } : f))} />
                    </label>
                    <label className="field">
                      选项 B 名称
                      <input value={form.option_b} onChange={(e) => setForm((f) => (f ? { ...f, option_b: e.target.value } : f))} />
                    </label>
                  </div>
                  <label className="field">
                    选项 A 说明
                    <textarea rows={3} value={form.option_a_text} onChange={(e) => setForm((f) => (f ? { ...f, option_a_text: e.target.value } : f))} />
                  </label>
                  <label className="field">
                    选项 B 说明
                    <textarea rows={3} value={form.option_b_text} onChange={(e) => setForm((f) => (f ? { ...f, option_b_text: e.target.value } : f))} />
                  </label>
                </section>

                <section className="scene-form-section">
                  <div className="scene-form-section-head"><b>运行设置</b></div>
                  <div className="scene-runtime-summary">
                    <span>所属实验<b>{editExp?.title || "—"}</b></span>
                    <span>每场景轮数<b>{rounds} 轮</b></span>
                    <span>实验状态<b>{experimentStatusLabel(editExp?.status || "draft")}</b></span>
                  </div>
                  <div className="scene-setting-row">
                    <div><b>必做场景</b><small>关闭后，参与者可以跳过该场景。</small></div>
                    <button type="button" className={`ym-switch${form.required ? " on" : ""}`} role="switch" aria-checked={form.required} onClick={() => setForm((f) => (f ? { ...f, required: !f.required } : f))}><i /></button>
                  </div>
                  <div className="scene-setting-row">
                    <div><b>参与端开放</b><small>暂停后不可发起新匹配，进行中的对局不受影响。</small></div>
                    <button type="button" className={`ym-switch${form.enabled ? " on" : ""}`} role="switch" aria-checked={form.enabled} onClick={() => setForm((f) => (f ? { ...f, enabled: !f.enabled } : f))}><i /></button>
                  </div>
                </section>
              </div>

              <ScenePreview
                scene={editScene}
                form={form}
                rounds={rounds}
                previewMode={previewMode}
                onPreviewModeChange={setPreviewMode}
              />
            </div>

            <div className="editor-page-foot">
              <button className="secondary" type="button" onClick={() => setEditorMode("preview")} disabled={busy}>取消编辑</button>
              <div className="scene-editor-foot-right">
                <button className="secondary" type="button" disabled={busy} onClick={() => void saveScene("draft")}>{busy ? "保存中…" : "保存草稿"}</button>
                <button className="primary" type="button" disabled={busy} onClick={() => void saveScene("publish")}>发布到参与端</button>
              </div>
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="page">
      <section className="card" style={{ marginTop: 0 }}>
        <div className="tablehead">
          <h3>实验与场景</h3>
        </div>
        <div className="manage-list">
          {loading ? (
            <AdminListStatus loading />
          ) : items.length === 0 ? (
            <AdminListStatus empty emptyText="暂无实验" />
          ) : (
            items.map((exp, i) => (
              <div key={exp.id} className="manage-block">
                <div className="manage-item">
                  <i>{String(i + 1).padStart(2, "0")}</i>
                  <div>
                    <b>{exp.title}</b>
                    <small>
                      {exp.code} · {exp.rounds_per_scene} 轮/场景 · {exp.scenes.length} 个场景
                    </small>
                  </div>
                  <span className={`badge ${experimentStatusBadgeClass(exp.status)}`}>
                    {experimentStatusLabel(exp.status)}
                  </span>
                  <div className="actions">
                    {exp.status === "archived" ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          run(
                            () => patchExperiment(exp.id, { status: "active" }),
                            "已重新开放",
                          )
                        }
                      >
                        开放
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          run(
                            () =>
                              patchExperiment(exp.id, {
                                status: exp.status === "active" ? "draft" : "active",
                              }),
                            exp.status === "active" ? "已暂停" : "已开放",
                          )
                        }
                      >
                        {exp.status === "active" ? "暂停" : "开放"}
                      </button>
                    )}
                    <MoreMenu busy={busy}>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={busy}
                        onClick={() => run(() => moveExperiment(exp.id, -1), "已上移")}
                      >
                        上移
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={busy}
                        onClick={() => run(() => moveExperiment(exp.id, 1), "已下移")}
                      >
                        下移
                      </button>
                      {exp.status !== "archived" ? (
                        <button
                          type="button"
                          role="menuitem"
                          className="danger"
                          disabled={busy}
                          onClick={() => {
                            const ok = window.confirm(
                              "确定归档该实验？\n\n归档后参与端不可新开局；这与「暂停」不同，归档表示实验正式结束。",
                            );
                            if (!ok) return;
                            run(() => patchExperiment(exp.id, { status: "archived" }), "已归档");
                          }}
                        >
                          归档
                        </button>
                      ) : null}
                    </MoreMenu>
                  </div>
                </div>

                <div className="scene-manage-table">
                  <div className="scene-manage-head">
                    <span>场景名称</span>
                    <span>状态</span>
                    <span>参与</span>
                    <span>完成率</span>
                    <span>负责人</span>
                    <span>操作</span>
                  </div>
                  <div className="scene-manage-list">
                    {exp.scenes.map((s) => {
                      const ops = opsById.get(s.id);
                      return (
                        <div className="scene-manage-row" key={s.id}>
                          <div className="scene-manage-main">
                            <b>
                              场景{s.no}：{s.title}
                            </b>
                            <small>
                              {s.short_desc.slice(0, 56)}
                              {s.short_desc.length > 56 ? "…" : ""}
                              {s.required ? " · 必做" : " · 选做"}
                              {s.image_url ? " · 有提示图" : ""}
                              {s.draft_content ? " · 有未发布草稿" : ""}
                            </small>
                          </div>
                          <em
                            className={
                              sceneRunLabel(s.enabled, exp.status) === "开放"
                                ? "ops-pill open"
                                : "ops-pill closed"
                            }
                          >
                            {sceneRunLabel(s.enabled, exp.status)}
                          </em>
                          <span>{ops ? ops.participants : "—"}</span>
                          <span>{ops ? `${ops.completion_rate}%` : "—"}</span>
                          <span>—</span>
                          <div className="scene-manage-ops">
                            <button
                              className="primary"
                              type="button"
                              disabled={busy}
                              onClick={() => openEdit(exp, s)}
                            >
                              预览
                            </button>
                            <MoreMenu busy={busy}>
                              <button
                                type="button"
                                role="menuitem"
                                disabled={busy}
                                onClick={() => previewParticipant()}
                              >
                                预览参与端
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                disabled={busy}
                                onClick={() => duplicateSceneHint(s)}
                              >
                                复制
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                disabled={busy}
                                onClick={() => toggleSceneOpen(s, exp.status)}
                              >
                                {s.enabled ? "暂停" : "开放"}
                              </button>
                            </MoreMenu>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

    </div>
  );
}
