import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, FileText, Search, Upload } from "lucide-react";

import { UploadDocumentModal } from "../components/modals/UploadDocumentModal";
import { Badge, toneForDocumentStatus } from "../components/ui/Badge";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { useAuth } from "../contexts/AuthContext";
import { api } from "../lib/api";
import { DOCUMENT_STATUS_LABEL, formatBytes, formatDateTime } from "../lib/format";
import type { DocumentItem, DocumentStatus } from "../types/api";

type StatusFilter = "all" | DocumentStatus;

export function DocumentsPage() {
  const { departments, departmentMap, canWrite, isAdmin } = useAuth();

  const [status, setStatus] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<DocumentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(id);
  }, [query]);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listDocuments({
        page,
        page_size: 12,
        status: status === "all" ? undefined : status,
        department_id: isAdmin && departmentId ? departmentId : undefined,
        q: debouncedQuery || undefined,
      });
      setItems(res.items);
      setTotal(res.total);
      setPages(res.pages);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar documentos.");
    } finally {
      setLoading(false);
    }
  }, [page, status, departmentId, isAdmin, debouncedQuery]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Documentos
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Repositório versionado com deduplicação SHA-256 e indexação assíncrona.
          </p>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 px-3.5 py-2 text-xs font-medium text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-white transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Enviar documento</span>
          </button>
        )}
      </div>

      {/* Filtros */}
      <div className="flex flex-col gap-3">
        <SegmentedControl<StatusFilter>
          value={status}
          onChange={(next) => {
            setStatus(next);
            setPage(1);
          }}
          options={[
            { value: "all", label: "Todos" },
            { value: "indexed", label: "Indexados" },
            { value: "processing", label: "Processando" },
            { value: "pending", label: "Pendentes" },
            { value: "failed", label: "Falha" },
          ]}
        />

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrar por título..."
              className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark pl-9 pr-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
            />
          </div>

          {isAdmin && (
            <select
              value={departmentId}
              onChange={(e) => {
                setDepartmentId(e.target.value);
                setPage(1);
              }}
              aria-label="Filtrar por departamento"
              className="sm:w-52 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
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
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-32 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark animate-pulse"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark p-10 text-center">
          <FileText className="w-6 h-6 text-zinc-400 mx-auto mb-2" />
          <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Nenhum documento encontrado.
          </p>
          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
            Ajuste os filtros ou envie um arquivo PDF, DOCX ou Markdown.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {items.map((doc) => (
            <Link
              key={doc.id}
              to={`/documents/${doc.id}`}
              className="group rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark hover:bg-zinc-50 dark:hover:bg-surface-elevated p-4 transition-colors flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate group-hover:underline underline-offset-2">
                    {doc.title}
                  </h2>
                  <p className="mt-0.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                    {doc.original_filename}
                  </p>
                </div>
                <Badge tone={toneForDocumentStatus(doc.status)}>
                  {DOCUMENT_STATUS_LABEL[doc.status]}
                </Badge>
              </div>

              {doc.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {doc.tags.slice(0, 5).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#101013] px-1.5 py-0.5 text-[10px] font-mono text-zinc-500 dark:text-zinc-400"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-white/[0.05] text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                <span>
                  {departmentMap[doc.department_id]?.name || "Departamento"} ·{" "}
                  {formatBytes(doc.size_bytes)}
                  {doc.page_count ? ` · ${doc.page_count} pág.` : ""}
                  {doc.chunk_count ? ` · ${doc.chunk_count} trechos` : ""}
                </span>
                <span>{formatDateTime(doc.created_at)}</span>
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* Paginação */}
      {pages > 1 && (
        <div className="flex items-center justify-between pt-2 text-xs text-zinc-500 dark:text-zinc-400 font-mono">
          <span>
            Página {page} de {pages} ({total} itens)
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

      <UploadDocumentModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={() => void loadDocuments()}
      />
    </div>
  );
}
