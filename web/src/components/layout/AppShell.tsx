import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  CalendarClock,
  ChevronRight,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Sun,
  Upload,
  Webhook,
  X,
} from "lucide-react";

import { useAuth } from "../../contexts/AuthContext";
import { useTheme } from "../../contexts/ThemeContext";
import { useToast } from "../../contexts/ToastContext";
import { WorkspaceProvider, useWorkspace } from "../../contexts/WorkspaceContext";
import { api } from "../../lib/api";
import { ROLE_LABEL } from "../../lib/format";
import { CreateDeadlineModal } from "../modals/CreateDeadlineModal";
import { UploadDocumentModal } from "../modals/UploadDocumentModal";
import { FolioLogo } from "../ui/FolioLogo";
import { Tooltip } from "../ui/Tooltip";
import { CommandPalette, type PaletteCommand } from "./CommandPalette";

const WORKSPACE_NAV = [
  { to: "/", label: "Visão Geral", icon: LayoutDashboard, end: true },
  { to: "/documents", label: "Documentos", icon: FileText, end: false },
  { to: "/search", label: "Busca Inteligente", icon: Search, end: false },
  { to: "/deadlines", label: "Prazos & Revisão", icon: CalendarClock, end: false },
];

const SETTINGS_NAV = [
  { to: "/webhooks", label: "Webhooks & Alertas", icon: Webhook, end: false },
];

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function ShellLayout({
  onOpenPalette,
}: {
  onOpenPalette: () => void;
}) {
  const { user, departmentMap, isAdmin, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { topbar, summary } = useWorkspace();
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  const userDeptLabel = user?.department_id
    ? departmentMap[user.department_id]?.name
    : isAdmin
      ? "Todos os deptos."
      : "Sem departamento";

  const overdueCount = summary?.overdue ?? 0;
  const pendingReviewCount = summary?.pending_review ?? 0;
  const alertBadgeCount = overdueCount + pendingReviewCount;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#f4f4f5] dark:bg-[#0c0c0f] border-r border-zinc-200 dark:border-zinc-800/80 select-none">
      {/* Brand header */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800/60 shrink-0">
        <Link to="/" className="flex items-center gap-2.5 min-w-0 group">
          <FolioLogo className="w-7 h-7 shrink-0" />
          <div className="min-w-0 leading-tight">
            <span className="block text-sm font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
              Folio
            </span>
            <span className="block text-[10px] font-medium text-zinc-500 dark:text-zinc-400 tracking-wide">
              Docs &amp; Contracts
            </span>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden rounded-md p-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
          aria-label="Fechar menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Quick search / Command Palette trigger */}
      <div className="px-3 pt-3 pb-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            onOpenPalette();
          }}
          className="w-full flex items-center justify-between gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] hover:border-zinc-300 dark:hover:border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-500 dark:text-zinc-400 transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span className="truncate">Busca rápida...</span>
          </span>
          <kbd className="rounded border border-zinc-200 dark:border-zinc-700/80 bg-zinc-50 dark:bg-zinc-900 px-1.5 py-0.5 text-[10px] font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
            Ctrl K
          </kbd>
        </button>
      </div>

      {/* Navigation sections */}
      <nav aria-label="Navegação principal" className="flex-1 overflow-y-auto px-3 py-2 space-y-5">
        <div>
          <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Workspace
          </p>
          <ul className="space-y-0.5">
            {WORKSPACE_NAV.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `relative flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
                      isActive
                        ? "bg-zinc-200/80 dark:bg-zinc-800/80 text-zinc-950 dark:text-zinc-50"
                        : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/50 dark:hover:bg-zinc-800/40 hover:text-zinc-950 dark:hover:text-zinc-100"
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-indigo-500" />
                      )}
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isActive
                              ? "text-zinc-950 dark:text-zinc-50"
                              : "text-zinc-400 dark:text-zinc-500"
                          }`}
                        />
                        <span className="truncate">{label}</span>
                      </span>

                      {to === "/deadlines" && alertBadgeCount > 0 && (
                        <Tooltip
                          content={`${overdueCount} vencidos · ${pendingReviewCount} pendentes de revisão`}
                        >
                          <span
                            className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full font-mono text-[10px] font-medium tabular-nums border ${
                              overdueCount > 0
                                ? "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20"
                                : "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20"
                            }`}
                          >
                            {alertBadgeCount}
                          </span>
                        </Tooltip>
                      )}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Configurações
          </p>
          <ul className="space-y-0.5">
            {SETTINGS_NAV.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
                      isActive
                        ? "bg-zinc-200/80 dark:bg-zinc-800/80 text-zinc-950 dark:text-zinc-50"
                        : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/50 dark:hover:bg-zinc-800/40 hover:text-zinc-950 dark:hover:text-zinc-100"
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-indigo-500" />
                      )}
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive
                            ? "text-zinc-950 dark:text-zinc-50"
                            : "text-zinc-400 dark:text-zinc-500"
                        }`}
                      />
                      <span className="truncate">{label}</span>
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      </nav>

      {/* Sidebar footer: theme + user profile + logout */}
      <div className="p-3 border-t border-zinc-200/80 dark:border-zinc-800/60 space-y-2.5 shrink-0">
        <div className="flex items-center justify-between rounded-lg border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] p-0.5">
          <button
            type="button"
            onClick={() => {
              if (theme !== "light") toggleTheme();
            }}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-md py-1 text-[11px] font-medium transition-colors ${
              theme === "light"
                ? "bg-zinc-100 text-zinc-950 shadow-sm"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <Sun className="w-3 h-3" /> Claro
          </button>
          <button
            type="button"
            onClick={() => {
              if (theme !== "dark") toggleTheme();
            }}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-md py-1 text-[11px] font-medium transition-colors ${
              theme === "dark"
                ? "bg-zinc-800 text-zinc-50 shadow-sm"
                : "text-zinc-500 hover:text-zinc-900"
            }`}
          >
            <Moon className="w-3 h-3" /> Escuro
          </button>
        </div>

        {user && (
          <div className="flex items-center justify-between gap-2 px-1 py-0.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full border border-zinc-300 dark:border-zinc-700 bg-zinc-200/80 dark:bg-zinc-800 flex items-center justify-center text-[11px] font-mono font-semibold text-zinc-800 dark:text-zinc-200 shrink-0">
                {getInitials(user.name)}
              </div>
              <div className="min-w-0 leading-tight">
                <p className="text-xs font-medium text-zinc-950 dark:text-zinc-100 truncate">
                  {user.name}
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  {ROLE_LABEL[user.role]} · {userDeptLabel}
                </p>
              </div>
            </div>

            <Tooltip content="Sair da conta">
              <button
                type="button"
                onClick={() => {
                  logout();
                  navigate("/login");
                }}
                className="rounded-lg p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors shrink-0"
                aria-label="Sair"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#fafafa] dark:bg-[#09090b] text-zinc-950 dark:text-zinc-50 flex">
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile collapsible drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" aria-hidden="true" />
          <aside className="relative z-10 w-[260px] max-w-[82vw] h-full shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main fluid workspace */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <header className="sticky top-0 z-30 h-14 border-b border-zinc-200 dark:border-zinc-800/80 bg-[#fafafa]/85 dark:bg-[#09090b]/85 backdrop-blur-md">
          <div className="h-full max-w-6xl mx-auto px-5 sm:px-8 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden rounded-lg p-1.5 -ml-1.5 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800"
                aria-label="Abrir menu"
              >
                <Menu className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1.5 text-sm min-w-0">
                {topbar.breadcrumb && (
                  <>
                    <Link
                      to={topbar.breadcrumb.to}
                      className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 transition-colors shrink-0"
                    >
                      {topbar.breadcrumb.label}
                    </Link>
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  </>
                )}
                <h1 className="font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 truncate">
                  {topbar.title}
                </h1>
              </div>
            </div>

            {topbar.actions && (
              <div className="flex items-center gap-2 shrink-0">{topbar.actions}</div>
            )}
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 py-7">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export function AppShell() {
  const { canWrite, isAdmin, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [deadlineOpen, setDeadlineOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "k") {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (
        event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        key === "k" &&
        !isEditableElement(event.target)
      ) {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const commands = useMemo<PaletteCommand[]>(() => {
    const items: PaletteCommand[] = [
      {
        id: "nav-overview",
        label: "Visão Geral",
        group: "Navegação",
        hint: "/",
        keywords: "home dashboard resumo",
        icon: <LayoutDashboard className="w-4 h-4" />,
        onSelect: () => navigate("/"),
      },
      {
        id: "nav-documents",
        label: "Documentos",
        group: "Navegação",
        hint: "/documents",
        keywords: "arquivos pdf docx markdown contratos",
        icon: <FileText className="w-4 h-4" />,
        onSelect: () => navigate("/documents"),
      },
      {
        id: "nav-search",
        label: "Busca Inteligente",
        group: "Navegação",
        hint: "/search",
        keywords: "pesquisa semantica texto exato",
        icon: <Search className="w-4 h-4" />,
        onSelect: () => navigate("/search"),
      },
      {
        id: "nav-deadlines",
        label: "Prazos & Revisão",
        group: "Navegação",
        hint: "/deadlines",
        keywords: "vencimentos vigencia renovacao",
        icon: <CalendarClock className="w-4 h-4" />,
        onSelect: () => navigate("/deadlines"),
      },
      {
        id: "nav-webhooks",
        label: "Webhooks & Alertas",
        group: "Navegação",
        hint: "/webhooks",
        keywords: "notificacoes hmac logs",
        icon: <Webhook className="w-4 h-4" />,
        onSelect: () => navigate("/webhooks"),
      },
    ];

    if (canWrite) {
      items.push(
        {
          id: "act-upload",
          label: "Enviar documento",
          group: "Ações rápidas",
          hint: "PDF · DOCX · MD",
          keywords: "upload novo contrato",
          icon: <Upload className="w-4 h-4" />,
          onSelect: () => setUploadOpen(true),
        },
        {
          id: "act-deadline",
          label: "Criar prazo manual",
          group: "Ações rápidas",
          hint: "Novo vencimento",
          keywords: "deadline manual",
          icon: <Plus className="w-4 h-4" />,
          onSelect: () => setDeadlineOpen(true),
        },
      );
    }

    items.push({
      id: "act-search",
      label: "Nova busca inteligente",
      group: "Ações rápidas",
      keywords: "procurar clausula contrato",
      icon: <Search className="w-4 h-4" />,
      onSelect: () => navigate("/search?focus=1"),
    });

    if (isAdmin) {
      items.push({
        id: "act-check-alerts",
        label: "Verificar alertas agora",
        group: "Ações rápidas",
        hint: "Admin",
        keywords: "disparar webhooks alertas",
        icon: <Bell className="w-4 h-4" />,
        onSelect: () => {
          void api
            .checkAlertsNow()
            .then((res) =>
              notify(
                `Verificação concluída: ${res.checked_deadlines} prazos, ${res.alerts_sent} alertas enviados.`,
                "success",
              ),
            )
            .catch((err) =>
              notify(err instanceof Error ? err.message : "Erro ao verificar alertas.", "error"),
            );
        },
      });
    }

    items.push(
      {
        id: "act-theme",
        label: theme === "dark" ? "Alternar para tema claro" : "Alternar para tema escuro",
        group: "Ações rápidas",
        hint: "Tema",
        keywords: "dark light mode",
        icon: theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />,
        onSelect: toggleTheme,
      },
      {
        id: "act-logout",
        label: "Sair da conta",
        group: "Ações rápidas",
        keywords: "logout encerrar sessao",
        icon: <LogOut className="w-4 h-4" />,
        onSelect: () => {
          logout();
          navigate("/login");
        },
      },
    );

    return items;
  }, [canWrite, isAdmin, logout, navigate, notify, theme, toggleTheme]);

  return (
    <WorkspaceProvider
      onOpenUpload={() => setUploadOpen(true)}
      onOpenDeadline={() => setDeadlineOpen(true)}
    >
      <ShellWithModals
        paletteOpen={paletteOpen}
        setPaletteOpen={setPaletteOpen}
        uploadOpen={uploadOpen}
        setUploadOpen={setUploadOpen}
        deadlineOpen={deadlineOpen}
        setDeadlineOpen={setDeadlineOpen}
        commands={commands}
      />
    </WorkspaceProvider>
  );
}

function ShellWithModals({
  paletteOpen,
  setPaletteOpen,
  uploadOpen,
  setUploadOpen,
  deadlineOpen,
  setDeadlineOpen,
  commands,
}: {
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  uploadOpen: boolean;
  setUploadOpen: (open: boolean) => void;
  deadlineOpen: boolean;
  setDeadlineOpen: (open: boolean) => void;
  commands: PaletteCommand[];
}) {
  const { bumpDataVersion } = useWorkspace();
  const navigate = useNavigate();

  return (
    <>
      <ShellLayout onOpenPalette={() => setPaletteOpen(true)} />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={commands}
      />
      <UploadDocumentModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={(doc) => {
          bumpDataVersion();
          navigate(`/documents/${doc.id}`);
        }}
      />
      <CreateDeadlineModal
        open={deadlineOpen}
        onClose={() => setDeadlineOpen(false)}
        onCreated={() => {
          bumpDataVersion();
          navigate("/deadlines");
        }}
      />
    </>
  );
}
