import type { ReactNode } from "react";

export type BadgeTone = "green" | "blue" | "amber" | "red" | "neutral";

const TONE_CLASSES: Record<BadgeTone, string> = {
  green:
    "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
  blue: "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/25",
  amber: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25",
  red: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25",
  neutral:
    "bg-zinc-100 dark:bg-white/[0.05] text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-white/[0.08]",
};

export function Badge({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium tracking-tight whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function toneForDocumentStatus(status: string): BadgeTone {
  switch (status) {
    case "indexed":
      return "green";
    case "processing":
      return "blue";
    case "pending":
      return "amber";
    case "failed":
      return "red";
    default:
      return "neutral";
  }
}

export function toneForUrgency(urgency: string): BadgeTone {
  switch (urgency) {
    case "on_track":
      return "green";
    case "due_soon":
      return "amber";
    case "overdue":
      return "red";
    case "completed":
      return "neutral";
    default:
      return "neutral";
  }
}

export function toneForReviewStatus(status: string): BadgeTone {
  switch (status) {
    case "confirmed":
      return "green";
    case "pending_review":
      return "amber";
    case "dismissed":
      return "neutral";
    default:
      return "neutral";
  }
}

export function toneForAlertStatus(status: string): BadgeTone {
  return status === "sent" ? "green" : "red";
}
