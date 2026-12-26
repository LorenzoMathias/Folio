export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  fullWidth = false,
  className = "",
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (next: T) => void;
  fullWidth?: boolean;
  className?: string;
}) {
  const containerLayout = fullWidth
    ? "grid grid-flow-col auto-cols-fr w-full"
    : "inline-flex flex-wrap items-center";

  return (
    <div
      role="tablist"
      className={`${containerLayout} gap-0.5 rounded-lg border border-zinc-200 dark:border-zinc-800/80 bg-zinc-100/80 dark:bg-[#111114] p-0.5 ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-all ${
              fullWidth ? "w-full" : ""
            } ${
              active
                ? "bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-sm ring-1 ring-zinc-200/80 dark:ring-zinc-700/80"
                : "text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-100"
            }`}
          >
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  active
                    ? "text-zinc-600 dark:text-zinc-200"
                    : "text-zinc-500 dark:text-zinc-400"
                }`}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
