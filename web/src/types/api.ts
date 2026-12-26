export type UserRole = "admin" | "editor" | "viewer";

export type DocumentStatus = "pending" | "processing" | "indexed" | "failed";

export type SearchMode = "hybrid" | "fulltext" | "semantic";
export type MatchedBy = "fulltext" | "semantic";

export type DeadlineCategory = "expiration" | "renewal" | "notice" | "payment" | "other";
export type DeadlineSource = "extracted" | "manual";
export type DeadlineReviewStatus = "pending_review" | "confirmed" | "dismissed";
export type DeadlineUrgency = "overdue" | "due_soon" | "on_track" | "completed";

export type AlertEventType = "due_soon" | "overdue";
export type AlertStatus = "sent" | "failed";

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  department_id: string | null;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

export interface Department {
  id: string;
  name: string;
  slug: string;
  created_at: string;
}

export interface DocumentItem {
  id: string;
  title: string;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  sha256_hash: string;
  storage_key: string;
  version: number;
  status: DocumentStatus;
  page_count: number | null;
  chunk_count: number | null;
  processing_ms: number | null;
  error_message: string | null;
  department_id: string;
  uploaded_by: string;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface DownloadURLResponse {
  url: string;
  expires_in: number;
  expires_at: string;
  filename: string;
  content_type: string;
}

export interface DocumentChunk {
  id: string;
  document_id: string;
  chunk_index: number;
  page_number: number;
  content: string;
  created_at: string;
}

export interface SearchResultItem {
  document_id: string;
  document_title: string;
  department_id: string;
  page_number: number;
  chunk_index: number;
  content: string;
  score: number;
  matched_by: MatchedBy[];
}

export interface SearchResponse {
  query: string;
  mode: SearchMode;
  total: number;
  items: SearchResultItem[];
}

export interface DeadlineItem {
  id: string;
  document_id: string;
  document_title: string | null;
  department_id: string;
  title: string;
  category: DeadlineCategory;
  due_date: string;
  notify_days_before: number;
  amount_cents: number | null;
  currency: string;
  source: DeadlineSource;
  review_status: DeadlineReviewStatus;
  source_page: number | null;
  source_excerpt: string | null;
  last_notified_at: string | null;
  completed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  urgency: DeadlineUrgency;
  days_remaining: number;
}

export interface DeadlineSummary {
  overdue: number;
  due_soon: number;
  on_track: number;
  completed: number;
  pending_review: number;
  total: number;
}

export interface DeadlineCreatePayload {
  title: string;
  category: DeadlineCategory;
  due_date: string;
  notify_days_before?: number;
  amount_cents?: number | null;
  currency?: string;
  source_page?: number | null;
  source_excerpt?: string | null;
}

export interface DeadlineUpdatePayload {
  title?: string;
  category?: DeadlineCategory;
  due_date?: string;
  notify_days_before?: number;
  amount_cents?: number | null;
  currency?: string;
  review_status?: DeadlineReviewStatus;
  completed_at?: string | null;
}

export interface WebhookEndpoint {
  id: string;
  department_id: string;
  name: string;
  url: string;
  has_secret: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface WebhookCreatePayload {
  name: string;
  url: string;
  department_id?: string | null;
  secret?: string | null;
  is_active?: boolean;
}

export interface WebhookUpdatePayload {
  name?: string;
  url?: string;
  secret?: string | null;
  is_active?: boolean;
}

export interface AlertLogItem {
  id: string;
  deadline_id: string;
  webhook_endpoint_id: string;
  department_id: string;
  event_type: AlertEventType;
  status: AlertStatus;
  http_status: number | null;
  error_message: string | null;
  payload: Record<string, unknown>;
  sent_at: string;
}

export interface AlertCheckResponse {
  checked_deadlines: number;
  alerts_sent: number;
  alerts_failed: number;
  skipped_no_webhooks: number;
}
