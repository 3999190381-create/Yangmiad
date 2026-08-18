import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import * as gamesApi from "../api/games";
import type { Comprehension, PvpMatch, Scene, StagProgress } from "../api/games";
import * as surveyApi from "../api/survey";
import type { Personality } from "../api/survey";
import { useDemo } from "../context/DemoContext";
import { useToast } from "../context/ToastContext";
import { LabLoader } from "../components/LabLoader";
import { PersonalityPortrait } from "../components/PersonalityPortrait";
import { useSiteContent } from "../hooks/useSite";
import { dimensionsFromScores } from "../lib/personalityMeta";

type Stage = "lobby" | "comprehension" | "scenes" | "matching" | "matched" | "pvp";

/** 用服务端 seconds_left 校准，本地平滑跳动，避免每秒整跳。 */
function useLocalSeconds(secondsLeft: number | null | undefined, syncKey: string) {
  const [left, setLeft] = useState(secondsLeft ?? 0);
  const endsAt = useRef<number | null>(null);

  useEffect(() => {
    if (secondsLeft == null) {
      endsAt.current = null;
      setLeft(0);
      return;
    }
    endsAt.current = Date.now() + secondsLeft * 1000;
    setLeft(secondsLeft);
  }, [secondsLeft, syncKey]);

  useEffect(() => {
    if (endsAt.current == null) return;
    const tick = () => {
      if (endsAt.current == null) return;
      setLeft(Math.max(0, Math.ceil((endsAt.current - Date.now()) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [syncKey, secondsLeft]);

  return left;
}

function useElapsedSeconds(active: boolean) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    if (!active) {
      setSec(0);
      return;
    }
    setSec(0);
    const started = Date.now();
    const id = window.setInterval(() => setSec(Math.floor((Date.now() - started) / 1000)), 500);
    return () => window.clearInterval(id);
  }, [active]);
  return sec;
}

export function GamesPage() {
  const { toast } = useToast();
  const {
    demoMode,
    skipSurvey: demoSkipSurvey,
    getScenes: demoGetScenes,
    startBotSession,
    playRound: demoPlayRound,
    skipSession: demoSkipSession,
    getMyResponse: demoGetMyResponse,
  } = useDemo();
  const { byKey: content } = useSiteContent();
  const [progress, setProgress] = useState<StagProgress | null>(null);
  const [stage, setStage] = useState<Stage>("lobby");
  const [scene, setScene] = useState<Scene | null>(null);
  const [pvp, setPvp] = useState<PvpMatch | null>(null);
  const [comprehension, setComprehension] = useState<Comprehension | null>(null);
  const [comprehensionAnswers, setComprehensionAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [finishPersonality, setFinishPersonality] = useState<Personality | null>(null);
  const [finishPersonalityLoading, setFinishPersonalityLoading] = useState(false);
  const lastHistLen = useRef(0);
  const matchFlashTimer = useRef<number | null>(null);
  const zeroPollKey = useRef("");
  const matchNotifiedId = useRef<number | null>(null);
  const matchFetchRef = useRef<{ id: number; promise: Promise<PvpMatch> } | null>(null);

  const fetchMatchOnce = useCallback((id: number) => {
    const cur = matchFetchRef.current;
    if (cur && cur.id === id) return cur.promise;
    const promise = gamesApi.getPvpMatch(id).finally(() => {
      if (matchFetchRef.current?.promise === promise) matchFetchRef.current = null;
    });
    matchFetchRef.current = { id, promise };
    return promise;
  }, []);

  const waitSec = useElapsedSeconds(stage === "matching");
  const syncKey = pvp ? `${pvp.id}-${pvp.current_round}-${pvp.round_deadline ?? ""}` : "";
  const secondsLeft = useLocalSeconds(
    stage === "pvp" && pvp?.status === "playing" ? pvp.seconds_left : null,
    syncKey,
  );

  const bindScene = useCallback(
    (m: PvpMatch, fallback?: Scene | null) => {
      const fromProgress = progress?.scenes.find((s) => s.scene_key === m.scene_key);
      if (fromProgress) {
        setScene(fromProgress);
        return fromProgress;
      }
      if (fallback && fallback.scene_key === m.scene_key) {
        setScene(fallback);
        return fallback;
      }
      return null;
    },
    [progress],
  );

  const enterMatchedFlash = useCallback(
    (m: PvpMatch) => {
      if (matchNotifiedId.current === m.id) {
        setStage("pvp");
        return;
      }
      matchNotifiedId.current = m.id;
      setStage("matched");
      toast(`已匹配到 ${m.opponent_nickname || "对手"}`);
      if (matchFlashTimer.current) window.clearTimeout(matchFlashTimer.current);
      matchFlashTimer.current = window.setTimeout(() => setStage("pvp"), 1100);
    },
    [toast],
  );

  const reload = useCallback(async () => {
    const data = demoMode ? await demoGetScenes() : await gamesApi.getScenes();
    setProgress(data);
    return data;
  }, [demoMode, demoGetScenes]);

  useEffect(() => {
    reload()
      .catch((e) => toast(e instanceof ApiError ? e.message : "加载失败"))
      .finally(() => setLoading(false));
  }, [reload, toast]);

  useEffect(() => {
    return () => {
      if (matchFlashTimer.current) window.clearTimeout(matchFlashTimer.current);
    };
  }, []);

  /** 全部对局结束后拉取人格反馈（此前故意延迟到博弈完成才展示） */
  useEffect(() => {
    if (stage !== "pvp" || pvp?.status !== "finished") {
      setFinishPersonality(null);
      setFinishPersonalityLoading(false);
      return;
    }
    let cancelled = false;
    setFinishPersonalityLoading(true);
    (async () => {
      try {
        const resp = demoMode
          ? await demoGetMyResponse()
          : await surveyApi.getMyResponse();
        if (cancelled) return;
        if (resp.feedback_unlocked && resp.personality) {
          setFinishPersonality(resp.personality);
        } else {
          setFinishPersonality(null);
        }
      } catch {
        if (!cancelled) setFinishPersonality(null);
      } finally {
        if (!cancelled) setFinishPersonalityLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [stage, pvp?.status, pvp?.id, demoMode, demoGetMyResponse]);

  useEffect(() => {
    if (demoMode) return;
    if ((stage !== "matching" && stage !== "matched" && stage !== "pvp") || pvp?.id == null) return;
    if (pvp.status === "finished" || pvp.status === "cancelled") return;

    const matchId = pvp.id;
    let cancelled = false;
    let running = false;
    let timer: number | null = null;

    const schedule = (delay: number) => {
      if (!cancelled) timer = window.setTimeout(poll, delay);
    };
    const poll = async () => {
      if (cancelled) return;
      if (document.visibilityState === "hidden") {
        schedule(1000);
        return;
      }
      if (running) return;
      running = true;
      try {
        const m = await fetchMatchOnce(matchId);
        if (!cancelled) {
          if (m.id !== matchId) {
            lastHistLen.current = 0;
            toast(`第一场景已完成，继续与同一对手进入「${m.scene_title}」`);
          }
          setPvp(m);
          bindScene(m);
          if (m.status === "playing" && (stage === "matching" || stage === "matched")) {
            if (stage === "matching") enterMatchedFlash(m);
          }
          if (m.status === "finished") {
            reload().catch(() => undefined);
          }
        }
      } catch {
        // Poll failures are transient; the next cycle retries.
      } finally {
        running = false;
        schedule(1000);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible" || running) return;
      if (timer != null) window.clearTimeout(timer);
      schedule(0);
    };

    schedule(1000);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      if (timer != null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [demoMode, stage, pvp?.id, pvp?.status, reload, bindScene, enterMatchedFlash, toast, fetchMatchOnce]);

  // 轮次结算 / 超时提示
  useEffect(() => {
    if (!pvp || stage !== "pvp") {
      lastHistLen.current = pvp?.history.length ?? 0;
      return;
    }
    const len = pvp.history.length;
    if (len > lastHistLen.current) {
      const latest = pvp.history[len - 1];
      if (latest?.my_timed_out) toast("本轮超时未选，得 0 分");
      else if (latest?.opponent_timed_out) toast("对方超时，本轮已按规则结算");
    }
    lastHistLen.current = len;
  }, [pvp, stage, toast]);

  // 倒计时归零时立刻拉一次；与轮询共用同一请求，避免双拉
  useEffect(() => {
    if (demoMode) return;
    if (stage !== "pvp" || !pvp || pvp.status !== "playing") return;
    if (secondsLeft > 0) return;
    const key = `${pvp.id}-${pvp.current_round}`;
    if (zeroPollKey.current === key) return;
    zeroPollKey.current = key;
    const matchId = pvp.id;
    fetchMatchOnce(matchId)
      .then((m) => {
        setPvp(m);
        bindScene(m);
      })
      .catch(() => undefined);
  }, [demoMode, secondsLeft, stage, pvp, bindScene, fetchMatchOnce]);

  async function enterStag() {
    if (!progress?.unlock_games) {
      toast(
        progress?.survey_quality_failed
          ? "本次问卷未达到真人博弈的数据质量要求"
          : !progress?.survey_done
            ? demoMode
              ? "请先在预览参与端中提交问卷"
              : "请先完成 BFI-44 问卷"
            : progress?.experiment_status !== "active"
              ? "实验暂未开放"
              : "当前无法开始",
      );
      return;
    }
    if (demoMode) {
      setStage("scenes");
      return;
    }
    if (!progress.comprehension_passed) {
      setBusy(true);
      try {
        const check = await gamesApi.getComprehension();
        setComprehension(check);
        if (check.passed) {
          await reload();
          setStage("scenes");
        } else {
          setStage("comprehension");
        }
      } catch (e) {
        toast(e instanceof ApiError ? e.message : "加载理解检查失败");
      } finally {
        setBusy(false);
      }
      return;
    }
    setStage("scenes");
  }

  async function skipDemoToScenes() {
    if (!demoMode || busy) return;
    setBusy(true);
    try {
      await demoSkipSurvey();
      const nextProgress = await demoGetScenes();
      setProgress(nextProgress);
      setStage("scenes");
      toast("已生成模拟问卷数据，直接进入场景预览");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "跳过前置流程失败");
    } finally {
      setBusy(false);
    }
  }

  async function checkComprehension() {
    if (!comprehension) {
      toast("理解检查题目尚未加载完成，请稍后重试");
      return;
    }
    const missing = comprehension.questions.find(
      (question) => !comprehensionAnswers[question.question_id],
    );
    if (missing) {
      toast("请完成全部理解检查题");
      return;
    }
    setBusy(true);
    try {
      const result = await gamesApi.submitComprehension(comprehensionAnswers);
      setComprehension(result);
      if (result.passed) {
        await reload();
        toast("理解检查已通过，可以进入真人匹配");
        setStage("scenes");
      } else {
        toast(`还有 ${result.incorrect_ids.length} 题不正确，请根据规则重新检查`);
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "提交理解检查失败");
    } finally {
      setBusy(false);
    }
  }

  async function startPvp(s: Scene) {
    if (!demoMode && progress) {
      if (progress.all_done) {
        toast("正式实验已完成，不能再次匹配");
        return;
      }
      if (progress.participation_locked && !progress.active_match_id) {
        toast("该账号已经使用过真人实验资格，不能再次匹配");
        return;
      }
      const firstRequired = progress.scenes.find((x) => x.required) || progress.scenes[0];
      if (firstRequired && s.scene_key !== firstRequired.scene_key) {
        toast("请从第一个必做场景开始；其余场景会在完成后自动进入");
        return;
      }
    }
    setBusy(true);
    setScene(s);
    lastHistLen.current = 0;
    zeroPollKey.current = "";
    matchNotifiedId.current = null;
    try {
      if (demoMode) {
        const m = await startBotSession(s.scene_key);
        setPvp(m);
        bindScene(m, s);
        toast("已匹配演示机器人（每轮约 60% 偏向一侧，长期均匀）");
        setStage("pvp");
        return;
      }
      const m = await gamesApi.joinPvpQueue(s.scene_key);
      setPvp(m);
      bindScene(m, s);
      if (m.resumed && m.status === "playing") {
        toast("继续未完成的对局");
        setStage("pvp");
        return;
      }
      if (m.resumed && m.status === "waiting") {
        toast("你仍在匹配队列中");
        setStage("matching");
        return;
      }
      if (m.status === "playing") {
        enterMatchedFlash(m);
      } else {
        setStage("matching");
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "匹配失败");
      setStage("scenes");
    } finally {
      setBusy(false);
    }
  }

  async function playPvp(choice: "A" | "B") {
    if (!pvp) return;
    if (!demoMode && secondsLeft <= 0) {
      toast("本轮已超时");
      return;
    }
    setBusy(true);
    try {
      const next = demoMode
        ? await demoPlayRound(pvp.id, choice)
        : await gamesApi.submitPvpChoice(pvp.id, choice, pvp.current_round);
      if (!demoMode && next.id !== pvp.id) {
        lastHistLen.current = 0;
        toast(`第一场景已完成，继续与同一对手进入「${next.scene_title}」`);
      }
      setPvp(next);
      bindScene(next);
      if (next.status === "finished") {
        await reload();
        toast(demoMode ? "演示对局已结束，可再次进入场景重玩" : "真人对局已结束");
      }
    } catch (e) {
      if (!demoMode && e instanceof ApiError && e.status === 409) {
        toast(e.message);
        const fresh = await gamesApi.getPvpMatch(pvp.id).catch(() => null);
        if (fresh) {
          setPvp(fresh);
          bindScene(fresh);
        }
      } else {
        toast(e instanceof ApiError ? e.message : "提交失败");
      }
    } finally {
      setBusy(false);
    }
  }

  async function skipDemoRounds() {
    if (!demoMode || !pvp || busy) return;
    setBusy(true);
    try {
      const next = await demoSkipSession(pvp.id);
      setPvp(next);
      bindScene(next);
      await reload();
      toast("已使用模拟选择完成剩余轮次");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "跳过剩余轮次失败");
    } finally {
      setBusy(false);
    }
  }

  async function cancelMatching() {
    try {
      const res = await gamesApi.cancelPvpQueue();
      if (res.cancelled) {
        setPvp(null);
        setStage("scenes");
        return;
      }
      if (res.status === "playing" && res.match_id) {
        toast(res.detail || "已匹配成功，无法取消");
        const m = await gamesApi.getPvpMatch(res.match_id);
        setPvp(m);
        bindScene(m);
        enterMatchedFlash(m);
        return;
      }
      setPvp(null);
      setStage("scenes");
    } catch {
      toast("取消失败");
    }
  }

  if (loading) {
    return (
      <div className="page lab-page-loading">
        <LabLoader message="加载实验…" size="lg" />
      </div>
    );
  }

  if (stage === "lobby") {
    const lobby = content["games.lobby"];
    return (
      <div className="page page-soft-in">
        {!progress?.unlock_games && (
          <div className="alert">
            <i>!</i>
            <div>
              <b>
                {progress?.survey_quality_failed
                  ? "本次实验资格审核未通过"
                  : !progress?.survey_done
                    ? "博弈入口暂未解锁"
                    : progress?.experiment_status !== "active"
                      ? "实验暂未开放"
                      : "博弈入口暂未解锁"}
              </b>
              <small>
                {progress?.survey_quality_failed
                  ? "该答卷不会进入人格对决样本，也无法进入真人匹配；如遇技术故障请联系实验管理员。"
                  : !progress?.survey_done
                    ? "完成 BFI-44 问卷后即可进入全部实验。"
                    : progress?.experiment_status !== "active"
                      ? "管理员已关闭本实验，请稍后再试或联系实验组织者。"
                      : "当前无法开始新对局。"}
              </small>
            </div>
            {demoMode && !progress?.survey_done ? (
              <button className="secondary demo-skip-button" type="button" disabled={busy} onClick={skipDemoToScenes}>
                {busy ? "生成中…" : "跳过问卷，查看场景"}
              </button>
            ) : null}
          </div>
        )}
        <div className="section-head">
          <div>
            <div className="eyebrow">实验大厅</div>
            <h2>{lobby?.title || "选择一种博弈"}</h2>
            <p>{lobby?.body || "观察在不同收益结构下，你如何建立信任、权衡风险。"}</p>
          </div>
        </div>
        <div className="games">
          <article className={`game card ${progress?.unlock_games ? "" : "locked"}`}>
            <div className="art prison">
              <span>01 · 囚徒困境</span>
              <div className="art-motif prison-motif" aria-hidden>
                <b className="art-glow" />
                <div className="bars">
                  {Array.from({ length: 5 }, (_, i) => (
                    <i key={i} />
                  ))}
                </div>
                <em className="prison-balance">
                  <i />
                  <i />
                </em>
              </div>
            </div>
            <div className="gamebody">
              <span>非零和 · 同时行动</span>
              <h3>囚徒困境</h3>
              <p>合作带来稳定收益，单方面背叛可能获得更高回报。</p>
              <button
                className="primary"
                type="button"
                onClick={() => toast("囚徒困境将在后续版本补充完整对局")}
              >
                后续开放 →
              </button>
            </div>
          </article>
          <article className={`game card ${progress?.unlock_games ? "" : "locked"}`}>
            <div className="art stag">
              <span>02 · 猎鹿博弈</span>
              <div className="art-motif stag-motif" aria-hidden>
                <b className="art-glow" />
                <i className="stag-hill" />
                <i className="stag-tree t1" />
                <i className="stag-tree t2" />
                <i className="stag-tree t3" />
                <em className="stag-balance">
                  <i />
                  <i />
                </em>
                <i className="stag-mark" />
              </div>
            </div>
            <div className="gamebody">
              <span>{demoMode ? "协调博弈 · 演示机器人" : "协调博弈 · 真人匹配"}</span>
              <h3>猎鹿博弈</h3>
              <p>
                {demoMode
                  ? "与演示机器人对局，可完整交互并重复提交；结果仅保存在本次演示内存中。"
                  : "匹配在线参与者同步对局；每轮 15 秒，超时未选本轮得 0 分。"}
              </p>
              <div className="stats">
                <span>
                  <b>{progress?.rounds_per_scene ?? 10}</b>轮/场
                </span>
                <span>
                  <b>{demoMode ? "人机" : "真人"}</b>匹配
                </span>
                <span>
                  <b>{demoMode ? "—" : "15"}</b>
                  {demoMode ? "限时关闭" : "秒/轮"}
                </span>
              </div>
              <button className="primary" type="button" onClick={enterStag}>
                {progress?.unlock_games
                  ? demoMode
                    ? "进入演示对局 →"
                    : progress.active_match_id
                      ? "继续正式实验 →"
                      : progress.all_done || progress.participation_locked
                        ? "查看实验状态 →"
                        : "进入唯一一次正式实验 →"
                  : progress?.survey_quality_failed
                    ? "无法进入真人匹配"
                    : "完成问卷后解锁 →"}
              </button>
            </div>
          </article>
        </div>
      </div>
    );
  }

  if (stage === "comprehension" && comprehension) {
    const incorrect = new Set(comprehension.incorrect_ids);
    return (
      <div className="page page-soft-in">
        <button className="backbtn" type="button" onClick={() => setStage("lobby")}>
          ← 返回博弈大厅
        </button>
        <section className="hero card">
          <div>
            <div className="eyebrow">规则理解检查</div>
            <h2>猎鹿博弈规则理解检查</h2>
            <p>全部答对后才能进入真人匹配。答错可以复习规则后再次检查，不影响人格问卷。</p>
          </div>
        </section>

        <div className="card" style={{ marginTop: 18, padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>得分规则</h3>
          <p>A/A：双方各 10 分；A/B：A 方 0 分、B 方 6 分；B/B：双方各 6 分。</p>
          <p style={{ marginBottom: 0 }}>每轮双方同时独立选择，不能提前看到对方本轮选择。</p>
        </div>

        <div style={{ display: "grid", gap: 14, marginTop: 18 }}>
          {comprehension.questions.map((question, index) => (
            <section
              className="card"
              key={question.question_id}
              style={{
                padding: 20,
                borderColor: incorrect.has(question.question_id) ? "#d95c5c" : undefined,
              }}
            >
              <h3 style={{ marginTop: 0 }}>
                {index + 1}. {question.prompt}
              </h3>
              <div style={{ display: "grid", gap: 8 }}>
                {question.options.map((option) => (
                  <label key={option.value} style={{ display: "flex", gap: 9, alignItems: "center" }}>
                    <input
                      type="radio"
                      name={`comprehension-${question.question_id}`}
                      value={option.value}
                      checked={comprehensionAnswers[question.question_id] === option.value}
                      onChange={() =>
                        setComprehensionAnswers((previous) => ({
                          ...previous,
                          [question.question_id]: option.value,
                        }))
                      }
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
              {incorrect.has(question.question_id) && (
                <small style={{ color: "#c94848" }}>本题不正确，请对照上方规则重新选择。</small>
              )}
            </section>
          ))}
        </div>
        <button
          className="primary"
          type="button"
          disabled={busy}
          onClick={checkComprehension}
          style={{ marginTop: 18 }}
        >
          {busy ? "检查中…" : "提交理解检查"}
        </button>
      </div>
    );
  }

  if (stage === "scenes" && progress) {
    const firstRequiredScene = progress.scenes.find((item) => item.required);
    const cannotResume =
      !demoMode &&
      progress.participation_locked &&
      !progress.active_match_id &&
      !progress.all_done;
    return (
      <div className="page page-soft-in game-scenes-page">
        <button className="backbtn" type="button" onClick={() => setStage("lobby")}>
          ← 返回博弈大厅
        </button>
        <div className="section-head">
          <div>
            <div className="eyebrow">{demoMode ? "猎鹿博弈 · 演示" : "猎鹿博弈 · 真人匹配"}</div>
            <h2>{demoMode ? "猎鹿博弈 · 演示对局" : "猎鹿博弈 · 真人匹配"}</h2>
            <p>
              {demoMode
                ? "对手为演示机器人：每轮随机偏向一侧约 60%，长期 A/B 近似均匀。可任意场景重复开局，数据不保存。"
                : "你只会匹配一次真人对手，之后双方按顺序连续完成下面两个场景。整个正式实验结束后不能再次匹配或更换对手。"}
            </p>
          </div>
        </div>
        <div className={`completion-banner card game-progress-card ${progress.all_done ? "complete" : ""}`}>
          <div>
            <span>{progress.all_done ? "实验已完成" : "必做进度"}</span>
            <b>
              {demoMode
                ? progress.all_done
                  ? "演示场景均已玩过，仍可点任意场景重开"
                  : `演示进度：${progress.done_count} / ${progress.required_count}`
                : progress.all_done
                  ? "你已完成唯一一次正式真人实验"
                  : cannotResume
                    ? "该账号已经使用过真人实验资格，不能再次匹配"
                    : progress.active_match_id
                      ? `固定对手实验进行中：${progress.done_count} / ${progress.required_count} 个场景`
                      : `待完成场景：${progress.done_count} / ${progress.required_count}`}
            </b>
            <small>
              {demoMode
                ? "预览参与端 · 可重复 · 不写入正式实验数据"
                : "一次匹配 · 同一对手 · 两个场景连续完成 · 不允许重复参加"}
            </small>
          </div>
          <strong>
            {progress.done_count}/{progress.required_count}
          </strong>
        </div>
        <div className="scene-grid">
          {progress.scenes.map((s) => {
            const isFirstRequired = s.scene_key === firstRequiredScene?.scene_key;
            return (
            <article
              key={s.scene_key}
              className={`scenario-card card ${!demoMode && (s.completed || progress.all_done) ? "completed" : ""}`}
              data-no={s.no}
            >
              {s.image_url ? <div className="scene-preview-image participant-scene-image"><img src={s.image_url} alt={`${s.title}场景示意图`} /></div> : null}
              <span className="scenario-status">
                {demoMode
                  ? s.completed
                    ? "可重玩"
                    : "可进入"
                  : s.completed
                    ? "✓ 已完成"
                    : progress.all_done
                      ? "✓ 实验已结束"
                      : isFirstRequired
                        ? progress.active_match_id
                          ? "● 点击继续当前实验"
                          : "① 从此场景开始"
                        : "② 与同一对手自动进入"}
              </span>
              <h3>{s.title}</h3>
              <p>{s.short_desc}</p>
              <div className="scenario-meta">
                <i>{progress.rounds_per_scene} 轮</i>
                <i>{demoMode ? "人机即时" : "真人同步"}</i>
                <i>{s.completed && !demoMode ? `得分 ${s.best_score}` : "A / B"}</i>
              </div>
              <button
                className="primary"
                type="button"
                disabled={busy}
                onClick={() => startPvp(s)}
              >
                {demoMode
                  ? s.completed
                    ? "再次演示 →"
                    : "开始演示 →"
                  : progress.all_done
                    ? "正式实验已完成"
                    : cannotResume
                      ? "真人实验资格已使用"
                      : isFirstRequired
                        ? progress.active_match_id
                          ? "继续当前实验 →"
                          : "开始唯一一次匹配 →"
                        : "完成第一场景后自动进入"}
              </button>
            </article>
            );
          })}
        </div>
      </div>
    );
  }

  if (stage === "matching" && pvp) {
    const spinDeg = ((waitSec % 12) / 12) * 360;
    return (
      <div className="page page-soft-in">
        <section className="hero card matchmaking-hero">
          <div>
            <div className="eyebrow">正在匹配</div>
            <h2>
              正在匹配真人对手
              <span className="match-dots" aria-hidden>
                <i /><i /><i />
              </span>
            </h2>
            <p>
              场景：{scene?.title || pvp.scene_title}。请保持页面打开，匹配成功后将自动进入第 1
              轮（每轮 15 秒）。
            </p>
            <div className="match-meta">
              <span>
                已等待 <b>{waitSec}</b> 秒
              </span>
              <span>同步限时 · 15 秒/轮</span>
            </div>
          </div>
          <div
            className="ring match-search-ring"
            style={{ ["--p" as string]: `${spinDeg}deg` }}
            aria-label="正在搜索对手"
          >
            <b>搜</b>
          </div>
        </section>
        <div className="match-pulse-bar" aria-hidden>
          <i />
        </div>
        <div className="rule-actions">
          <small>队列中仅匹配同一场景的在线参与者</small>
          <button className="secondary" type="button" onClick={() => cancelMatching()}>
            取消匹配
          </button>
        </div>
      </div>
    );
  }

  if (stage === "matched" && pvp) {
    return (
      <div className="page page-soft-in">
        <section className="hero card match-found-hero">
          <div>
            <div className="eyebrow">匹配成功</div>
            <h2>匹配成功</h2>
            <p>
              对手 <b>{pvp.opponent_nickname || "参与者"}</b> 已就位，即将开始第 1 轮…
            </p>
          </div>
          <div className="ring match-found-ring" style={{ ["--p" as string]: "360deg" }}>
            <b>✓</b>
          </div>
        </section>
      </div>
    );
  }

  if (stage === "pvp" && scene && pvp) {
    if (pvp.status === "finished") {
      return (
        <div className="page page-soft-in">
          <section className="finish card game-result-card">
            <div className="game-result-head">
              <div className="trophy">✦</div>
              <div>
                <div className="eyebrow">{demoMode ? "演示对局结束" : "真人匹配对局结束"}</div>
                <h2>{scene.title}</h2>
                <p>对手：{pvp.opponent_nickname || "对手"}</p>
              </div>
            </div>
            <div className="game-result-scores">
              <div>
                <span>你的得分</span>
                <strong>{pvp.my_score}</strong>
              </div>
              <i>VS</i>
              <div>
                <span>对方得分</span>
                <strong>{pvp.opponent_score}</strong>
              </div>
            </div>
            <div className="game-result-note">
              {demoMode
                ? "本局仅为演示，结果不会写入正式实验数据。你可以返回场景列表继续检查其他场景。"
                : "你已与同一位对手完成全部场景。本次正式实验资格已使用，不能重新匹配或更换对手。"}
            </div>
          </section>

          <section className="finish-personality card">
            <div className="eyebrow">人格反馈</div>
            {finishPersonalityLoading ? (
              <p className="finish-personality-loading">正在生成你的人格反馈…</p>
            ) : finishPersonality ? (
              <PersonalityPortrait
                summaryLabel={finishPersonality.summary_label}
                dimensions={dimensionsFromScores(finishPersonality)}
                note="各维度得分为 1–5 分（由问卷题项换算）。结果用于解释博弈中的决策倾向，不代表能力高低。"
              />
            ) : (
              <p className="finish-personality-loading">
                人格反馈暂未解锁。请稍后再到「BFI-44 问卷」页查看；若仍看不到，请联系实验管理员。
              </p>
            )}
          </section>

          <div className="finish-actions" style={{ marginTop: 18 }}>
            <button
              className="primary"
              type="button"
              onClick={() => {
                setPvp(null);
                setFinishPersonality(null);
                setStage("scenes");
              }}
            >
              {demoMode ? "返回场景列表" : "查看实验完成情况"}
            </button>
          </div>
        </div>
      );
    }

    const history = [...pvp.history].reverse();
    const waitingResult = pvp.i_have_chosen && !pvp.opponent_has_chosen;
    const timeoutSec = pvp.round_timeout_sec || 15;
    const urgent = secondsLeft <= 5 && !pvp.i_have_chosen;
    const ringDeg = Math.max(0, Math.min(360, (secondsLeft / timeoutSec) * 360));

    return (
      <div className="page game-round-page">
        <section className={`round-card card ${urgent ? "round-urgent" : ""}`}>
          <div className="roundtop">
            <div>
              <div className="eyebrow">
                {demoMode ? "演示对战" : "真人对战"} · {pvp.opponent_nickname || "对手"}
              </div>
              <h2>第 {pvp.current_round} 轮</h2>
              <p>
                {demoMode
                  ? "选择后立即结算。机器人每轮约 60% 偏向一侧，长期近似均匀。"
                  : `双方同步选择。超时未选本轮得 0 分${
                      pvp.opponent_has_chosen && !pvp.i_have_chosen
                        ? "；对方已提交，正等你选择。"
                        : "。"
                    }`}
              </p>
            </div>
            {!demoMode ? (
            <div
              className={`ring timer-ring ${urgent ? "urgent" : ""}`}
              style={{ ["--p" as string]: `${ringDeg}deg` }}
              aria-live="polite"
              aria-label={`剩余 ${secondsLeft} 秒`}
            >
              <b>{secondsLeft}</b>
              <small>秒</small>
            </div>
            ) : (
              <div className="ring timer-ring" style={{ ["--p" as string]: "360deg" }}>
                <b>∞</b>
                <small>演示</small>
              </div>
            )}
          </div>

          {demoMode ? (
            <div className="demo-round-skip">
              <span>预览工具：自动生成本局剩余选择并进入结算页。</span>
              <button className="secondary" type="button" disabled={busy} onClick={skipDemoRounds}>
                {busy ? "处理中…" : "跳过剩余轮次"}
              </button>
            </div>
          ) : null}

          <div
            className="roundbar"
            style={{ gridTemplateColumns: `repeat(${pvp.rounds_total}, 1fr)` }}
          >
            {Array.from({ length: pvp.rounds_total }, (_, i) => {
              const n = i + 1;
              const cls =
                n < pvp.current_round ? "done" : n === pvp.current_round ? "now" : "";
              return <i key={n} className={cls} />;
            })}
          </div>

          <div className="timer-track" aria-hidden>
            <i
              style={{
                width: `${Math.max(0, Math.min(100, (secondsLeft / timeoutSec) * 100))}%`,
              }}
              className={urgent ? "urgent" : ""}
            />
          </div>

          <div className="scoreboard">
            <div className="scorebox">
              <span>你的累计得分</span>
              <b key={`me-${pvp.my_score}`} className="score-bump">
                {pvp.my_score}
              </b>
            </div>
            <div className="versus">VS</div>
            <div className="scorebox">
              <span>{pvp.opponent_nickname || "对方"}</span>
              <b key={`op-${pvp.opponent_score}`} className="score-bump">
                {pvp.opponent_score}
              </b>
            </div>
          </div>

          {history[0] && (
            <div className="last-result result-flash" key={history[0].round_no}>
              上一轮：你 <b>{history[0].my_timed_out ? "超时" : history[0].my_choice}</b>，对方{" "}
              <b>{history[0].opponent_timed_out ? "超时" : history[0].opponent_choice}</b>
              。你得 <b>{history[0].my_points}</b>，对方得 <b>{history[0].opponent_points}</b>。
            </div>
          )}

          {pvp.i_have_chosen ? (
            <div className={`choice-title wait-status ${waitingResult ? "pulse" : ""}`}>
              {waitingResult ? "已提交，等待对方选择或倒计时结束…" : "正在结算本轮…"}
            </div>
          ) : (
            <>
              <div className="choice-title">
                {urgent ? "时间将尽，请尽快选择" : "请选择本轮行动"}
              </div>
              <div className="choice-buttons">
                <button
                  className="choice-btn"
                  type="button"
                  disabled={busy || (!demoMode && secondsLeft <= 0)}
                  onClick={() => playPvp("A")}
                >
                  <b>A · {scene.option_a}</b>
                  <span>{scene.option_a_text}</span>
                </button>
                <button
                  className="choice-btn"
                  type="button"
                  disabled={busy || (!demoMode && secondsLeft <= 0)}
                  onClick={() => playPvp("B")}
                >
                  <b>B · {scene.option_b}</b>
                  <span>{scene.option_b_text}</span>
                </button>
              </div>
            </>
          )}
        </section>
        {history.length > 0 && (
          <section className="history-card card game-history-card">
            <div className="history-title">之前轮次</div>
            <div className="history-row head">
              <span>轮次</span>
              <span>你</span>
              <span>对方</span>
              <span>你得分</span>
              <span>对方得分</span>
            </div>
            {history.map((h) => (
              <div className="history-row" key={h.round_no}>
                <span>{h.round_no}</span>
                <span>{h.my_timed_out ? "超时" : h.my_choice}</span>
                <span>{h.opponent_timed_out ? "超时" : h.opponent_choice}</span>
                <b>+{h.my_points}</b>
                <b>+{h.opponent_points}</b>
              </div>
            ))}
          </section>
        )}
      </div>
    );
  }

  return null;
}
