import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  Search,
} from "lucide-react";

import {
  Badge,
  toneForDocumentStatus,
  toneForReviewStatus,
  toneForUrgency,
} from "../components/ui/Badge";
import { useAuth } from "../contexts/AuthContext";
import { api } from "../lib/api";
import {
  DEADLINE_URGENCY_LABEL,
  DOCUMENT_STATUS_LABEL,
  REVIEW_STATUS_LABEL,
  formatDate,
  formatDaysRemaining,
} from "../lib/format";
import type { DeadlineItem, DeadlineSummary, DocumentItem } from "../types/api";

export function OverviewPage() {
  const { departmentMap } = useAuth();
  const navigate = useNavigate();

  const [quickQuery, setQuickQuery] = useState("");
  const [summary, setSummary] = useState<DeadlineSummary | null>(null);
  const [recentDocs, setRecentDocs] = useState<DocumentItem[]>([]);
  const [upcomingDeadlines, setUpcomingDeadlines] = useState<DeadlineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      api.getDeadlinesSummary(),
      api.listDocuments({ page: 1, page_size: 5 }),
      api.listDeadlines({ page: 1, page_size: 5 }),
    ])
      .then(([sum, docs, dls]) => {
        if (!active) return;
        setSummary(sum);
        setRecentDocs(docs.items);
        setUpcomingDeadlines(dls.items.filter((d) => d.review_status !== "dismissed"));
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Erro ao carregar visão geral.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleQuickSearch = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = quickQuery.trim();
    if (!trimmed) {
      navigate("/search");
      return;
    }
    navigate(`/search?q=${encodeURIComponent(trimmed)}`);
  };

  const summaryCards = [
    {
      label: "Vencidos",
      value: summary?.overdue ?? 0,
      to: "/deadlines?tab=overdue",
      tone: "red" as const,
      icon: AlertCircle,
    },
    {
      label: "Vence em breve",
      value: summary?.due_soon ?? 0,
      to: "/deadlines?tab=due_soon",
      tone: "amber" as const,
      icon: Clock,
    },
    {
      label: "Pendentes de revisão",
      value: summary?.pending_review ?? 0,
      to: "/deadlines?tab=pending_review",
      tone: "amber" as const,
      icon: CalendarClock,
    },
    {
      label: "Em dia",
      value: summary?.on_track ?? 0,
      to: "/deadlines?tab=all",
      tone: "green" as const,
      icon: CheckCircle2,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Visão Geral
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Resumo de vencimentos contratuais, documentos recentes e busca híbrida.
          </p>
        </div>
        {summary && (
          <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
            {summary.total} prazos ativos no escopo
          </span>
        )}
      </div>

      {/* Barra de busca rápida */}
      <form onSubmit={handleQuickSearch} className="relative">
        <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={quickQuery}
          onChange={(e) => setQuickQuery(e.target.value)}
          placeholder="Buscar cláusulas, multas, renovações ou valores em todos os contratos..."
          className="w-full rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark pl-10 pr-28 py-2.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
        />
        <button
          type="submit"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-lg bg-zinc-900 dark:bg-zinc-100 px-3 py-1.5 text-xs font-medium text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-white transition-colors"
        >
          <span>Buscar</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Cards de resumo de prazos */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {summaryCards.map(({ label, value, to, tone, icon: Icon }) => (
          <Link
            key={label}
            to={to}
            className="group rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark hover:bg-zinc-50 dark:hover:bg-surface-elevated p-4 transition-colors flex flex-col justify-between gap-3"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                {label}
              </span>
              <Badge tone={value > 0 ? tone : "neutral"}>
                <Icon className="w-3 h-3" />
              </Badge>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                {loading ? "—" : value}
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-zinc-400 opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
          </Link>
        ))}
      </section>

      {/* Documentos recentes + Próximos prazos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-200 dark:border-white/[0.06]">
            <h2 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-zinc-400" />
              Documentos recentes
            </h2>
            <Link
              to="/documents"
              className="text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 transition-colors"
            >
              Ver todos →
            </Link>
          </div>

          <div className="divide-y divide-zinc-200/80 dark:divide-white/[0.06]">
            {loading ? (
              <p className="p-4 text-xs text-zinc-500">Carregando...</p>
            ) : recentDocs.length === 0 ? (
              <p className="p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Nenhum documento enviado ainda.
              </p>
            ) : (
              recentDocs.map((doc) => (
                <Link
                  key={doc.id}
                  to={`/documents/${doc.id}`}
                  className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-surface-elevated transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {doc.title}
                    </p>
                    <p className="mt-0.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                      {departmentMap[doc.department_id]?.name || "Departamento"}
                      {doc.page_count ? ` · ${doc.page_count} pág.` : ""}
                    </p>
                  </div>
                  <Badge tone={toneForDocumentStatus(doc.status)}>
                    {DOCUMENT_STATUS_LABEL[doc.status]}
                  </Badge>
                </Link>
              ))
            )}
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-200 dark:border-white/[0.06]">
            <h2 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
              <CalendarClock className="w-3.5 h-3.5 text-zinc-400" />
              Próximos prazos críticos
            </h2>
            <Link
              to="/deadlines"
              className="text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 transition-colors"
            >
              Ver todos →
            </Link>
          </div>

          <div className="divide-y divide-zinc-200/80 dark:divide-white/[0.06]">
            {loading ? (
              <p className="p-4 text-xs text-zinc-500">Carregando...</p>
            ) : upcomingDeadlines.length === 0 ? (
              <p className="p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Nenhum prazo cadastrado no momento.
              </p>
            ) : (
              upcomingDeadlines.map((dl) => (
                <Link
                  key={dl.id}
                  to={`/documents/${dl.document_id}`}
                  className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-surface-elevated transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {dl.title}
                    </p>
                    <p className="mt-0.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                      {formatDate(dl.due_date)} ·{" "}
                      {formatDaysRemaining(dl.days_remaining, Boolean(dl.completed_at))}
                      {dl.document_title ? ` · ${dl.document_title}` : ""}
                    </p>
                  </div>
                  {dl.review_status === "pending_review" ? (
                    <Badge tone={toneForReviewStatus(dl.review_status)}>
                      {REVIEW_STATUS_LABEL[dl.review_status]}
                    </Badge>
                  ) : (
                    <Badge tone={toneForUrgency(dl.urgency)}>
                      {DEADLINE_URGENCY_LABEL[dl.urgency]}
                    </Badge>
                  )}
                </Link>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
