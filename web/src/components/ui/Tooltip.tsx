import type { ReactNode } from "react";

/** Tooltip de ajuda minimalista que abre exclusivamente no hover. */
export function Tooltip({
  content,
  children,
  position = "top",
}: {
  content: string;
  children: ReactNode;
  position?: "top" | "bottom";
}) {
  const posClasses =
    position === "bottom"
      ? "top-full mt-2 left-1/2 -translate-x-1/2"
      : "bottom-full mb-2 left-1/2 -translate-x-1/2";

  return (
    <span className="relative inline-flex items-center group">
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none absolute z-40 w-max max-w-[240px] rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-900 dark:bg-surface-elevated px-2.5 py-1.5 text-[11px] leading-snug text-zinc-100 shadow-lg opacity-0 transition-opacity duration-150 group-hover:opacity-100 ${posClasses}`}
      >
        {content}
      </span>
    </span>
  );
}
