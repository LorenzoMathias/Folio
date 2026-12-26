import type {
  DeadlineCategory,
  DeadlineReviewStatus,
  DeadlineUrgency,
  DocumentStatus,
  UserRole,
} from "../types/api";

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDate(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

export function formatDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(dt);
}

export function formatMoney(amountCents: number | null, currency = "BRL"): string | null {
  if (amountCents === null || amountCents === undefined) return null;
  try {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: currency || "BRL",
    }).format(amountCents / 100);
  } catch {
    return `${currency} ${(amountCents / 100).toFixed(2)}`;
  }
}

export function formatDaysRemaining(days: number, completed: boolean): string {
  if (completed) return "Concluído";
  if (days < 0) {
    const abs = Math.abs(days);
    return abs === 1 ? "Atrasado há 1 dia" : `Atrasado há ${abs} dias`;
  }
  if (days === 0) return "Vence hoje";
  if (days === 1) return "Vence amanhã";
  return `Em ${days} dias`;
}

export const DOCUMENT_STATUS_LABEL: Record<DocumentStatus, string> = {
  pending: "Pendente",
  processing: "Processando",
  indexed: "Indexado",
  failed: "Falha",
};

export const DEADLINE_CATEGORY_LABEL: Record<DeadlineCategory, string> = {
  expiration: "Vigência / Vencimento",
  renewal: "Renovação",
  notice: "Aviso Prévio",
  payment: "Pagamento",
  other: "Outro",
};

export const DEADLINE_URGENCY_LABEL: Record<DeadlineUrgency, string> = {
  overdue: "Vencido",
  due_soon: "Vence em breve",
  on_track: "Em dia",
  completed: "Concluído",
};

export const REVIEW_STATUS_LABEL: Record<DeadlineReviewStatus, string> = {
  pending_review: "Pendente revisão",
  confirmed: "Confirmado",
  dismissed: "Descartado",
};

export const ROLE_LABEL: Record<UserRole, string> = {
  admin: "Admin",
  editor: "Editor",
  viewer: "Leitor",
};
