import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, CalendarClock, FileText, Search, Upload } from "lucide-react";

import {
  Badge,
  toneForDocumentStatus,
  toneForReviewStatus,
  toneForUrgency,
} from "../components/ui/Badge";
import { useAuth } from "../contexts/AuthContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { api } from "../lib/api";
import {
  DEADLINE_URGENCY_LABEL,
  DOCUMENT_STATUS_LABEL,
  REVIEW_STATUS_LABEL,
  formatDate,
  formatDaysRemaining,
  formatMoney,
} from "../lib/format";
import type { DeadlineItem, DeadlineSummary, DocumentItem } from "../types/api";

function fileExtLabel(filename: string): { label: string; classes: string } {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".pdf")) {
    return {
      label: "PDF",
      classes: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
    };
  }
  if (lower.endsWith(".docx")) {
    return {
      label: "DOCX",
      classes: "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20",
    };
  }
  return {
    label: "MD",
    classes: "bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-300 dark:border-zinc-700",
  };
}

export function OverviewPage() {
  const { departmentMap, canWrite } = useAuth();
  const { setTopbar, openUploadModal, dataVersion } = useWorkspace();
  const navigate = useNavigate();

  const [quickQuery, setQuickQuery] = useState("");
  const [summary, setSummary] = useState<DeadlineSummary | null>(null);
  const [recentDocs, setRecentDocs] = useState<DocumentItem[]>([]);
  const [upcomingDeadlines, setUpcomingDeadlines] = useState<DeadlineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTopbar({
      title: "Visão Geral",
      actions: canWrite ? (
        <button
          type="button"
          onClick={openUploadModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 px-3.5 py-1.5 text-xs font-medium transition-colors"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Enviar documento</span>
        </button>
      ) : undefined,
    });
  }, [canWrite, openUploadModal, setTopbar]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      api.getDeadlinesSummary(),
      api.listDocuments({ page: 1, page_size: 6 }),
      api.listDeadlines({ page: 1, page_size: 6 }),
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
  }, [dataVersion]);

  const handleQuickSearch = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = quickQuery.trim();
    if (!trimmed) {
      navigate("/search");
      return;
    }
    navigate(`/search?q=${encodeURIComponent(trimmed)}`);
  };

  const totalActive = summary?.total || 0;
  const pct = (value: number) =>
    totalActive > 0 ? Math.min(100, Math.round((value / totalActive) * 100)) : 0;

  const kpis = [
    {
      label: "Vencidos",
      value: summary?.overdue ?? 0,
      to: "/deadlines?tab=overdue",
      dot: "bg-rose-500",
      bar: "bg-rose-500",
      valueColor:
        (summary?.overdue ?? 0) > 0
          ? "text-rose-600 dark:text-rose-400"
          : "text-zinc-950 dark:text-zinc-50",
    },
    {
      label: "Vence em breve",
      value: summary?.due_soon ?? 0,
      to: "/deadlines?tab=due_soon",
      dot: "bg-amber-500",
      bar: "bg-amber-500",
      valueColor: "text-zinc-950 dark:text-zinc-50",
    },
    {
      label: "Pendentes de revisão",
      value: summary?.pending_review ?? 0,
      to: "/deadlines?tab=pending_review",
      dot: "bg-indigo-500",
      bar: "bg-indigo-500",
      valueColor: "text-zinc-950 dark:text-zinc-50",
    },
    {
      label: "Em dia",
      value: summary?.on_track ?? 0,
      to: "/deadlines?tab=all",
      dot: "bg-emerald-500",
      bar: "bg-emerald-500",
      valueColor: "text-zinc-950 dark:text-zinc-50",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Barra de busca rápida unificada */}
      <form
        onSubmit={handleQuickSearch}
        className="flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] p-1.5 focus-within:border-indigo-500/70 focus-within:ring-2 focus-within:ring-indigo-500/20 transition-all"
      >
        <Search className="w-4 h-4 text-zinc-400 ml-2.5 shrink-0" />
        <input
          type="text"
          value={quickQuery}
          onChange={(e) => setQuickQuery(e.target.value)}
          placeholder="Pesquisar cláusulas, valores, renovações ou obrigações nos contratos..."
          className="flex-1 bg-transparent py-1.5 text-sm text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400/80 focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 px-3.5 py-1.5 text-xs font-medium transition-colors shrink-0"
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

      {/* Grid de 4 KPIs com números grandes em tabular-nums e barras sutis de proporção */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map(({ label, value, to, dot, bar, valueColor }) => {
          const share = pct(value);
          return (
            <Link
              key={label}
              to={to}
              className="group rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] hover:border-zinc-300 dark:hover:border-zinc-700 p-4 transition-colors flex flex-col justify-between gap-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  <span className={`w-2 h-2 rounded-full ${dot}`} />
                  {label}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-zinc-400 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all" />
              </div>

              <div className="space-y-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className={`font-mono text-3xl font-semibold tracking-tight tabular-nums ${valueColor}`}
                  >
                    {loading ? "—" : value}
                  </span>
                  {!loading && totalActive > 0 && (
                    <span className="font-mono text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                      {share}%
                    </span>
                  )}
                </div>

                <div className="h-1 w-full rounded-full bg-zinc-100 dark:bg-zinc-800/90 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${bar} transition-all duration-300`}
                    style={{ width: `${loading ? 0 : share}%` }}
                  />
                </div>
              </div>
            </Link>
          );
        })}
      </section>

      {/* Layout assimétrico em 2 colunas: Prazos críticos (7) + Documentos recentes (5) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800/80">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-zinc-400" />
              <h2 className="text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                Próximos prazos críticos
              </h2>
            </div>
            <Link
              to="/deadlines"
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline underline-offset-2"
            >
              Ver todos
            </Link>
          </div>

          <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800/70">
            {loading ? (
              <div className="p-5 space-y-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-12 rounded-lg bg-zinc-100 dark:bg-zinc-900 animate-pulse"
                  />
                ))}
              </div>
            ) : upcomingDeadlines.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Nenhum prazo crítico registrado.
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Envie um contrato ou crie um prazo manual para começar o acompanhamento.
                </p>
              </div>
            ) : (
              upcomingDeadlines.map((dl) => {
                const isPending = dl.review_status === "pending_review";
                const money = formatMoney(dl.amount_cents, dl.currency);
                return (
                  <div
                    key={dl.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <Link
                          to={`/documents/${dl.document_id}`}
                          className="text-xs font-semibold text-zinc-950 dark:text-zinc-100 hover:text-indigo-600 dark:hover:text-indigo-400 truncate transition-colors"
                        >
                          {dl.title}
                        </Link>
                        {isPending ? (
                          <Badge tone={toneForReviewStatus(dl.review_status)} dot>
                            {REVIEW_STATUS_LABEL[dl.review_status]}
                          </Badge>
                        ) : (
                          <Badge tone={toneForUrgency(dl.urgency)} dot>
                            {DEADLINE_URGENCY_LABEL[dl.urgency]}
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        <span className="font-mono text-zinc-700 dark:text-zinc-300 tabular-nums">
                          {formatDate(dl.due_date)}
                        </span>
                        <span>·</span>
                        <span
                          className={`font-mono tabular-nums ${
                            dl.days_remaining < 0 && !dl.completed_at
                              ? "text-rose-600 dark:text-rose-400 font-medium"
                              : ""
                          }`}
                        >
                          {formatDaysRemaining(dl.days_remaining, Boolean(dl.completed_at))}
                        </span>
                        {money && (
                          <>
                            <span>·</span>
                            <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                              {money}
                            </span>
                          </>
                        )}
                        {dl.document_title && (
                          <>
                            <span>·</span>
                            <span className="truncate max-w-[200px]">{dl.document_title}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <Link
                      to={isPending ? "/deadlines?tab=pending_review" : `/documents/${dl.document_id}`}
                      className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                        isPending
                          ? "bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                          : "border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700"
                      }`}
                    >
                      {isPending ? "Revisar" : "Abrir"}
                    </Link>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800/80">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-zinc-400" />
              <h2 className="text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                Documentos recentes
              </h2>
            </div>
            <Link
              to="/documents"
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline underline-offset-2"
            >
              Ver todos
            </Link>
          </div>

          <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800/70">
            {loading ? (
              <div className="p-5 space-y-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-12 rounded-lg bg-zinc-100 dark:bg-zinc-900 animate-pulse"
                  />
                ))}
              </div>
            ) : recentDocs.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Nenhum documento enviado.
                </p>
                {canWrite && (
                  <button
                    type="button"
                    onClick={openUploadModal}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 px-3 py-1.5 text-xs font-medium"
                  >
                    <Upload className="w-3.5 h-3.5" /> Enviar primeiro documento
                  </button>
                )}
              </div>
            ) : (
              recentDocs.map((doc) => {
                const ext = fileExtLabel(doc.original_filename);
                return (
                  <Link
                    key={doc.id}
                    to={`/documents/${doc.id}`}
                    className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`inline-flex items-center justify-center w-9 h-7 rounded-md border font-mono text-[10px] font-semibold shrink-0 ${ext.classes}`}
                      >
                        {ext.label}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-zinc-950 dark:text-zinc-100 truncate">
                          {doc.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {departmentMap[doc.department_id]?.name || "Departamento"}
                          {doc.page_count ? (
                            <span className="font-mono"> · {doc.page_count} pág.</span>
                          ) : null}
                        </p>
                      </div>
                    </div>

                    <Badge tone={toneForDocumentStatus(doc.status)} dot>
                      {DOCUMENT_STATUS_LABEL[doc.status]}
                    </Badge>
                  </Link>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
