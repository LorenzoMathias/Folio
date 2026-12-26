import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";

import { CreateDeadlineModal } from "../components/modals/CreateDeadlineModal";
import {
  Badge,
  toneForDocumentStatus,
  toneForReviewStatus,
  toneForUrgency,
} from "../components/ui/Badge";
import { Modal } from "../components/ui/Modal";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { Tooltip } from "../components/ui/Tooltip";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { api } from "../lib/api";
import {
  DEADLINE_CATEGORY_LABEL,
  DEADLINE_URGENCY_LABEL,
  DOCUMENT_STATUS_LABEL,
  REVIEW_STATUS_LABEL,
  formatBytes,
  formatDate,
  formatDateTime,
  formatDaysRemaining,
  formatMoney,
} from "../lib/format";
import type { DeadlineItem, DocumentChunk, DocumentItem } from "../types/api";

type DetailTab = "chunks" | "deadlines";

export function DocumentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { departmentMap, canWrite } = useAuth();
  const { setTopbar, refreshSummary } = useWorkspace();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [doc, setDoc] = useState<DocumentItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<DetailTab>("chunks");
  const [chunks, setChunks] = useState<DocumentChunk[]>([]);
  const [chunksTotal, setChunksTotal] = useState(0);
  const [chunksPage, setChunksPage] = useState(1);
  const [chunksPages, setChunksPages] = useState(0);

  const [deadlines, setDeadlines] = useState<DeadlineItem[]>([]);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [createDeadlineOpen, setCreateDeadlineOpen] = useState(false);

  const loadDocument = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [docRes, dlRes] = await Promise.all([
        api.getDocument(id),
        api.listDeadlines({ document_id: id, page: 1, page_size: 100 }),
      ]);
      setDoc(docRes);
      setDeadlines(dlRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Documento não encontrado.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  const loadChunks = useCallback(async () => {
    if (!id) return;
    try {
      const res = await api.listDocumentChunks(id, { page: chunksPage, page_size: 20 });
      setChunks(res.items);
      setChunksTotal(res.total);
      setChunksPages(res.pages);
    } catch {
      setChunks([]);
    }
  }, [id, chunksPage]);

  useEffect(() => {
    void loadDocument();
  }, [loadDocument]);

  useEffect(() => {
    void loadChunks();
  }, [loadChunks]);

  const handleOpenDownload = useCallback(async () => {
    if (!doc) return;
    setBusyAction("download");
    try {
      const res = await api.getDownloadUrl(doc.id);
      window.open(res.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao gerar link de download.", "error");
    } finally {
      setBusyAction(null);
    }
  }, [doc, notify]);

  const handleReprocess = useCallback(async () => {
    if (!doc) return;
    setBusyAction("reprocess");
    try {
      const updated = await api.reprocessDocument(doc.id);
      setDoc(updated);
      notify("Documento colocado na fila para reprocessamento.", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao reprocessar documento.", "error");
    } finally {
      setBusyAction(null);
    }
  }, [doc, notify]);

  useEffect(() => {
    setTopbar({
      breadcrumb: { label: "Documentos", to: "/documents" },
      title: doc ? doc.title : "Detalhe do documento",
      actions: doc ? (
        <>
          <button
            type="button"
            disabled={busyAction === "download"}
            onClick={() => void handleOpenDownload()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 px-3.5 py-1.5 text-xs font-medium transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Abrir / Baixar</span>
          </button>
          {canWrite && (
            <>
              <Tooltip content="Reprocessa leitura do arquivo, trechos e sugestões de prazos">
                <button
                  type="button"
                  disabled={busyAction === "reprocess"}
                  onClick={() => void handleReprocess()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] hover:border-zinc-300 dark:hover:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition-colors"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${busyAction === "reprocess" ? "animate-spin" : ""}`}
                  />
                  <span className="hidden sm:inline">Reprocessar</span>
                </button>
              </Tooltip>
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/25 px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
                aria-label="Excluir documento"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </>
      ) : undefined,
    });
  }, [busyAction, canWrite, doc, handleOpenDownload, handleReprocess, setTopbar]);

  const handleDelete = async () => {
    if (!doc) return;
    setBusyAction("delete");
    try {
      await api.deleteDocument(doc.id);
      notify("Documento excluído.", "success");
      void refreshSummary();
      navigate("/documents", { replace: true });
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao excluir documento.", "error");
      setBusyAction(null);
    }
  };

  const handleReviewDeadline = async (
    deadlineId: string,
    review_status: "confirmed" | "dismissed",
  ) => {
    try {
      const updated = await api.updateDeadline(deadlineId, { review_status });
      setDeadlines((prev) => prev.map((d) => (d.id === deadlineId ? updated : d)));
      void refreshSummary();
      notify(
        review_status === "confirmed" ? "Prazo confirmado." : "Sugestão descartada.",
        "success",
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao atualizar prazo.", "error");
    }
  };

  const copyHash = () => {
    if (!doc) return;
    void navigator.clipboard?.writeText(doc.sha256_hash);
    notify("Assinatura SHA-256 copiada.", "info");
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-28 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] animate-pulse" />
        <div className="h-48 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] animate-pulse" />
      </div>
    );
  }

  if (error || !doc) {
    return (
      <div className="space-y-4">
        <Link
          to="/documents"
          className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Voltar para Documentos
        </Link>
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-300">
          {error || "Documento não encontrado."}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho com barra técnica compacta */}
      <section className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] overflow-hidden">
        <div className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                {doc.title}
              </h2>
              <Badge tone={toneForDocumentStatus(doc.status)} dot>
                {DOCUMENT_STATUS_LABEL[doc.status]}
              </Badge>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              <span className="font-mono">{doc.original_filename}</span> ·{" "}
              {departmentMap[doc.department_id]?.name || "Departamento"} · enviado em{" "}
              <span className="font-mono">{formatDateTime(doc.created_at)}</span>
            </p>
            {doc.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {doc.tags.map((t) => (
                  <span
                    key={t}
                    className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-2 py-0.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400"
                  >
                    #{t}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {doc.error_message && (
          <div className="mx-5 mb-4 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="font-mono break-all">{doc.error_message}</span>
          </div>
        )}

        {/* Barra técnica de metadados em JetBrains Mono */}
        <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200 dark:divide-zinc-800/80 border-t border-zinc-200 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-[#0c0c0f]">
          <div className="px-4 py-3">
            <p className="text-[10px] uppercase tracking-wider text-zinc-400">Páginas</p>
            <p className="mt-0.5 text-xs font-mono font-medium tabular-nums text-zinc-950 dark:text-zinc-100">
              {doc.page_count ?? "—"}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[10px] uppercase tracking-wider text-zinc-400">Trechos</p>
            <p className="mt-0.5 text-xs font-mono font-medium tabular-nums text-zinc-950 dark:text-zinc-100">
              {doc.chunk_count ?? "—"}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[10px] uppercase tracking-wider text-zinc-400">Processamento</p>
            <p className="mt-0.5 text-xs font-mono font-medium tabular-nums text-zinc-950 dark:text-zinc-100">
              {doc.processing_ms !== null ? `${doc.processing_ms} ms` : "—"}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[10px] uppercase tracking-wider text-zinc-400">Tamanho</p>
            <p className="mt-0.5 text-xs font-mono font-medium tabular-nums text-zinc-950 dark:text-zinc-100">
              {formatBytes(doc.size_bytes)}
            </p>
          </div>
          <div className="px-4 py-3 col-span-2 sm:col-span-1">
            <p className="text-[10px] uppercase tracking-wider text-zinc-400">SHA-256</p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <Tooltip content={doc.sha256_hash}>
                <span className="text-xs font-mono text-zinc-950 dark:text-zinc-100">
                  {doc.sha256_hash.slice(0, 12)}…
                </span>
              </Tooltip>
              <button
                type="button"
                onClick={copyHash}
                className="text-zinc-400 hover:text-indigo-500 transition-colors"
                aria-label="Copiar SHA-256"
              >
                <Copy className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Abas: Trechos Indexados / Prazos Extraídos */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<DetailTab>
          value={tab}
          onChange={setTab}
          options={[
            { value: "chunks", label: "Trechos Indexados", count: chunksTotal },
            { value: "deadlines", label: "Prazos Extraídos", count: deadlines.length },
          ]}
        />

        {tab === "deadlines" && canWrite && (
          <button
            type="button"
            onClick={() => setCreateDeadlineOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 px-3 py-1.5 text-xs font-medium transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Adicionar prazo</span>
          </button>
        )}
      </div>

      {tab === "chunks" ? (
        <div className="space-y-3">
          {chunks.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {doc.status === "indexed"
                ? "Nenhum trecho disponível para exibição."
                : "Os trechos aparecerão assim que a leitura do arquivo for concluída."}
            </div>
          ) : (
            chunks.map((chunk) => (
              <article
                key={chunk.id}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-zinc-400">
                    Trecho #{chunk.chunk_index + 1}
                  </span>
                  <Badge tone="neutral" className="font-mono">
                    Pág. {chunk.page_number}
                  </Badge>
                </div>
                <p className="text-[13px] leading-relaxed text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap">
                  {chunk.content}
                </p>
              </article>
            ))
          )}

          {chunksPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
              <span>
                Página {chunksPage} de {chunksPages} ({chunksTotal} trechos)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={chunksPage <= 1}
                  onClick={() => setChunksPage((p) => p - 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Anterior
                </button>
                <button
                  type="button"
                  disabled={chunksPage >= chunksPages}
                  onClick={() => setChunksPage((p) => p + 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40"
                >
                  Próxima <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {deadlines.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Nenhum prazo identificado ou cadastrado para este documento.
            </div>
          ) : (
            deadlines.map((dl) => {
              const formattedAmount = formatMoney(dl.amount_cents, dl.currency);
              const isPending = dl.review_status === "pending_review";
              return (
                <article
                  key={dl.id}
                  className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                        {dl.title}
                      </h3>
                      <p className="mt-1 text-[11px] font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {DEADLINE_CATEGORY_LABEL[dl.category]} · {formatDate(dl.due_date)} ·{" "}
                        {formatDaysRemaining(dl.days_remaining, Boolean(dl.completed_at))}
                        {formattedAmount ? ` · ${formattedAmount}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {dl.review_status !== "confirmed" ? (
                        <Badge tone={toneForReviewStatus(dl.review_status)} dot>
                          {REVIEW_STATUS_LABEL[dl.review_status]}
                        </Badge>
                      ) : (
                        <Badge tone={toneForUrgency(dl.urgency)} dot>
                          {DEADLINE_URGENCY_LABEL[dl.urgency]}
                        </Badge>
                      )}
                    </div>
                  </div>

                  {dl.source_excerpt && (
                    <blockquote className="rounded-lg border border-zinc-200 dark:border-zinc-800 border-l-2 border-l-amber-500/70 bg-zinc-50 dark:bg-[#0c0c0f] px-3.5 py-2.5 flex items-start justify-between gap-3">
                      <span className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                        &ldquo;{dl.source_excerpt}&rdquo;
                      </span>
                      {dl.source_page && (
                        <Badge tone="neutral" className="font-mono shrink-0">
                          Pág. {dl.source_page}
                        </Badge>
                      )}
                    </blockquote>
                  )}

                  {canWrite && isPending && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleReviewDeadline(dl.id, "confirmed")}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 px-3 py-1.5 text-xs font-medium transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" /> Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReviewDeadline(dl.id, "dismissed")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" /> Descartar
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      <Modal
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        title="Excluir documento"
        description="Esta ação remove definitivamente o arquivo original, seus trechos indexados e os prazos vinculados."
        maxWidthClass="max-w-md"
      >
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setDeleteConfirmOpen(false)}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={busyAction === "delete"}
            onClick={handleDelete}
            className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-40"
          >
            {busyAction === "delete" ? "Excluindo..." : "Confirmar exclusão"}
          </button>
        </div>
      </Modal>

      <CreateDeadlineModal
        open={createDeadlineOpen}
        onClose={() => setCreateDeadlineOpen(false)}
        fixedDocumentId={doc.id}
        fixedDocumentTitle={doc.title}
        onCreated={(dl) => {
          setDeadlines((prev) => [dl, ...prev]);
          void refreshSummary();
        }}
      />
    </div>
  );
}
