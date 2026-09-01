import { useCallback, useEffect, useLayoutEffect, useState } from "react";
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
import { SettingsPage } from "./pages/SettingsPage";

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

const pathByView: Record<View, string> = {
  bfi: "/bfi",
  games: "/games",
  rank: "/rank",
  notices: "/notices",
  profile: "/profile",
  settings: "/settings",
  ops: "/ops",
  users: "/users",
  experiments: "/experiments",
  export: "/export",
  accounts: "/invites",
  invites: "/invites",
  sub_admins: "/sub-admins",
  audit: "/audit",
  pages: "/experiments",
  content: "/content",
  developers: "/developers",
};

const viewByPath: Record<string, View> = {
  "/bfi": "bfi",
  "/games": "games",
  "/rank": "rank",
  "/notices": "notices",
  "/profile": "profile",
  "/settings": "settings",
  "/ops": "ops",
  "/users": "users",
  "/experiments": "experiments",
  "/pages": "pages",
  "/export": "export",
  "/accounts": "accounts",
  "/invites": "invites",
  "/sub-admins": "sub_admins",
  "/audit": "audit",
  "/content": "content",
  "/developers": "developers",
};

function homeViewFor(role: string | undefined): View {
  // 参与者登录后的第一站是个人资料：研究所需资料必须先完成，
  // 完成提交后 ProfilePage 会将用户带入问卷流程。
  return isStaff(role) ? "ops" : "profile";
}

function normalizeView(view: View): View {
  if (view === "accounts") return "invites";
  // 参与端页面已并入场景管理
  if (view === "pages") return "experiments";
  return view;
}

function viewFromPath(): View | undefined {
  if (typeof window === "undefined") return undefined;
  const pathname = window.location.pathname.replace(/\/+$/, "") || "/";
  return viewByPath[pathname];
}

function routePathForView(view: View): string {
  return pathByView[normalizeView(view)];
}

function replacePath(path: string) {
  if (typeof window === "undefined" || window.location.pathname === path) return;
  window.history.replaceState({ path }, "", path);
}

function safeViewFor(view: View, role: string | undefined, demoMode: boolean): View {
  const staff = isStaff(role);
  const superAdmin = isSuperAdmin(role);
  const showParticipantUi = !staff || demoMode;
  let safeView = normalizeView(view);
  if (showParticipantUi) {
    if (staffViews.has(safeView)) safeView = "bfi";
  } else if (!staff) {
    safeView = "bfi";
  } else if (superOnlyViews.has(safeView) && !superAdmin) {
    safeView = "ops";
  }
  return safeView;
}

export default function App() {
  const { user, loading } = useAuth();
  const { demoMode, enterDemo, exitDemo, resetDemo } = useDemo();
  const { isSudoUser, viewAs, setViewAs, effectiveRole } = useSudoView();
  const { toast } = useToast();
  const [view, setView] = useState<View>(() => viewFromPath() ?? "bfi");
  const [demoEpoch, setDemoEpoch] = useState(0);
  const [sudoResetBusy, setSudoResetBusy] = useState(false);

  const navigate = useCallback((nextView: View) => {
    const canonicalView = normalizeView(nextView);
    setView(canonicalView);
    if (typeof window === "undefined") return;
    const nextPath = routePathForView(canonicalView);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({ view: canonicalView }, "", nextPath);
    }
  }, []);

  usePresenceHeartbeat();

  useLayoutEffect(() => {
    if (loading) return;
    if (!user) {
      exitDemo();
      setView("bfi");
      replacePath("/");
      return;
    }
    const requestedView = viewFromPath();
    const nextView = requestedView
      ? safeViewFor(requestedView, effectiveRole, demoMode)
      : homeViewFor(isSudoUser ? viewAs : user.role);
    setView(nextView);
    replacePath(routePathForView(nextView));
  }, [loading, user, isSudoUser, viewAs, effectiveRole, demoMode]);

  useEffect(() => {
    function onPopState() {
      if (loading) return;
      if (!user) {
        setView("bfi");
        replacePath("/");
        return;
      }
      const requestedView = viewFromPath();
      const nextView = requestedView
        ? safeViewFor(requestedView, effectiveRole, demoMode)
        : homeViewFor(isSudoUser ? viewAs : user.role);
      setView(nextView);
      replacePath(routePathForView(nextView));
    }

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [loading, user, effectiveRole, demoMode, isSudoUser, viewAs]);

  async function toggleDemo() {
    if (!isStaff(effectiveRole) && !isSudoUser) return;
    if (demoMode) {
      exitDemo();
      navigate(homeViewFor(effectiveRole));
      return;
    }
    try {
      await enterDemo();
      navigate("bfi");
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
      navigate("bfi");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "重置失败");
    }
  }

  function onSudoViewChange(next: typeof viewAs) {
    setViewAs(next);
    exitDemo();
    navigate(homeViewFor(next));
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
      navigate(homeViewFor(viewAs));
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

  const safeView = safeViewFor(view, effectiveRole, demoMode);

  let content = null;
  switch (safeView) {
    case "bfi":
      content = <BfiPage onGoGames={() => navigate("games")} onGoProfile={() => navigate("profile")} />;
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
      content = staff && !demoMode
        ? <SettingsPage />
        : <ProfilePage onSubmitted={() => navigate("bfi")} />;
      break;
    case "settings":
      content = <SettingsPage />;
      break;
    case "developers":
      content = <DevelopersPage />;
      break;
    case "ops":
      content =
        staff && !demoMode ? (
          superAdmin ? (
            <AdminOpsPage onNavigate={navigate} />
          ) : (
            <AdminTeamPage onNavigate={navigate} />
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
                navigate("games");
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
      onNavigate={navigate}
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
