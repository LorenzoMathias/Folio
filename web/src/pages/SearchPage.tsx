import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowUpRight, Download, ExternalLink, Loader2, Search, WifiOff } from "lucide-react";

import { Badge } from "../components/ui/Badge";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { Tooltip } from "../components/ui/Tooltip";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { ApiError, api, type ApiErrorKind } from "../lib/api";
import type { MatchedBy, SearchMode, SearchResultItem } from "../types/api";

const EXAMPLE_QUERIES = [
  "aviso prévio",
  "renovação automática",
  "multa por atraso",
  "vigência do contrato",
];

const MATCH_LABEL: Record<MatchedBy, string> = {
  fulltext: "Texto exato",
  semantic: "Semântica",
};

function highlightTerms(content: string, query: string): ReactNode {
  const tokens = Array.from(
    new Set(
      query
        .trim()
        .split(/\s+/)
        .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .filter((t) => t.length >= 3),
    ),
  );
  if (tokens.length === 0) return content;

  const regex = new RegExp(`(${tokens.join("|")})`, "gi");
  const parts = content.split(regex);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={idx}
        className="rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 px-0.5 font-medium"
      >
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

export function SearchPage() {
  const { departments, departmentMap, isAdmin } = useAuth();
  const { setTopbar } = useWorkspace();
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
  const [slowLoading, setSlowLoading] = useState(false);
  const [error, setError] = useState<{ message: string; kind: ApiErrorKind; status: number } | null>(
    null,
  );
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);

  useEffect(() => {
    setTopbar({ title: "Busca Inteligente" });
  }, [setTopbar]);

  useEffect(() => {
    if (!loading) {
      setSlowLoading(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowLoading(true), 3500);
    return () => window.clearTimeout(timer);
  }, [loading]);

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
        if (err instanceof ApiError) {
          setError({ message: err.message, kind: err.kind, status: err.status });
        } else {
          setError({
            message: err instanceof Error ? err.message : "Erro ao executar busca.",
            kind: "http",
            status: 0,
          });
        }
      } finally {
        setLoading(false);
      }
    },
    [isAdmin],
  );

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

  const handleExampleClick = (example: string) => {
    setQueryInput(example);
    setSearchParams({ q: example });
    void runSearch(example, mode, departmentId);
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
    <div className="space-y-6">
      <div className="space-y-4">
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Encontre cláusulas, valores e obrigações por significado ou termo exato com indicação da
          página.
        </p>

        {/* Barra de pesquisa unificada */}
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] p-1.5 gap-1.5 focus-within:border-indigo-500/70 focus-within:ring-2 focus-within:ring-indigo-500/20 transition-all">
            <div className="flex items-center gap-2.5 flex-1 px-2">
              <Search className="w-4 h-4 text-zinc-400 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Pesquise por cláusula, obrigação, multa ou termo contratual..."
                className="w-full bg-transparent py-1.5 text-sm text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400/80 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5 sm:border-l sm:border-zinc-200 sm:dark:border-zinc-800 sm:pl-2">
              {isAdmin && (
                <select
                  value={departmentId}
                  onChange={(e) => handleDepartmentChange(e.target.value)}
                  aria-label="Filtrar por departamento"
                  className="rounded-lg bg-zinc-50 dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-700 dark:text-zinc-300 focus:outline-none focus:border-indigo-500/60"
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
                className="rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 px-4 py-1.5 text-xs font-medium disabled:opacity-40 transition-colors shrink-0"
              >
                {loading ? "Buscando..." : "Pesquisar"}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl<SearchMode>
              value={mode}
              onChange={handleModeChange}
              options={[
                { value: "hybrid", label: "Híbrida" },
                { value: "fulltext", label: "Texto exato" },
                { value: "semantic", label: "Semântica" },
              ]}
            />

            {executedQuery && !loading && (
              <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
                {results.length}{" "}
                {results.length === 1 ? "trecho encontrado" : "trechos encontrados"}
              </span>
            )}
          </div>
        </form>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
          {error.kind === "network" || error.kind === "timeout" ? (
            <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <div className="space-y-0.5">
            <p className="font-medium">
              {error.kind === "network"
                ? "Falha de conexão com a API"
                : error.kind === "timeout"
                  ? "Tempo limite excedido na consulta"
                  : `Erro retornado pela API${error.status ? ` (HTTP ${error.status})` : ""}`}
            </p>
            <p className="opacity-90">{error.message}</p>
          </div>
        </div>
      )}

      {/* Resultados / Carregamento / Estado vazio com sugestões clicáveis */}
      {loading ? (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] p-8 flex flex-col items-center justify-center text-center gap-2.5">
          <Loader2 className="w-5 h-5 text-indigo-500 animate-spin" />
          <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
            Buscando nos contratos...
          </p>
          {slowLoading && (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 max-w-md">
              Preparando o índice semântico pela primeira vez — as próximas buscas serão bem mais
              rápidas.
            </p>
          )}
        </div>
      ) : !executedQuery ? (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] p-7 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
              Experimente uma consulta
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Selecione um exemplo frequente abaixo ou digite termos livres para pesquisar em todos
              os contratos do seu escopo.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {EXAMPLE_QUERIES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => handleExampleClick(example)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0c0c0f] hover:border-indigo-500/50 hover:text-indigo-600 dark:hover:text-indigo-400 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition-colors"
              >
                <Search className="w-3 h-3 text-zinc-400" />
                <span>{example}</span>
                <ArrowUpRight className="w-3 h-3 text-zinc-400" />
              </button>
            ))}
          </div>
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] p-10 text-center space-y-1.5">
          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
            Nenhum trecho encontrado para &ldquo;{executedQuery}&rdquo;
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Tente simplificar os termos ou alternar entre os modos Híbrida e Semântica.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {results.map((item) => (
            <article
              key={`${item.document_id}-${item.chunk_index}`}
              className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] hover:border-zinc-300 dark:hover:border-zinc-700 p-5 transition-colors space-y-3.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link
                    to={`/documents/${item.document_id}`}
                    className="text-sm font-semibold text-zinc-950 dark:text-zinc-50 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                  >
                    {item.document_title}
                  </Link>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                    {departmentMap[item.department_id]?.name || "Departamento"} ·{" "}
                    <span className="font-mono">Trecho #{item.chunk_index + 1}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <Badge tone="neutral" className="font-mono">
                    Pág. {item.page_number}
                  </Badge>
                  {item.matched_by.map((src) => (
                    <Badge key={src} tone={src === "fulltext" ? "blue" : "indigo"}>
                      {MATCH_LABEL[src]}
                    </Badge>
                  ))}
                  <Tooltip content="Índice de relevância do resultado">
                    <span className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0c0c0f] px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-600 dark:text-zinc-400">
                      {item.score.toFixed(4)}
                    </span>
                  </Tooltip>
                </div>
              </div>

              <div className="rounded-lg border border-zinc-200/80 dark:border-zinc-800/80 border-l-2 border-l-indigo-500/60 bg-zinc-50/70 dark:bg-[#0c0c0f] px-4 py-3 text-[13px] leading-relaxed text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap">
                {highlightTerms(item.content, executedQuery)}
              </div>

              <div className="flex items-center justify-end gap-2">
                <Link
                  to={`/documents/${item.document_id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800/60 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Abrir documento</span>
                </Link>
                <button
                  type="button"
                  disabled={downloadingDocId === item.document_id}
                  onClick={() => handleDownload(item.document_id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800/60 disabled:opacity-40 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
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
