import { useEffect, useState } from "react";
import { ApiError } from "../api/client";
import {
  getAdminExperiments,
  moveExperiment,
  patchExperiment,
  patchScene,
  type AdminExperiment,
  type AdminScene,
} from "../api/admin";
import { AdminListStatus } from "../components/AdminListStatus";
import { useToast } from "../context/ToastContext";

type SceneForm = {
  title: string;
  short_desc: string;
  option_a: string;
  option_b: string;
  option_a_text: string;
  option_b_text: string;
  enabled: boolean;
  required: boolean;
};

function formFromScene(s: AdminScene): SceneForm {
  return {
    title: s.title,
    short_desc: s.short_desc,
    option_a: s.option_a,
    option_b: s.option_b,
    option_a_text: s.option_a_text,
    option_b_text: s.option_b_text,
    enabled: s.enabled,
    required: s.required,
  };
}

function experimentStatusLabel(status: string): string {
  if (status === "active") return "已开放";
  if (status === "archived") return "已归档";
  return "已暂停";
}

function experimentStatusBadgeClass(status: string): string {
  if (status === "active") return "";
  if (status === "archived") return "danger";
  return "warn";
}

type Props = {
  /** 保存后进入演示模式并打开博弈页，便于完整体验 */
  onViewParticipant?: () => void | Promise<void>;
};

export function AdminExperimentsPage({ onViewParticipant }: Props) {
  const { toast } = useToast();
  const [items, setItems] = useState<AdminExperiment[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editScene, setEditScene] = useState<AdminScene | null>(null);
  const [editExp, setEditExp] = useState<AdminExperiment | null>(null);
  const [form, setForm] = useState<SceneForm | null>(null);
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");

  async function load() {
    setLoading(true);
    try {
      setItems(await getAdminExperiments());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load().catch((e) => {
      setLoading(false);
      toast(e instanceof ApiError ? e.message : "加载失败");
    });
  }, [toast]);

  async function run(fn: () => Promise<unknown>, okMsg: string) {
    setBusy(true);
    try {
      await fn();
      await load();
      toast(okMsg);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  function openEdit(exp: AdminExperiment, scene: AdminScene) {
    setEditExp(exp);
    setEditScene(scene);
    setForm(formFromScene(scene));
    setPreviewMode("desktop");
  }

  function closeEdit() {
    setEditScene(null);
    setEditExp(null);
    setForm(null);
  }

  async function saveScene(thenViewParticipant: boolean) {
    if (!editScene || !form) return;
    if (!form.title.trim()) {
      toast("请填写场景标题");
      return;
    }
    setBusy(true);
    try {
      await patchScene(editScene.id, {
        title: form.title.trim(),
        short_desc: form.short_desc,
        option_a: form.option_a,
        option_b: form.option_b,
        option_a_text: form.option_a_text,
        option_b_text: form.option_b_text,
        enabled: form.enabled,
        required: form.required,
      });
      await load();
      toast("场景已保存");
      closeEdit();
      if (thenViewParticipant && onViewParticipant) {
        await onViewParticipant();
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  const rounds = editExp?.rounds_per_scene ?? 10;

  if (editScene && form) {
    return (
      <div className="page editor-page">
        <button className="backbtn" type="button" onClick={closeEdit} disabled={busy}>
          ← 返回场景列表
        </button>
        <section className="hero card">
          <div>
            <div className="eyebrow">场景管理</div>
            <h2>
              编辑场景{editScene.no}：{form.title || editScene.title}
            </h2>
            <p>
              {editScene.scene_key}
              {editExp ? ` · ${editExp.title}` : ""}
              。左侧修改，右侧即时预览参与端效果。
            </p>
          </div>
        </section>

        <section className="card editor-workspace">
          <div className="scene-editor-body editor-split">
            <div className="scene-editor-form cms-form">
              <label className="field">
                场景标题
                <input
                  value={form.title}
                  onChange={(e) => setForm((f) => (f ? { ...f, title: e.target.value } : f))}
                />
              </label>
              <label className="field">
                简介
                <textarea
                  rows={3}
                  value={form.short_desc}
                  onChange={(e) =>
                    setForm((f) => (f ? { ...f, short_desc: e.target.value } : f))
                  }
                />
              </label>
              <div className="cms-option-grid">
                <label className="field">
                  选项 A 名称
                  <input
                    value={form.option_a}
                    onChange={(e) =>
                      setForm((f) => (f ? { ...f, option_a: e.target.value } : f))
                    }
                  />
                </label>
                <label className="field">
                  选项 B 名称
                  <input
                    value={form.option_b}
                    onChange={(e) =>
                      setForm((f) => (f ? { ...f, option_b: e.target.value } : f))
                    }
                  />
                </label>
              </div>
              <label className="field">
                选项 A 说明
                <textarea
                  rows={3}
                  value={form.option_a_text}
                  onChange={(e) =>
                    setForm((f) => (f ? { ...f, option_a_text: e.target.value } : f))
                  }
                />
              </label>
              <label className="field">
                选项 B 说明
                <textarea
                  rows={3}
                  value={form.option_b_text}
                  onChange={(e) =>
                    setForm((f) => (f ? { ...f, option_b_text: e.target.value } : f))
                  }
                />
              </label>
              <div className="scene-editor-checks">
                <div className="scene-open-control scene-open-control-inline">
                  <div className="scene-open-row">
                    <span>参与端开放</span>
                    <button
                      type="button"
                      className={`ym-switch${form.enabled ? " on" : ""}`}
                      role="switch"
                      aria-checked={form.enabled}
                      onClick={() =>
                        setForm((f) => (f ? { ...f, enabled: !f.enabled } : f))
                      }
                    >
                      <i />
                    </button>
                    <em className={form.enabled ? "ops-pill open" : "ops-pill closed"}>
                      {form.enabled ? "已开放" : "未开放"}
                    </em>
                  </div>
                  <p>关闭后，参与者将看不到该场景，也无法发起新的匹配。</p>
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={form.required}
                    onChange={(e) =>
                      setForm((f) => (f ? { ...f, required: e.target.checked } : f))
                    }
                  />
                  必做场景
                </label>
              </div>
            </div>

            <aside className="scene-editor-preview">
              <div className="scene-preview-toolbar">
                <strong>参与端实时预览</strong>
                <div className="scene-preview-modes">
                  <button
                    type="button"
                    className={previewMode === "desktop" ? "active" : ""}
                    onClick={() => setPreviewMode("desktop")}
                  >
                    桌面端
                  </button>
                  <button
                    type="button"
                    className={previewMode === "mobile" ? "active" : ""}
                    onClick={() => setPreviewMode("mobile")}
                  >
                    移动端
                  </button>
                </div>
              </div>
              <p className="ops-hint">左侧修改会立即反映在下方，无需先保存。</p>
              <div
                className={`scene-preview-frame${previewMode === "mobile" ? " is-mobile" : ""}`}
              >
                <article
                  className={`scenario-card card${form.enabled ? "" : " scene-preview-disabled"}`}
                  data-no={editScene.no}
                >
                  <span className="scenario-status">
                    {form.enabled ? "① 从此场景开始" : "未开放"}
                  </span>
                  <h3>{form.title || "场景标题"}</h3>
                  <p>{form.short_desc || "场景简介将显示在这里"}</p>
                  <div className="scenario-meta">
                    <i>{rounds} 轮</i>
                    <i>真人同步</i>
                    <i>A / B</i>
                    {form.required ? <i>必做</i> : <i>选做</i>}
                  </div>
                  <button
                    className={`primary scene-preview-cta${form.enabled ? "" : " is-closed"}`}
                    type="button"
                    tabIndex={-1}
                  >
                    {form.enabled ? "开始唯一一次匹配 →" : "场景未开放"}
                  </button>
                </article>

                <div className="scene-preview-choices">
                  <div className="eyebrow">对局选项预览</div>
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
          </div>

          <div className="editor-page-foot">
            <button className="secondary" type="button" onClick={closeEdit} disabled={busy}>
              取消
            </button>
            <div className="scene-editor-foot-right">
              <button
                className="secondary"
                type="button"
                disabled={busy}
                onClick={() => saveScene(false)}
              >
                {busy ? "保存中…" : "保存修改"}
              </button>
              <button
                className="primary"
                type="button"
                disabled={busy || !onViewParticipant}
                onClick={() => saveScene(true)}
                title="保存后进入演示模式查看博弈页"
              >
                保存并查看参与端
              </button>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="page">
      <section className="hero card">
        <div>
          <div className="eyebrow">实验运营</div>
          <h2 className="shell-title-dup">场景管理</h2>
          <p>
            在同一处开关场景、编辑文案，并用右侧实时预览确认参与端看到的内容。完整走流程仍可用顶栏「演示模式」。
          </p>
        </div>
      </section>

      <section className="card" style={{ marginTop: 18 }}>
        <div className="tablehead">
          <h3>实验与场景</h3>
          <span style={{ fontSize: 12, color: "#999" }}>
            暂停参与 ≠ 归档；场景开关只影响参与端是否可见
          </span>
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
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run(() => moveExperiment(exp.id, -1), "已上移")}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run(() => moveExperiment(exp.id, 1), "已下移")}
                    >
                      ↓
                    </button>
                    {exp.status === "archived" ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          run(
                            () => patchExperiment(exp.id, { status: "active" }),
                            "已重新开放参与",
                          )
                        }
                      >
                        开放参与
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            run(
                              () =>
                                patchExperiment(exp.id, {
                                  status: exp.status === "active" ? "draft" : "active",
                                }),
                              exp.status === "active" ? "已暂停参与" : "已开放参与",
                            )
                          }
                        >
                          {exp.status === "active" ? "暂停参与" : "开放参与"}
                        </button>
                        <button
                          type="button"
                          className="del"
                          disabled={busy}
                          title="归档表示实验正式结束，与暂停不同"
                          onClick={() => {
                            const ok = window.confirm(
                              "确定归档该实验？\n\n归档后参与端不可新开局；这与「暂停参与」不同，归档表示实验正式结束。",
                            );
                            if (!ok) return;
                            run(() => patchExperiment(exp.id, { status: "archived" }), "已归档");
                          }}
                        >
                          归档
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="scene-manage-list">
                  {exp.scenes.map((s) => (
                    <div className="scene-manage-card" key={s.id}>
                      <div className="scene-manage-main">
                        <b>
                          场景{s.no}：{s.title}
                        </b>
                        <small>
                          {s.short_desc.slice(0, 72)}
                          {s.short_desc.length > 72 ? "…" : ""}
                        </small>
                        <div className="scene-manage-tags">
                          <em className={s.enabled ? "ops-pill open" : "ops-pill closed"}>
                            {s.enabled ? "已开放" : "未开放"}
                          </em>
                          <em className="ops-pill health-good">{s.required ? "必做" : "选做"}</em>
                        </div>
                      </div>
                      <div className="scene-manage-side">
                        <div className="scene-open-control">
                          <div className="scene-open-row">
                            <span>参与端开放</span>
                            <button
                              type="button"
                              className={`ym-switch${s.enabled ? " on" : ""}`}
                              role="switch"
                              aria-checked={s.enabled}
                              disabled={busy}
                              title={s.enabled ? "关闭后参与端不可见" : "开启后参与端可见"}
                              onClick={() =>
                                run(
                                  () => patchScene(s.id, { enabled: !s.enabled }),
                                  s.enabled ? "已关闭参与端开放" : "已开启参与端开放",
                                )
                              }
                            >
                              <i />
                            </button>
                          </div>
                          <p>
                            关闭后，参与者将看不到该场景，也无法发起新的匹配；已在进行的对局仍可继续。后台仍可编辑。
                          </p>
                        </div>
                        <button
                          className="primary"
                          type="button"
                          disabled={busy}
                          onClick={() => openEdit(exp, s)}
                        >
                          编辑
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
