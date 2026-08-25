import { useLayoutEffect, useState } from "react";
import { ApiError } from "./api/client";
import * as authApi from "./api/auth";
import { AppShell, type View } from "./components/AppShell";
import { LabLoader } from "./components/LabLoader";
import { useAuth } from "./context/AuthContext";
import { useDemo } from "./context/DemoContext";
import { useSudoView } from "./context/SudoViewContext";
import { useToast } from "./context/ToastContext";
import { usePresenceHeartbeat } from "./hooks/usePresenceHeartbeat";
import { isStaff, isSuperAdmin } from "./lib/roles";
import { AuthPage } from "./pages/AuthPage";
import { AdminAccountsPage } from "./pages/AdminAccountsPage";
import { AdminAuditPage } from "./pages/AdminAuditPage";
import { AdminContentPage } from "./pages/AdminContentPage";
import { AdminExperimentsPage } from "./pages/AdminExperimentsPage";
import { AdminExportPage } from "./pages/AdminExportPage";
import { AdminOpsPage } from "./pages/AdminOpsPage";
import { AdminTeamPage } from "./pages/AdminTeamPage";
import { AdminUsersPage } from "./pages/AdminUsersPage";
import { BfiPage } from "./pages/BfiPage";
import { DevelopersPage } from "./pages/DevelopersPage";
import { GamesPage } from "./pages/GamesPage";
import { ProfilePage } from "./pages/ProfilePage";
import { RankPage } from "./pages/RankPage";

const staffViews = new Set<View>([
  "ops",
  "users",
  "experiments",
  "export",
  "accounts",
  "invites",
  "sub_admins",
  "audit",
  "pages",
  "content",
]);

const superOnlyViews = new Set<View>([
  "experiments",
  "export",
  "pages",
  "content",
  "sub_admins",
  "audit",
]);

function homeViewFor(role: string | undefined): View {
  return isStaff(role) ? "ops" : "bfi";
}

function normalizeView(view: View): View {
  if (view === "accounts") return "invites";
  // 参与端页面已并入场景管理
  if (view === "pages") return "experiments";
  return view;
}

export default function App() {
  const { user, loading } = useAuth();
  const { demoMode, enterDemo, exitDemo, resetDemo } = useDemo();
  const { isSudoUser, viewAs, setViewAs, effectiveRole } = useSudoView();
  const { toast } = useToast();
  const [view, setView] = useState<View>("bfi");
  const [demoEpoch, setDemoEpoch] = useState(0);
  const [sudoResetBusy, setSudoResetBusy] = useState(false);

  usePresenceHeartbeat();

  useLayoutEffect(() => {
    if (!user) {
      exitDemo();
      setView("bfi");
      return;
    }
    exitDemo();
    setView(homeViewFor(isSudoUser ? viewAs : user.role));
  }, [user, exitDemo, isSudoUser, viewAs]);

  async function toggleDemo() {
    if (!isStaff(effectiveRole) && !isSudoUser) return;
    if (demoMode) {
      exitDemo();
      setView(homeViewFor(effectiveRole));
      return;
    }
    try {
      await enterDemo();
      setView("bfi");
      toast("已进入预览参与端：可完整走流程，不产生正式实验数据");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "进入预览失败");
    }
  }

  async function onResetDemo() {
    const ok = window.confirm(
      "确定重置演示数据？\n\n将清空当前预览会话中的问卷与对局进度，不会影响正式实验数据。",
    );
    if (!ok) return;
    try {
      await resetDemo();
      setDemoEpoch((n) => n + 1);
      toast("演示数据已重置");
      setView("bfi");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "重置失败");
    }
  }

  function onSudoViewChange(next: typeof viewAs) {
    setViewAs(next);
    exitDemo();
    setView(homeViewFor(next));
    toast(
      next === "super_admin"
        ? "已切换到总管界面"
        : next === "sub_admin"
          ? "已切换到子管界面"
          : "已切换到参与者界面",
    );
  }

  async function onSudoResetProgress() {
    if (!isSudoUser) return;
    const ok = window.confirm(
      "将重置所有状态\n\n会清空当前调试账号的问卷、理解检查与博弈对局进度，回到一开始未作答、未匹配的状态。\n\n此操作不可撤销，确定继续？",
    );
    if (!ok) return;
    setSudoResetBusy(true);
    try {
      await authApi.sudoResetProgress();
      setDemoEpoch((n) => n + 1);
      setView(homeViewFor(viewAs));
      toast("已重置：问卷与对局进度已清空");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "重置失败");
    } finally {
      setSudoResetBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="lab-boot">
        <LabLoader message="正在恢复登录状态…" size="lg" />
      </div>
    );
  }

  if (!user) return <AuthPage />;

  const staff = isStaff(effectiveRole);
  const superAdmin = isSuperAdmin(effectiveRole);
  const showParticipantUi = !staff || demoMode;

  let safeView = normalizeView(view);
  if (showParticipantUi) {
    if (staffViews.has(safeView)) safeView = "bfi";
  } else if (!staff) {
    safeView = "bfi";
  } else if (superOnlyViews.has(safeView) && !superAdmin) {
    safeView = "ops";
  }

  let content = null;
  switch (safeView) {
    case "bfi":
      content = <BfiPage onGoGames={() => setView("games")} onGoProfile={() => setView("profile")} />;
      break;
    case "games":
      content = <GamesPage />;
      break;
    case "rank":
      content = <RankPage />;
      break;
    case "notices":
      // 公告仅通过顶栏铃铛展示，无独立侧栏页
      content = <BfiPage />;
      break;
    case "profile":
      content = <ProfilePage />;
      break;
    case "developers":
      content = <DevelopersPage />;
      break;
    case "ops":
      content =
        staff && !demoMode ? (
          superAdmin ? (
            <AdminOpsPage onNavigate={setView} />
          ) : (
            <AdminTeamPage onNavigate={setView} />
          )
        ) : (
          <BfiPage />
        );
      break;
    case "users":
      content = staff && !demoMode ? <AdminUsersPage /> : <BfiPage />;
      break;
    case "experiments":
    case "pages":
      content =
        superAdmin && !demoMode ? (
          <AdminExperimentsPage
            onViewParticipant={async () => {
              try {
                await enterDemo();
                setView("games");
                toast("已保存并进入预览参与端");
              } catch (e) {
                toast(e instanceof ApiError ? e.message : "进入预览失败");
              }
            }}
          />
        ) : (
          <BfiPage />
        );
      break;
    case "export":
      content = superAdmin && !demoMode ? <AdminExportPage /> : <BfiPage />;
      break;
    case "accounts":
    case "invites":
      content =
        staff && !demoMode ? <AdminAccountsPage section="invites" /> : <BfiPage />;
      break;
    case "sub_admins":
      content =
        superAdmin && !demoMode ? (
          <AdminAccountsPage section="sub_admins" />
        ) : (
          <BfiPage />
        );
      break;
    case "audit":
      content = superAdmin && !demoMode ? <AdminAuditPage /> : <BfiPage />;
      break;
    case "content":
      content = superAdmin && !demoMode ? <AdminContentPage /> : <BfiPage />;
      break;
  }

  return (
    <AppShell
      view={safeView}
      onNavigate={setView}
      demoMode={demoMode}
      onToggleDemo={staff || isSudoUser ? toggleDemo : undefined}
      onResetDemo={demoMode ? onResetDemo : undefined}
      sudoViewAs={import.meta.env.DEV && isSudoUser ? viewAs : undefined}
      onSudoViewChange={import.meta.env.DEV && isSudoUser ? onSudoViewChange : undefined}
      onSudoResetProgress={import.meta.env.DEV && isSudoUser ? onSudoResetProgress : undefined}
      sudoResetBusy={sudoResetBusy}
      effectiveRole={effectiveRole}
    >
      <div
        key={`${safeView}-${demoMode ? "demo" : "live"}-${viewAs}-${demoEpoch}`}
        className="page-soft-in"
      >
        {content}
      </div>
    </AppShell>
  );
}
