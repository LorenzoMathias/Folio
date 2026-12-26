import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Search,
  Upload,
} from "lucide-react";

import { UploadDocumentModal } from "../components/modals/UploadDocumentModal";
import { Badge, toneForDocumentStatus } from "../components/ui/Badge";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { Tooltip } from "../components/ui/Tooltip";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { api } from "../lib/api";
import { DOCUMENT_STATUS_LABEL, formatBytes, formatDateTime } from "../lib/format";
import type { DocumentItem, DocumentStatus } from "../types/api";

type StatusFilter = "all" | DocumentStatus;

function DocumentTypeIcon({ filename }: { filename: string }) {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".pdf")) {
    return (
      <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-600 dark:text-rose-400 shrink-0">
        <FileText className="w-4 h-4" />
      </span>
    );
  }
  if (lower.endsWith(".docx")) {
    return (
      <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-sky-500/20 bg-sky-500/10 text-sky-600 dark:text-sky-400 shrink-0">
        <FileSpreadsheet className="w-4 h-4" />
      </span>
    );
  }
  return (
    <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-300 shrink-0">
      <FileCode2 className="w-4 h-4" />
    </span>
  );
}

export function DocumentsPage() {
  const { departments, departmentMap, canWrite, isAdmin } = useAuth();
  const { setTopbar, dataVersion, refreshSummary } = useWorkspace();
  const { notify } = useToast();
  const navigate = useNavigate();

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
    setTopbar({
      title: "Documentos",
      actions: canWrite ? (
        <button
          type="button"
          onClick={() => setUploadOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 px-3.5 py-1.5 text-xs font-medium transition-colors"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Enviar documento</span>
        </button>
      ) : undefined,
    });
  }, [canWrite, setTopbar]);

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
        page_size: 15,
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
  }, [loadDocuments, dataVersion]);

  const handleQuickDownload = async (docId: string) => {
    try {
      const res = await api.getDownloadUrl(docId);
      window.open(res.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao abrir documento.", "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3">
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Gerencie contratos, políticas e anexos organizados por departamento com leitura e
          indexação automáticas.
        </p>

        {/* Barra de filtros */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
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

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filtrar por título..."
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] pl-8 pr-3 py-1.5 text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400/80 focus:outline-none focus:border-indigo-500/70 focus:ring-2 focus:ring-indigo-500/20 transition-colors"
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
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] px-3 py-1.5 text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-indigo-500/70 focus:ring-2 focus:ring-indigo-500/20"
              >
                <option value="">Todos os deptos.</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Tabela estilo Linear */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800/80 bg-zinc-50/80 dark:bg-[#0c0c0f] text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                <th className="px-4 py-2.5">Documento</th>
                <th className="px-4 py-2.5">Departamento</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Páginas / Trechos</th>
                <th className="px-4 py-2.5">Atualizado em</th>
                <th className="px-4 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70 text-xs">
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={6} className="px-4 py-3.5">
                      <div className="h-6 rounded bg-zinc-100 dark:bg-zinc-900 animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center">
                    <FileText className="w-5 h-5 text-zinc-400 mx-auto mb-2" />
                    <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Nenhum documento encontrado.
                    </p>
                    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                      Ajuste os filtros ou envie um arquivo PDF, DOCX ou Markdown.
                    </p>
                  </td>
                </tr>
              ) : (
                items.map((doc) => (
                  <tr
                    key={doc.id}
                    onClick={() => navigate(`/documents/${doc.id}`)}
                    className="group cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors"
                  >
                    <td className="px-4 py-3 max-w-[340px]">
                      <div className="flex items-center gap-3 min-w-0">
                        <DocumentTypeIcon filename={doc.original_filename} />
                        <div className="min-w-0">
                          <Link
                            to={`/documents/${doc.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="block font-medium text-zinc-950 dark:text-zinc-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate transition-colors"
                          >
                            {doc.title}
                          </Link>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                            <span className="font-mono truncate max-w-[180px]">
                              {doc.original_filename}
                            </span>
                            <span className="text-zinc-300 dark:text-zinc-700">·</span>
                            <span className="font-mono">{formatBytes(doc.size_bytes)}</span>
                            {doc.tags.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-1.5 py-0 text-[10px] font-mono text-zinc-500 dark:text-zinc-400"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3 text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                      {departmentMap[doc.department_id]?.name || "—"}
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap">
                      <Badge tone={toneForDocumentStatus(doc.status)} dot>
                        {DOCUMENT_STATUS_LABEL[doc.status]}
                      </Badge>
                    </td>

                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-600 dark:text-zinc-400 whitespace-nowrap tabular-nums">
                      {doc.page_count !== null || doc.chunk_count !== null
                        ? `${doc.page_count ?? "—"} pág. · ${doc.chunk_count ?? "—"} trechos`
                        : "—"}
                    </td>

                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap tabular-nums">
                      {formatDateTime(doc.updated_at)}
                    </td>

                    <td
                      className="px-4 py-3 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        <Tooltip content="Baixar arquivo original">
                          <button
                            type="button"
                            onClick={() => handleQuickDownload(doc.id)}
                            className="rounded-md p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                            aria-label="Baixar arquivo"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </Tooltip>
                        <Tooltip content="Abrir detalhes">
                          <Link
                            to={`/documents/${doc.id}`}
                            className="rounded-md p-1.5 text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                            aria-label="Abrir detalhes"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>
                        </Tooltip>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Paginação */}
      {pages > 1 && (
        <div className="flex items-center justify-between pt-1 text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
          <span>
            Página {page} de {pages} ({total} documentos)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Anterior
            </button>
            <button
              type="button"
              disabled={page >= pages}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
            >
              Próxima <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <UploadDocumentModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={() => {
          void loadDocuments();
          void refreshSummary();
        }}
      />
    </div>
  );
}
