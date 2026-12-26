import type {
  AlertCheckResponse,
  AlertEventType,
  AlertLogItem,
  AlertStatus,
  DeadlineCategory,
  DeadlineCreatePayload,
  DeadlineItem,
  DeadlineReviewStatus,
  DeadlineSummary,
  DeadlineUpdatePayload,
  DeadlineUrgency,
  Department,
  DocumentChunk,
  DocumentItem,
  DocumentStatus,
  DownloadURLResponse,
  PaginatedResponse,
  SearchMode,
  SearchResponse,
  TokenResponse,
  User,
  WebhookCreatePayload,
  WebhookEndpoint,
  WebhookUpdatePayload,
} from "../types/api";

const TOKEN_STORAGE_KEY = "folio_access_token";

export const API_BASE_URL = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(
  /\/+$/,
  "",
);

export interface ApiErrorBody {
  detail?: string | Array<{ msg?: string; loc?: Array<string | number> }>;
  existing_document_id?: string;
  existing_department_id?: string;
  [key: string]: unknown;
}

export type ApiErrorKind = "http" | "network" | "timeout";

export class ApiError extends Error {
  status: number;
  kind: ApiErrorKind;
  body: ApiErrorBody | null;

  constructor(
    status: number,
    message: string,
    body: ApiErrorBody | null = null,
    kind: ApiErrorKind = "http",
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.kind = kind;
    this.body = body;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

function extractErrorMessage(status: number, body: ApiErrorBody | null): string {
  if (body?.detail) {
    if (typeof body.detail === "string") {
      return body.detail;
    }
    if (Array.isArray(body.detail) && body.detail.length > 0) {
      return body.detail.map((item) => item.msg || "Dados inválidos").join("; ");
    }
  }
  return `Erro HTTP ${status}`;
}

function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      sp.set(key, String(value));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

const DEFAULT_TIMEOUT_MS = 30_000;
const SEARCH_TIMEOUT_MS = 90_000;

async function request<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    formData?: FormData;
    auth?: boolean;
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const {
    method = "GET",
    body,
    formData,
    auth = true,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = options;
  const headers: Record<string, string> = {};

  if (auth) {
    const token = getStoredToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let fetchBody: BodyInit | undefined;
  if (formData) {
    fetchBody = formData;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    fetchBody = JSON.stringify(body);
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: fetchBody,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError(
        0,
        "A requisição demorou mais do que o esperado. Tente novamente em instantes.",
        null,
        "timeout",
      );
    }
    throw new ApiError(
      0,
      "Não foi possível conectar à API. Verifique se o servidor está ativo.",
      null,
      "network",
    );
  } finally {
    window.clearTimeout(timeoutId);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  let parsed: ApiErrorBody | null = null;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      parsed = (await response.json()) as ApiErrorBody;
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && auth && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw new ApiError(response.status, extractErrorMessage(response.status, parsed), parsed, "http");
  }

  return parsed as T;
}

export const api = {
  // Auth
  login(email: string, password: string): Promise<TokenResponse> {
    return request<TokenResponse>("/api/v1/auth/login", {
      method: "POST",
      body: { email, password },
      auth: false,
    });
  },
  register(payload: {
    name: string;
    email: string;
    password: string;
    department_id?: string | null;
  }): Promise<User> {
    return request<User>("/api/v1/auth/register", {
      method: "POST",
      body: payload,
      auth: false,
    });
  },
  me(): Promise<User> {
    return request<User>("/api/v1/auth/me");
  },

  // Departments
  listDepartments(): Promise<Department[]> {
    return request<Department[]>("/api/v1/departments");
  },

  // Documents
  listDocuments(params: {
    page?: number;
    page_size?: number;
    status?: DocumentStatus;
    department_id?: string;
    tag?: string;
    q?: string;
  }): Promise<PaginatedResponse<DocumentItem>> {
    return request<PaginatedResponse<DocumentItem>>(`/api/v1/documents${buildQuery(params)}`);
  },
  getDocument(documentId: string): Promise<DocumentItem> {
    return request<DocumentItem>(`/api/v1/documents/${documentId}`);
  },
  uploadDocument(payload: {
    file: File;
    title?: string;
    department_id?: string;
    tags?: string[];
  }): Promise<DocumentItem> {
    const fd = new FormData();
    fd.append("file", payload.file);
    if (payload.title?.trim()) {
      fd.append("title", payload.title.trim());
    }
    if (payload.department_id) {
      fd.append("department_id", payload.department_id);
    }
    if (payload.tags && payload.tags.length > 0) {
      fd.append("tags", payload.tags.join(","));
    }
    return request<DocumentItem>("/api/v1/documents", {
      method: "POST",
      formData: fd,
    });
  },
  getDownloadUrl(documentId: string): Promise<DownloadURLResponse> {
    return request<DownloadURLResponse>(`/api/v1/documents/${documentId}/download`);
  },
  reprocessDocument(documentId: string): Promise<DocumentItem> {
    return request<DocumentItem>(`/api/v1/documents/${documentId}/reprocess`, {
      method: "POST",
    });
  },
  deleteDocument(documentId: string): Promise<void> {
    return request<void>(`/api/v1/documents/${documentId}`, {
      method: "DELETE",
    });
  },
  listDocumentChunks(
    documentId: string,
    params: { page?: number; page_size?: number } = {},
  ): Promise<PaginatedResponse<DocumentChunk>> {
    return request<PaginatedResponse<DocumentChunk>>(
      `/api/v1/documents/${documentId}/chunks${buildQuery(params)}`,
    );
  },

  // Search
  search(payload: {
    q: string;
    mode?: SearchMode;
    department_id?: string | null;
    document_id?: string | null;
    limit?: number;
  }): Promise<SearchResponse> {
    return request<SearchResponse>("/api/v1/search", {
      method: "POST",
      timeoutMs: SEARCH_TIMEOUT_MS,
      body: {
        q: payload.q,
        mode: payload.mode ?? "hybrid",
        department_id: payload.department_id || null,
        document_id: payload.document_id || null,
        limit: payload.limit ?? 20,
      },
    });
  },

  // Deadlines
  listDeadlines(params: {
    page?: number;
    page_size?: number;
    document_id?: string;
    department_id?: string;
    category?: DeadlineCategory;
    review_status?: DeadlineReviewStatus;
    urgency?: DeadlineUrgency;
  }): Promise<PaginatedResponse<DeadlineItem>> {
    return request<PaginatedResponse<DeadlineItem>>(`/api/v1/deadlines${buildQuery(params)}`);
  },
  getDeadlinesSummary(departmentId?: string): Promise<DeadlineSummary> {
    return request<DeadlineSummary>(
      `/api/v1/deadlines/summary${buildQuery({ department_id: departmentId })}`,
    );
  },
  createDeadline(documentId: string, payload: DeadlineCreatePayload): Promise<DeadlineItem> {
    return request<DeadlineItem>(`/api/v1/documents/${documentId}/deadlines`, {
      method: "POST",
      body: payload,
    });
  },
  updateDeadline(deadlineId: string, payload: DeadlineUpdatePayload): Promise<DeadlineItem> {
    return request<DeadlineItem>(`/api/v1/deadlines/${deadlineId}`, {
      method: "PATCH",
      body: payload,
    });
  },
  deleteDeadline(deadlineId: string): Promise<void> {
    return request<void>(`/api/v1/deadlines/${deadlineId}`, {
      method: "DELETE",
    });
  },
  checkAlertsNow(): Promise<AlertCheckResponse> {
    return request<AlertCheckResponse>("/api/v1/deadlines/check-alerts", {
      method: "POST",
    });
  },

  // Webhooks
  listWebhooks(departmentId?: string): Promise<WebhookEndpoint[]> {
    return request<WebhookEndpoint[]>(
      `/api/v1/webhooks${buildQuery({ department_id: departmentId })}`,
    );
  },
  createWebhook(payload: WebhookCreatePayload): Promise<WebhookEndpoint> {
    return request<WebhookEndpoint>("/api/v1/webhooks", {
      method: "POST",
      body: payload,
    });
  },
  updateWebhook(webhookId: string, payload: WebhookUpdatePayload): Promise<WebhookEndpoint> {
    return request<WebhookEndpoint>(`/api/v1/webhooks/${webhookId}`, {
      method: "PATCH",
      body: payload,
    });
  },
  deleteWebhook(webhookId: string): Promise<void> {
    return request<void>(`/api/v1/webhooks/${webhookId}`, {
      method: "DELETE",
    });
  },

  // Alerts
  listAlerts(params: {
    page?: number;
    page_size?: number;
    deadline_id?: string;
    webhook_endpoint_id?: string;
    department_id?: string;
    event_type?: AlertEventType;
    status?: AlertStatus;
  }): Promise<PaginatedResponse<AlertLogItem>> {
    return request<PaginatedResponse<AlertLogItem>>(`/api/v1/alerts${buildQuery(params)}`);
  },
};
