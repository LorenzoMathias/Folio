import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle } from "lucide-react";

import { useToast } from "../../contexts/ToastContext";
import { api } from "../../lib/api";
import { DEADLINE_CATEGORY_LABEL } from "../../lib/format";
import type { DeadlineCategory, DeadlineItem, DocumentItem } from "../../types/api";
import { Modal } from "../ui/Modal";

const CATEGORIES: DeadlineCategory[] = ["expiration", "renewal", "notice", "payment", "other"];
const INPUT_CLASS =
  "w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090b] px-3 py-2 text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400/80 focus:outline-none focus:border-indigo-500/70 focus:ring-2 focus:ring-indigo-500/20 transition-colors";

function parseDecimalToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned) return null;
  let normalized = cleaned;
  if (cleaned.includes(",") && cleaned.includes(".")) {
    normalized =
      cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")
        ? cleaned.replace(/\./g, "").replace(",", ".")
        : cleaned.replace(/,/g, "");
  } else if (cleaned.includes(",")) {
    normalized = cleaned.replace(",", ".");
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100);
}

export function CreateDeadlineModal({
  open,
  onClose,
  fixedDocumentId,
  fixedDocumentTitle,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  fixedDocumentId?: string;
  fixedDocumentTitle?: string;
  onCreated?: (deadline: DeadlineItem) => void;
}) {
  const { notify } = useToast();

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);

  const [documentId, setDocumentId] = useState(fixedDocumentId || "");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<DeadlineCategory>("expiration");
  const [dueDate, setDueDate] = useState("");
  const [notifyDays, setNotifyDays] = useState("30");
  const [amountRaw, setAmountRaw] = useState("");
  const [currency, setCurrency] = useState("BRL");
  const [sourcePage, setSourcePage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setTitle("");
    setCategory("expiration");
    setDueDate("");
    setNotifyDays("30");
    setAmountRaw("");
    setCurrency("BRL");
    setSourcePage("");

    if (fixedDocumentId) {
      setDocumentId(fixedDocumentId);
      return;
    }

    setLoadingDocs(true);
    api
      .listDocuments({ page: 1, page_size: 100 })
      .then((res) => {
        setDocuments(res.items);
        setDocumentId((prev) => prev || res.items[0]?.id || "");
      })
      .catch(() => setDocuments([]))
      .finally(() => setLoadingDocs(false));
  }, [open, fixedDocumentId]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const targetDoc = fixedDocumentId || documentId;
    if (!targetDoc) {
      setError("Selecione um documento vinculado.");
      return;
    }
    if (!title.trim() || !dueDate) {
      setError("Preencha título e data de vencimento.");
      return;
    }

    const amountCents = amountRaw.trim() ? parseDecimalToCents(amountRaw) : null;
    if (amountRaw.trim() && amountCents === null) {
      setError("Valor monetário inválido. Use formato como 15000,50.");
      return;
    }

    const parsedPage = sourcePage.trim() ? Number.parseInt(sourcePage, 10) : null;
    if (sourcePage.trim() && (!parsedPage || parsedPage < 1)) {
      setError("Página de origem deve ser um número inteiro positivo.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const created = await api.createDeadline(targetDoc, {
        title: title.trim(),
        category,
        due_date: dueDate,
        notify_days_before: Math.max(0, Number.parseInt(notifyDays, 10) || 30),
        amount_cents: amountCents,
        currency,
        source_page: parsedPage,
      });
      notify("Prazo manual criado e confirmado.", "success");
      onCreated?.(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao criar prazo.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Novo prazo manual"
      description={
        fixedDocumentTitle
          ? `Vinculado ao documento "${fixedDocumentTitle}".`
          : "Prazos manuais já entram confirmados e participam automaticamente dos alertas."
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {!fixedDocumentId && (
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Documento
            </label>
            <select
              value={documentId}
              onChange={(e) => setDocumentId(e.target.value)}
              disabled={loadingDocs || documents.length === 0}
              required
              className={INPUT_CLASS}
            >
              {documents.length === 0 ? (
                <option value="">
                  {loadingDocs ? "Carregando documentos..." : "Nenhum documento disponível"}
                </option>
              ) : (
                documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.title}
                  </option>
                ))
              )}
            </select>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
            Título do prazo
          </label>
          <input
            type="text"
            required
            minLength={2}
            maxLength={255}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex.: Renovação automática do contrato"
            className={INPUT_CLASS}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Categoria
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as DeadlineCategory)}
              className={INPUT_CLASS}
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {DEADLINE_CATEGORY_LABEL[cat]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Data de vencimento
            </label>
            <input
              type="date"
              required
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className={`${INPUT_CLASS} font-mono`}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Avisar antes (dias)
            </label>
            <input
              type="number"
              min={0}
              max={365}
              value={notifyDays}
              onChange={(e) => setNotifyDays(e.target.value)}
              className={`${INPUT_CLASS} font-mono`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Valor (opcional)
            </label>
            <input
              type="text"
              value={amountRaw}
              onChange={(e) => setAmountRaw(e.target.value)}
              placeholder="15000,00"
              className={`${INPUT_CLASS} font-mono`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Moeda / Página
            </label>
            <div className="flex gap-1.5">
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-20 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090b] px-2 py-2 text-xs font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-indigo-500/70 focus:ring-2 focus:ring-indigo-500/20"
              >
                <option value="BRL">BRL</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
              </select>
              <input
                type="number"
                min={1}
                value={sourcePage}
                onChange={(e) => setSourcePage(e.target.value)}
                placeholder="Pág."
                className={`${INPUT_CLASS} font-mono px-2.5`}
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800/80">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={submitting || (!fixedDocumentId && !documentId)}
            className="rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 px-4 py-1.5 text-xs font-medium disabled:opacity-40 transition-colors"
          >
            {submitting ? "Salvando..." : "Criar prazo"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
