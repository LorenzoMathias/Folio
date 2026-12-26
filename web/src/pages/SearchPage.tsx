import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Download, ExternalLink, Search, Sparkles } from "lucide-react";

import { Badge } from "../components/ui/Badge";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { Tooltip } from "../components/ui/Tooltip";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { api } from "../lib/api";
import type { SearchMode, SearchResultItem } from "../types/api";

export function SearchPage() {
  const { departments, departmentMap, isAdmin } = useAuth();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const initialQ = searchParams.get("q") || "";
  const [queryInput, setQueryInput] = useState(initialQ);
  const [mode, setMode] = useState<SearchMode>("hybrid");
  const [departmentId, setDepartmentId] = useState("");

  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [executedQuery, setExecutedQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);

  const runSearch = useCallback(
    async (qText: string, searchMode: SearchMode, deptId: string) => {
      const trimmed = qText.trim();
      if (!trimmed) {
        setResults([]);
        setExecutedQuery("");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await api.search({
          q: trimmed,
          mode: searchMode,
          department_id: isAdmin && deptId ? deptId : undefined,
          limit: 20,
        });
        setResults(res.items);
        setExecutedQuery(res.query);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Erro ao executar busca.");
      } finally {
        setLoading(false);
      }
    },
    [isAdmin],
  );

  // Sincroniza quando chega por /search?q=... ou /search?focus=1
  useEffect(() => {
    const qParam = searchParams.get("q") || "";
    if (searchParams.get("focus") === "1") {
      inputRef.current?.focus();
    }
    if (qParam) {
      setQueryInput(qParam);
      void runSearch(qParam, mode, departmentId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams.get("q"), searchParams.get("focus")]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = queryInput.trim();
    if (!trimmed) return;
    setSearchParams({ q: trimmed });
    void runSearch(trimmed, mode, departmentId);
  };

  const handleModeChange = (nextMode: SearchMode) => {
    setMode(nextMode);
    if (queryInput.trim()) {
      void runSearch(queryInput, nextMode, departmentId);
    }
  };

  const handleDepartmentChange = (nextDept: string) => {
    setDepartmentId(nextDept);
    if (queryInput.trim()) {
      void runSearch(queryInput, mode, nextDept);
    }
  };

  const handleDownload = async (docId: string) => {
    setDownloadingDocId(docId);
    try {
      const res = await api.getDownloadUrl(docId);
      window.open(res.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao gerar link de download.", "error");
    } finally {
      setDownloadingDocId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
          Busca Híbrida
        </h1>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Combina Full-Text Search em português (GIN) e similaridade vetorial (`pgvector` HNSW) com
          Reciprocal Rank Fusion (k=60).
        </p>
      </div>

      {/* Formulário de busca */}
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Ex.: multa rescisória por inadimplemento, confidencialidade, reajuste IPCA..."
              className="w-full rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark pl-10 pr-3 py-2.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
            />
          </div>

          {isAdmin && (
            <select
              value={departmentId}
              onChange={(e) => handleDepartmentChange(e.target.value)}
              aria-label="Filtrar por departamento"
              className="sm:w-48 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark px-3 py-2.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
            >
              <option value="">Todos os deptos.</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                </option>
              ))}
            </select>
          )}

          <button
            type="submit"
            disabled={loading || !queryInput.trim()}
            className="rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 py-2.5 text-xs font-medium text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-white disabled:opacity-40 transition-colors shrink-0"
          >
            {loading ? "Buscando..." : "Pesquisar"}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl<SearchMode>
            value={mode}
            onChange={handleModeChange}
            options={[
              { value: "hybrid", label: "Híbrida (RRF)" },
              { value: "fulltext", label: "Texto Exato" },
              { value: "semantic", label: "Semântica" },
            ]}
          />

          {executedQuery && !loading && (
            <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
              {results.length} {results.length === 1 ? "trecho encontrado" : "trechos encontrados"}
            </span>
          )}
        </div>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Resultados */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-32 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark animate-pulse"
            />
          ))}
        </div>
      ) : !executedQuery ? (
        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark p-10 text-center">
          <Sparkles className="w-6 h-6 text-zinc-400 mx-auto mb-2" />
          <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Digite um termo ou cláusula para consultar os documentos indexados.
          </p>
          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
            A busca respeita automaticamente o isolamento RBAC do seu departamento.
          </p>
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark p-10 text-center">
          <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Nenhum trecho encontrado para &ldquo;{executedQuery}&rdquo;.
          </p>
          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
            Experimente alternar para o modo Híbrido (RRF) ou Semântico.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {results.map((item) => (
            <article
              key={`${item.document_id}-${item.chunk_index}`}
              className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark hover:border-zinc-300 dark:hover:border-white/[0.14] p-4 transition-colors space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <Link
                    to={`/documents/${item.document_id}`}
                    className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 hover:underline underline-offset-2"
                  >
                    {item.document_title}
                  </Link>
                  <p className="mt-0.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                    {departmentMap[item.department_id]?.name || "Departamento"} · Trecho #
                    {item.chunk_index + 1}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="neutral">Pág. {item.page_number}</Badge>
                  {item.matched_by.map((src) => (
                    <Badge key={src} tone={src === "fulltext" ? "blue" : "green"}>
                      {src}
                    </Badge>
                  ))}
                  <Tooltip content="Score de relevância (RRF k=60 no modo híbrido)">
                    <span className="rounded-full border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#101013] px-2 py-0.5 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                      {item.score.toFixed(4)}
                    </span>
                  </Tooltip>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap rounded-lg border border-zinc-100 dark:border-white/[0.05] bg-zinc-50/70 dark:bg-[#101013] p-3">
                {item.content}
              </p>

              <div className="flex items-center justify-end gap-2">
                <Link
                  to={`/documents/${item.document_id}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-surface-elevated transition-colors"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Abrir documento</span>
                </Link>
                <button
                  type="button"
                  disabled={downloadingDocId === item.document_id}
                  onClick={() => handleDownload(item.document_id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-surface-elevated disabled:opacity-40 transition-colors"
                >
                  <Download className="w-3 h-3" />
                  <span>Baixar arquivo</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
