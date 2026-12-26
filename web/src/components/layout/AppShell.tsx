import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Bell,
  CalendarClock,
  Command,
  FileText,
  LayoutDashboard,
  LogOut,
  Moon,
  Plus,
  Search,
  Sun,
  Upload,
  Webhook,
} from "lucide-react";

import { useAuth } from "../../contexts/AuthContext";
import { useTheme } from "../../contexts/ThemeContext";
import { useToast } from "../../contexts/ToastContext";
import { api } from "../../lib/api";
import { ROLE_LABEL } from "../../lib/format";
import { CreateDeadlineModal } from "../modals/CreateDeadlineModal";
import { UploadDocumentModal } from "../modals/UploadDocumentModal";
import { Tooltip } from "../ui/Tooltip";
import { CommandPalette, type PaletteCommand } from "./CommandPalette";

const NAV_ITEMS = [
  { to: "/", label: "Visão Geral", icon: LayoutDashboard, end: true },
  { to: "/documents", label: "Documentos", icon: FileText, end: false },
  { to: "/search", label: "Busca", icon: Search, end: false },
  { to: "/deadlines", label: "Prazos", icon: CalendarClock, end: false },
  { to: "/webhooks", label: "Webhooks", icon: Webhook, end: false },
];

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function AppShell() {
  const { user, departmentMap, canWrite, isAdmin, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [deadlineOpen, setDeadlineOpen] = useState(false);

  // Atalhos globais: Ctrl+K / Cmd+K e Shift+K (fora de inputs)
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
        label: "Busca Híbrida",
        group: "Navegação",
        hint: "/search",
        keywords: "pesquisa rrf semantica fulltext",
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
          hint: "PDF / DOCX / MD",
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
      label: "Nova busca híbrida",
      group: "Ações rápidas",
      hint: "RRF",
      keywords: "procurar clausula",
      icon: <Search className="w-4 h-4" />,
      onSelect: () => navigate("/search?focus=1"),
    });

    if (isAdmin) {
      items.push({
        id: "act-check-alerts",
        label: "Verificar alertas agora",
        group: "Ações rápidas",
        hint: "Admin",
        keywords: "disparar webhooks check-alerts",
        icon: <Bell className="w-4 h-4" />,
        onSelect: () => {
          void api
            .checkAlertsNow()
            .then((res) =>
              notify(
                `Checagem concluída: ${res.checked_deadlines} prazos, ${res.alerts_sent} alertas enviados.`,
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

  const userDepartmentName = user?.department_id
    ? departmentMap[user.department_id]?.name
    : isAdmin
      ? "Todos os deptos."
      : "Sem departamento";

  return (
    <div className="min-h-screen bg-canvas-light dark:bg-canvas-dark folio-hatch">
      <div className="max-w-5xl mx-auto min-h-screen bg-canvas-light dark:bg-canvas-dark border-x border-zinc-200 dark:border-white/[0.06] flex flex-col">
        {/* Header flutuante rounded-full */}
        <header className="sticky top-0 z-30 pt-4 pb-3 px-4 sm:px-6 bg-canvas-light/80 dark:bg-canvas-dark/80 backdrop-blur-md">
          <div className="rounded-full border border-zinc-200/90 dark:border-white/[0.08] bg-white/90 dark:bg-surface-dark/90 backdrop-blur-md px-3 sm:px-4 h-12 flex items-center justify-between gap-2 shadow-sm">
            {/* Marca / Monograma */}
            <Link to="/" className="flex items-center gap-2 shrink-0 group">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200 dark:border-white/[0.12] bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 font-mono text-xs font-bold tracking-tighter">
                F
              </span>
              <span className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                Folio
              </span>
            </Link>

            {/* Gatilho central da Command Palette */}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex-1 max-w-xs mx-2 flex items-center justify-between gap-2 rounded-full border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#101013] hover:bg-zinc-100 dark:hover:bg-surface-elevated px-3 py-1.5 text-xs text-zinc-500 dark:text-zinc-400 transition-colors"
            >
              <span className="flex items-center gap-2 truncate">
                <Command className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Comandos ou navegação...</span>
              </span>
              <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded-full border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-surface-dark px-1.5 py-0.5 text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
                Ctrl+K
              </kbd>
            </button>

            {/* Utilitários à direita */}
            <div className="flex items-center gap-1.5 shrink-0">
              <Tooltip
                content={theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"}
                position="bottom"
              >
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-transparent hover:border-zinc-200 dark:hover:border-white/[0.08] hover:bg-zinc-100 dark:hover:bg-surface-elevated text-zinc-600 dark:text-zinc-400 transition-colors"
                  aria-label="Alternar tema"
                >
                  {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>
              </Tooltip>

              {user && (
                <Tooltip content={`${user.name} (${user.email})`} position="bottom">
                  <div className="hidden md:flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#101013] px-2.5 py-1 text-[11px]">
                    <span className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                      {ROLE_LABEL[user.role]}
                    </span>
                    <span className="text-zinc-300 dark:text-zinc-700">/</span>
                    <span className="text-zinc-500 dark:text-zinc-400 max-w-[110px] truncate">
                      {userDepartmentName}
                    </span>
                  </div>
                </Tooltip>
              )}

              <Tooltip content="Sair" position="bottom">
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    navigate("/login");
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-transparent hover:border-zinc-200 dark:hover:border-white/[0.08] hover:bg-zinc-100 dark:hover:bg-surface-elevated text-zinc-600 dark:text-zinc-400 transition-colors"
                  aria-label="Sair"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            </div>
          </div>

          {/* Barra de navegação enxuta */}
          <nav
            aria-label="Navegação principal"
            className="mt-3 flex items-center gap-1 overflow-x-auto pb-1 border-b border-zinc-200 dark:border-white/[0.06]"
          >
            {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? "bg-zinc-900 text-white dark:bg-surface-elevated dark:text-zinc-50 dark:ring-1 dark:ring-white/[0.08]"
                      : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 hover:bg-zinc-100/80 dark:hover:bg-white/[0.04]"
                  }`
                }
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </header>

        {/* Conteúdo da página */}
        <main className="flex-1 px-4 sm:px-6 pb-12 pt-4">
          <Outlet />
        </main>

        {/* Rodapé técnico discreto */}
        <footer className="px-4 sm:px-6 py-4 border-t border-zinc-200 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-400 dark:text-zinc-500">
          <span>Folio · Inteligência Documental & Contratos</span>
          <span>Pressione Ctrl+K ou Shift+K para comandos</span>
        </footer>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={commands}
      />
      <UploadDocumentModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={(doc) => navigate(`/documents/${doc.id}`)}
      />
      <CreateDeadlineModal
        open={deadlineOpen}
        onClose={() => setDeadlineOpen(false)}
        onCreated={() => navigate("/deadlines")}
      />
    </div>
  );
}
