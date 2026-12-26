import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CornerDownLeft, Search } from "lucide-react";

export interface PaletteCommand {
  id: string;
  label: string;
  group: "Navegação" | "Ações rápidas";
  hint?: string;
  keywords?: string;
  icon: ReactNode;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  commands,
}: {
  open: boolean;
  onClose: () => void;
  commands: PaletteCommand[];
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((cmd) =>
      `${cmd.label} ${cmd.group} ${cmd.hint || ""} ${cmd.keywords || ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [commands, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((prev) =>
          filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (event.key === "Enter") {
        event.preventDefault();
        const chosen = filtered[activeIndex];
        if (chosen) {
          onClose();
          chosen.onSelect();
        }
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, filtered, activeIndex, onClose]);

  if (!open) return null;

  const grouped: Array<{
    group: PaletteCommand["group"];
    items: Array<{ cmd: PaletteCommand; idx: number }>;
  }> = [];
  filtered.forEach((cmd, idx) => {
    let bucket = grouped.find((g) => g.group === cmd.group);
    if (!bucket) {
      bucket = { group: cmd.group, items: [] };
      grouped.push(bucket);
    }
    bucket.items.push({ cmd, idx });
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4 bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Paleta de comandos"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] shadow-2xl overflow-hidden">
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-zinc-200 dark:border-zinc-800/80">
          <Search className="w-4 h-4 text-zinc-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ir para página ou executar ação..."
            className="w-full bg-transparent text-sm text-zinc-950 dark:text-zinc-50 placeholder:text-zinc-500 dark:placeholder:text-zinc-400/80 focus:outline-none"
          />
          <kbd className="rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 px-1.5 py-0.5 text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Nenhum comando encontrado para &ldquo;{query}&rdquo;.
            </p>
          ) : (
            grouped.map(({ group, items }) => (
              <div key={group} className="mb-1.5 last:mb-0">
                <p className="px-4 py-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  {group}
                </p>
                {items.map(({ cmd, idx }) => {
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={cmd.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        onClose();
                        cmd.onSelect();
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-4 py-2 text-left text-xs transition-colors ${
                        active
                          ? "bg-zinc-100 dark:bg-zinc-800/80 text-zinc-950 dark:text-zinc-50"
                          : "text-zinc-700 dark:text-zinc-300"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`shrink-0 ${
                            active
                              ? "text-indigo-600 dark:text-indigo-400"
                              : "text-zinc-400 dark:text-zinc-500"
                          }`}
                        >
                          {cmd.icon}
                        </span>
                        <span className="truncate font-medium">{cmd.label}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {cmd.hint && (
                          <span className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500">
                            {cmd.hint}
                          </span>
                        )}
                        {active && <CornerDownLeft className="w-3.5 h-3.5 text-zinc-400" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-2 border-t border-zinc-200 dark:border-zinc-800/80 bg-zinc-50 dark:bg-[#0c0c0f] text-[10px] text-zinc-500 dark:text-zinc-400 font-mono">
          <span>↑↓ navegar · ↵ selecionar</span>
          <span>Ctrl+K / Shift+K</span>
        </div>
      </div>
    </div>
  );
}
