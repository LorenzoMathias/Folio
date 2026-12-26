import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";

import { CreateDeadlineModal } from "../components/modals/CreateDeadlineModal";
import { Badge, toneForReviewStatus, toneForUrgency } from "../components/ui/Badge";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { Tooltip } from "../components/ui/Tooltip";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { api } from "../lib/api";
import {
  DEADLINE_CATEGORY_LABEL,
  DEADLINE_URGENCY_LABEL,
  REVIEW_STATUS_LABEL,
  formatDate,
  formatDaysRemaining,
  formatMoney,
} from "../lib/format";
import type { DeadlineItem, DeadlineSummary } from "../types/api";

type DeadlineTab = "all" | "pending_review" | "overdue" | "due_soon" | "completed";

const VALID_TABS: DeadlineTab[] = ["all", "pending_review", "overdue", "due_soon", "completed"];

export function DeadlinesPage() {
  const { departments, departmentMap, canWrite, isAdmin } = useAuth();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = searchParams.get("tab") as DeadlineTab | null;
  const initialTab: DeadlineTab = tabParam && VALID_TABS.includes(tabParam) ? tabParam : "all";

  const [tab, setTab] = useState<DeadlineTab>(initialTab);
  const [departmentId, setDepartmentId] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<DeadlineItem[]>([]);
  const [summary, setSummary] = useState<DeadlineSummary | null>(null);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [checkingAlerts, setCheckingAlerts] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const deptFilter = isAdmin && departmentId ? departmentId : undefined;
    try {
      const [listRes, sumRes] = await Promise.all([
        api.listDeadlines({
          page,
          page_size: 15,
          department_id: deptFilter,
          review_status: tab === "pending_review" ? "pending_review" : undefined,
          urgency:
            tab === "overdue" || tab === "due_soon" || tab === "completed" ? tab : undefined,
        }),
        api.getDeadlinesSummary(deptFilter),
      ]);
      setItems(listRes.items);
      setTotal(listRes.total);
      setPages(listRes.pages);
      setSummary(sumRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar prazos.");
    } finally {
      setLoading(false);
    }
  }, [page, tab, departmentId, isAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleTabChange = (next: DeadlineTab) => {
    setTab(next);
    setPage(1);
    if (next === "all") {
      setSearchParams({});
    } else {
      setSearchParams({ tab: next });
    }
  };

  const handleReview = async (id: string, review_status: "confirmed" | "dismissed") => {
    try {
      await api.updateDeadline(id, { review_status });
      notify(
        review_status === "confirmed" ? "Prazo confirmado." : "Sugestão descartada.",
        "success",
      );
      void loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao revisar prazo.", "error");
    }
  };

  const handleToggleCompleted = async (dl: DeadlineItem) => {
    try {
      const nextCompletedAt = dl.completed_at ? null : new Date().toISOString();
      await api.updateDeadline(dl.id, { completed_at: nextCompletedAt });
      notify(
        nextCompletedAt ? "Prazo marcado como concluído." : "Prazo reaberto.",
        "success",
      );
      void loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao atualizar status.", "error");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteDeadline(id);
      notify("Prazo removido.", "success");
      void loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao excluir prazo.", "error");
    }
  };

  const handleCheckAlertsNow = async () => {
    setCheckingAlerts(true);
    try {
      const res = await api.checkAlertsNow();
      notify(
        `Verificação concluída: ${res.checked_deadlines} prazos elegíveis, ${res.alerts_sent} enviados, ${res.alerts_failed} falhas.`,
        res.alerts_failed > 0 ? "info" : "success",
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao verificar alertas.", "error");
    } finally {
      setCheckingAlerts(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Prazos & Revisão
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Valide prazos extraídos automaticamente e acompanhe vencimentos críticos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <Tooltip content="Dispara imediatamente a checagem de prazos confirmados vencendo ou vencidos">
              <button
                type="button"
                disabled={checkingAlerts}
                onClick={handleCheckAlertsNow}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark hover:bg-zinc-100 dark:hover:bg-surface-elevated px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 disabled:opacity-40 transition-colors"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>{checkingAlerts ? "Verificando..." : "Verificar alertas agora"}</span>
              </button>
            </Tooltip>
          )}

          {canWrite && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 px-3.5 py-2 text-xs font-medium text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-white transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Criar prazo manual</span>
            </button>
          )}
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<DeadlineTab>
          value={tab}
          onChange={handleTabChange}
          options={[
            { value: "all", label: "Todos", count: summary?.total },
            {
              value: "pending_review",
              label: "Pendentes de revisão",
              count: summary?.pending_review,
            },
            { value: "overdue", label: "Vencidos", count: summary?.overdue },
            { value: "due_soon", label: "Vence em breve", count: summary?.due_soon },
            { value: "completed", label: "Concluídos", count: summary?.completed },
          ]}
        />

        {isAdmin && (
          <select
            value={departmentId}
            onChange={(e) => {
              setDepartmentId(e.target.value);
              setPage(1);
            }}
            aria-label="Filtrar por departamento"
            className="rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
          >
            <option value="">Todos os departamentos</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark animate-pulse"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark p-10 text-center">
          <CalendarClock className="w-6 h-6 text-zinc-400 mx-auto mb-2" />
          <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Nenhum prazo encontrado neste filtro.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((dl) => {
            const money = formatMoney(dl.amount_cents, dl.currency);
            const isPending = dl.review_status === "pending_review";
            const isCompleted = Boolean(dl.completed_at);

            return (
              <article
                key={dl.id}
                className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {dl.title}
                      </h2>
                      <span className="rounded-md border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#101013] px-1.5 py-0.5 text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
                        {DEADLINE_CATEGORY_LABEL[dl.category]}
                      </span>
                      <span className="text-[10px] font-mono text-zinc-400">
                        {dl.source === "extracted" ? "extraído" : "manual"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                      <span className="text-zinc-900 dark:text-zinc-200 font-medium">
                        {formatDate(dl.due_date)}
                      </span>
                      <span>·</span>
                      <span>{formatDaysRemaining(dl.days_remaining, isCompleted)}</span>
                      {money && (
                        <>
                          <span>·</span>
                          <span className="text-zinc-800 dark:text-zinc-200">{money}</span>
                        </>
                      )}
                      <span>·</span>
                      <span>{departmentMap[dl.department_id]?.name || "Departamento"}</span>
                      {dl.document_title && (
                        <>
                          <span>·</span>
                          <Link
                            to={`/documents/${dl.document_id}`}
                            className="underline underline-offset-2 hover:text-zinc-900 dark:hover:text-zinc-100"
                          >
                            {dl.document_title}
                          </Link>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Badge de status no canto superior direito */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isPending || dl.review_status === "dismissed" ? (
                      <Badge tone={toneForReviewStatus(dl.review_status)}>
                        {REVIEW_STATUS_LABEL[dl.review_status]}
                      </Badge>
                    ) : (
                      <Badge tone={toneForUrgency(dl.urgency)}>
                        {DEADLINE_URGENCY_LABEL[dl.urgency]}
                      </Badge>
                    )}
                  </div>
                </div>

                {/* Trecho de origem para revisão humana */}
                {(dl.source_excerpt || dl.source_page) && (
                  <div className="rounded-lg border border-zinc-200 dark:border-white/[0.06] bg-zinc-50/70 dark:bg-[#101013] px-3 py-2 flex items-start justify-between gap-3">
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      {dl.source_excerpt ? `"${dl.source_excerpt}"` : "Referência de página"}
                    </p>
                    {dl.source_page && (
                      <Badge tone="neutral" className="shrink-0">
                        Pág. {dl.source_page}
                      </Badge>
                    )}
                  </div>
                )}

                {canWrite && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-white/[0.05]">
                    <div className="flex flex-wrap items-center gap-2">
                      {isPending && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleReview(dl.id, "confirmed")}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20 transition-colors"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Confirmar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReview(dl.id, "dismissed")}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-surface-elevated transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Descartar</span>
                          </button>
                        </>
                      )}

                      {dl.review_status === "confirmed" && (
                        <button
                          type="button"
                          onClick={() => handleToggleCompleted(dl)}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-surface-elevated transition-colors"
                        >
                          {isCompleted ? (
                            <>
                              <RotateCcw className="w-3 h-3" />
                              <span>Reabrir prazo</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Marcar como concluído</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDelete(dl.id)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                      aria-label="Excluir prazo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Excluir</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between pt-2 text-xs text-zinc-500 dark:text-zinc-400 font-mono">
          <span>
            Página {page} de {pages} ({total} prazos)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-white/[0.08] px-2.5 py-1 hover:bg-zinc-100 dark:hover:bg-surface-elevated disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Anterior
            </button>
            <button
              type="button"
              disabled={page >= pages}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-white/[0.08] px-2.5 py-1 hover:bg-zinc-100 dark:hover:bg-surface-elevated disabled:opacity-40"
            >
              Próxima <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <CreateDeadlineModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => void loadData()}
      />
    </div>
  );
}
