import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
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
import { useWorkspace } from "../contexts/WorkspaceContext";
import { api } from "../lib/api";
import { formatDateTime } from "../lib/format";
import type { AlertLogItem, WebhookEndpoint } from "../types/api";

const INPUT_CLASS =
  "w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090b] px-3 py-2 text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400/80 focus:outline-none focus:border-indigo-500/70 focus:ring-2 focus:ring-indigo-500/20 transition-colors";

export function WebhooksPage() {
  const { user, departments, departmentMap, canWrite, isAdmin } = useAuth();
  const { setTopbar } = useWorkspace();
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
  const [showSecret, setShowSecret] = useState(false);
  const [departmentId, setDepartmentId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const openCreateModal = useCallback(() => {
    setName("");
    setUrl("");
    setSecret("");
    setShowSecret(false);
    setFormError(null);
    setDepartmentId(user?.department_id || departments[0]?.id || "");
    setCreateOpen(true);
  }, [departments, user?.department_id]);

  useEffect(() => {
    setTopbar({
      title: "Webhooks & Alertas",
      actions: canWrite ? (
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 px-3.5 py-1.5 text-xs font-medium transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Novo webhook</span>
        </button>
      ) : undefined,
    });
  }, [canWrite, openCreateModal, setTopbar]);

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
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        Integre notificações automáticas de vencimentos a sistemas externos com validação de
        segurança e assinatura digital.
      </p>

      {/* Gestão de endpoints */}
      <section className="space-y-3">
        <div className="flex items-center gap-1.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Endpoints configurados
          </h2>
          <Tooltip content="Apenas URLs públicas HTTP/HTTPS são aceitas; endereços locais e redes privadas são bloqueados automaticamente.">
            <HelpCircle className="w-3.5 h-3.5 text-zinc-400 cursor-help" />
          </Tooltip>
        </div>

        {!canWrite ? (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] p-4 text-xs text-zinc-500 dark:text-zinc-400">
            A gestão de endpoints é restrita a perfis <strong>Editor</strong> e{" "}
            <strong>Admin</strong>. Abaixo você acompanha o histórico de entregas do seu
            departamento.
          </div>
        ) : loadingHooks ? (
          <div className="h-28 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] animate-pulse" />
        ) : webhooks.length === 0 ? (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] p-10 text-center">
            <Webhook className="w-5 h-5 text-zinc-400 mx-auto mb-2" />
            <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Nenhum webhook configurado.
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Cadastre um endpoint para receber avisos automáticos de vencimento.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {webhooks.map((hook) => (
              <article
                key={hook.id}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] hover:border-zinc-300 dark:hover:border-zinc-700 p-4 transition-colors flex flex-col justify-between gap-3.5"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100 truncate">
                      {hook.name}
                    </h3>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {hook.has_secret && (
                        <Badge tone="indigo">
                          <ShieldCheck className="w-3 h-3" /> HMAC ativo
                        </Badge>
                      )}
                      <Badge tone={hook.is_active ? "green" : "neutral"} dot>
                        {hook.is_active ? "Ativo" : "Pausado"}
                      </Badge>
                    </div>
                  </div>
                  <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 break-all">
                    {hook.url}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800/70">
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {departmentMap[hook.department_id]?.name || "Departamento"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(hook)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800/60 transition-colors"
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
            Histórico de envios{" "}
            <span className="font-mono tabular-nums text-zinc-400">({alertsTotal})</span>
          </h2>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800/80 bg-zinc-50/80 dark:bg-[#0c0c0f] text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  <th className="px-4 py-2.5">Data</th>
                  <th className="px-4 py-2.5">Tipo</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">HTTP</th>
                  <th className="px-4 py-2.5">Departamento / Detalhe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
                {loadingAlerts ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-zinc-500">
                      Carregando histórico...
                    </td>
                  </tr>
                ) : alerts.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-10 text-center text-zinc-500 dark:text-zinc-400"
                    >
                      Nenhum alerta enviado até o momento.
                    </td>
                  </tr>
                ) : (
                  alerts.map((log) => (
                    <tr
                      key={log.id}
                      className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors"
                    >
                      <td className="px-4 py-3 font-mono text-[11px] text-zinc-600 dark:text-zinc-300 whitespace-nowrap tabular-nums">
                        {formatDateTime(log.sent_at)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Badge tone={log.event_type === "overdue" ? "red" : "amber"} dot>
                          {log.event_type === "overdue" ? "Vencido" : "Vence em breve"}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Badge tone={toneForAlertStatus(log.status)} dot>
                          {log.status === "sent" ? "Enviado" : "Falha"}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-zinc-600 dark:text-zinc-300 tabular-nums">
                        {log.http_status ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-600 dark:text-zinc-400">
                        <span>
                          {departmentMap[log.department_id]?.name || log.department_id.slice(0, 8)}
                        </span>
                        {log.error_message && (
                          <span className="ml-2 text-rose-600 dark:text-rose-400 font-mono text-[11px]">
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
          <div className="flex items-center justify-between pt-1 text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
            <span>
              Página {alertsPage} de {alertsPages}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={alertsPage <= 1}
                onClick={() => setAlertsPage((p) => p - 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Anterior
              </button>
              <button
                type="button"
                disabled={alertsPage >= alertsPages}
                onClick={() => setAlertsPage((p) => p + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40"
              >
                Próxima <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Novo endpoint de webhook"
        description="Receba notificações JSON assinadas via X-Folio-Signature sempre que prazos entrarem na janela de alerta."
      >
        <form onSubmit={handleCreate} autoComplete="off" className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-200 mb-1">
              Nome
            </label>
            <input
              type="text"
              name="webhook_endpoint_name"
              autoComplete="off"
              required
              minLength={2}
              maxLength={150}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Integração Slack Jurídico"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-200 mb-1">
              URL de destino (HTTP/HTTPS público)
            </label>
            <input
              type="url"
              name="webhook_target_url"
              autoComplete="off"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://hooks.exemplo.com/folio"
              className={`${INPUT_CLASS} font-mono`}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-xs font-medium text-zinc-700 dark:text-zinc-200 mb-1">
                <span>Segredo HMAC (opcional)</span>
                <Tooltip content="Mínimo 8 caracteres. Assina o corpo JSON no cabeçalho X-Folio-Signature.">
                  <HelpCircle className="w-3 h-3 text-zinc-400 cursor-help" />
                </Tooltip>
              </label>
              <div className="relative">
                <input
                  type={showSecret ? "text" : "password"}
                  name="webhook_hmac_secret"
                  autoComplete="new-password"
                  data-lpignore="true"
                  minLength={8}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder="mín. 8 caracteres"
                  className={`${INPUT_CLASS} font-mono pr-8`}
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((prev) => !prev)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors"
                  aria-label={showSecret ? "Ocultar segredo" : "Exibir segredo"}
                >
                  {showSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {isAdmin && (
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-200 mb-1">
                  Departamento
                </label>
                <select
                  name="webhook_department_id"
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  required
                  className={INPUT_CLASS}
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
            <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800/80">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 px-4 py-1.5 text-xs font-medium disabled:opacity-40 transition-colors"
            >
              {submitting ? "Validando..." : "Salvar webhook"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
