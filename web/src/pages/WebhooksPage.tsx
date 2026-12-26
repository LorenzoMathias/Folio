import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  Webhook,
} from "lucide-react";

import { Badge, toneForAlertStatus } from "../components/ui/Badge";
import { Modal } from "../components/ui/Modal";
import { Tooltip } from "../components/ui/Tooltip";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { api } from "../lib/api";
import { formatDateTime } from "../lib/format";
import type { AlertLogItem, WebhookEndpoint } from "../types/api";

export function WebhooksPage() {
  const { user, departments, departmentMap, canWrite, isAdmin } = useAuth();
  const { notify } = useToast();

  const [webhooks, setWebhooks] = useState<WebhookEndpoint[]>([]);
  const [loadingHooks, setLoadingHooks] = useState(canWrite);

  const [alerts, setAlerts] = useState<AlertLogItem[]>([]);
  const [alertsPage, setAlertsPage] = useState(1);
  const [alertsPages, setAlertsPages] = useState(0);
  const [alertsTotal, setAlertsTotal] = useState(0);
  const [loadingAlerts, setLoadingAlerts] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadWebhooks = useCallback(async () => {
    if (!canWrite) {
      setLoadingHooks(false);
      return;
    }
    setLoadingHooks(true);
    try {
      const list = await api.listWebhooks();
      setWebhooks(list);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao carregar webhooks.", "error");
    } finally {
      setLoadingHooks(false);
    }
  }, [canWrite, notify]);

  const loadAlerts = useCallback(async () => {
    setLoadingAlerts(true);
    try {
      const res = await api.listAlerts({ page: alertsPage, page_size: 15 });
      setAlerts(res.items);
      setAlertsTotal(res.total);
      setAlertsPages(res.pages);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao carregar histórico de alertas.", "error");
    } finally {
      setLoadingAlerts(false);
    }
  }, [alertsPage, notify]);

  useEffect(() => {
    void loadWebhooks();
  }, [loadWebhooks]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  const openCreateModal = () => {
    setName("");
    setUrl("");
    setSecret("");
    setFormError(null);
    setDepartmentId(user?.department_id || departments[0]?.id || "");
    setCreateOpen(true);
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      await api.createWebhook({
        name: name.trim(),
        url: url.trim(),
        secret: secret.trim() || null,
        department_id: isAdmin ? departmentId : undefined,
        is_active: true,
      });
      notify("Endpoint de webhook criado.", "success");
      setCreateOpen(false);
      void loadWebhooks();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Falha ao criar webhook.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (hook: WebhookEndpoint) => {
    try {
      const updated = await api.updateWebhook(hook.id, { is_active: !hook.is_active });
      setWebhooks((prev) => prev.map((w) => (w.id === hook.id ? updated : w)));
      notify(updated.is_active ? "Webhook ativado." : "Webhook pausado.", "info");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao atualizar webhook.", "error");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteWebhook(id);
      setWebhooks((prev) => prev.filter((w) => w.id !== id));
      notify("Webhook removido.", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao excluir webhook.", "error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Webhooks & Alertas
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Endpoints HTTP com proteção anti-SSRF, assinatura HMAC-SHA256 e histórico de entregas.
          </p>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 px-3.5 py-2 text-xs font-medium text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-white transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Novo webhook</span>
          </button>
        )}
      </div>

      {/* Gestão de endpoints */}
      <section className="space-y-3">
        <div className="flex items-center gap-1.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Endpoints configurados
          </h2>
          <Tooltip content="URLs são validadas contra SSRF (apenas HTTP/HTTPS públicos, bloqueando IPs privados e localhost).">
            <HelpCircle className="w-3.5 h-3.5 text-zinc-400 cursor-help" />
          </Tooltip>
        </div>

        {!canWrite ? (
          <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark p-4 text-xs text-zinc-500 dark:text-zinc-400">
            A configuração de webhooks é restrita a usuários com papel <strong>Editor</strong> ou{" "}
            <strong>Admin</strong>. Abaixo você pode acompanhar o histórico de alertas do seu
            departamento.
          </div>
        ) : loadingHooks ? (
          <div className="h-24 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark animate-pulse" />
        ) : webhooks.length === 0 ? (
          <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark p-8 text-center">
            <Webhook className="w-5 h-5 text-zinc-400 mx-auto mb-2" />
            <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Nenhum webhook configurado.
            </p>
            <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
              Cadastre um endpoint para receber notificações de prazos vencendo ou vencidos.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {webhooks.map((hook) => (
              <article
                key={hook.id}
                className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {hook.name}
                    </h3>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {hook.has_secret && (
                        <Badge tone="blue">
                          <ShieldCheck className="w-3 h-3" /> HMAC ativo
                        </Badge>
                      )}
                      <Badge tone={hook.is_active ? "green" : "neutral"}>
                        {hook.is_active ? "Ativo" : "Pausado"}
                      </Badge>
                    </div>
                  </div>
                  <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 break-all">
                    {hook.url}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-white/[0.05]">
                  <span className="text-[11px] font-mono text-zinc-400">
                    {departmentMap[hook.department_id]?.name || "Departamento"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(hook)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-surface-elevated transition-colors"
                    >
                      {hook.is_active ? (
                        <>
                          <Pause className="w-3 h-3" /> Pausar
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3" /> Ativar
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(hook.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/20 px-2 py-1 text-[11px] text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
                      aria-label="Excluir webhook"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Histórico paginado de envios */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Histórico de envios ({alertsTotal})
          </h2>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-white/[0.06] bg-zinc-50/70 dark:bg-[#101013] text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                  <th className="px-4 py-2.5 font-medium">Data</th>
                  <th className="px-4 py-2.5 font-medium">Evento</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">HTTP</th>
                  <th className="px-4 py-2.5 font-medium">Departamento / Detalhe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/70 dark:divide-white/[0.05]">
                {loadingAlerts ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-zinc-500">
                      Carregando histórico...
                    </td>
                  </tr>
                ) : alerts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-zinc-500 dark:text-zinc-400">
                      Nenhum alerta enviado até o momento.
                    </td>
                  </tr>
                ) : (
                  alerts.map((log) => (
                    <tr
                      key={log.id}
                      className="hover:bg-zinc-50/70 dark:hover:bg-surface-elevated/60 transition-colors"
                    >
                      <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                        {formatDateTime(log.sent_at)}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={log.event_type === "overdue" ? "red" : "amber"}>
                          {log.event_type}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={toneForAlertStatus(log.status)}>{log.status}</Badge>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                        {log.http_status ?? "—"}
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                        <span className="font-mono">
                          {departmentMap[log.department_id]?.name || log.department_id.slice(0, 8)}
                        </span>
                        {log.error_message && (
                          <span className="ml-2 text-rose-600 dark:text-rose-400 font-mono">
                            · {log.error_message}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {alertsPages > 1 && (
          <div className="flex items-center justify-between pt-1 text-xs text-zinc-500 dark:text-zinc-400 font-mono">
            <span>
              Página {alertsPage} de {alertsPages}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={alertsPage <= 1}
                onClick={() => setAlertsPage((p) => p - 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-white/[0.08] px-2.5 py-1 hover:bg-zinc-100 dark:hover:bg-surface-elevated disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Anterior
              </button>
              <button
                type="button"
                disabled={alertsPage >= alertsPages}
                onClick={() => setAlertsPage((p) => p + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-white/[0.08] px-2.5 py-1 hover:bg-zinc-100 dark:hover:bg-surface-elevated disabled:opacity-40"
              >
                Próxima <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Modal de criação de webhook */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Novo endpoint de webhook"
        description="Receba payloads JSON assinados via X-Folio-Signature (HMAC-SHA256) sempre que prazos entrarem em alerta."
      >
        <form onSubmit={handleCreate} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Nome
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={150}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Integração Slack Jurídico"
              className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101013] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              URL de destino (HTTP/HTTPS público)
            </label>
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://hooks.exemplo.com/folio"
              className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101013] px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                <span>Segredo HMAC (opcional)</span>
                <Tooltip content="Mínimo 8 caracteres. Gera o cabeçalho X-Folio-Signature: sha256=...">
                  <HelpCircle className="w-3 h-3 text-zinc-400 cursor-help" />
                </Tooltip>
              </label>
              <input
                type="password"
                minLength={8}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder="mín. 8 caracteres"
                className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101013] px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
              />
            </div>

            {isAdmin && (
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Departamento
                </label>
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  required
                  className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101013] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
                >
                  {departments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {formError && (
            <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-zinc-200 dark:border-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-zinc-900 dark:bg-zinc-100 px-3.5 py-1.5 text-xs font-medium text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-white disabled:opacity-40"
            >
              {submitting ? "Validando..." : "Salvar webhook"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
