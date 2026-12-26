import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { AlertTriangle, Bell, CalendarClock, Moon, Search, Sun } from "lucide-react";

import { FolioLogo } from "../components/ui/FolioLogo";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";
import { useToast } from "../contexts/ToastContext";

type AuthTab = "login" | "register";

const INPUT_CLASS =
  "w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090b] px-3 py-2 text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400/80 focus:outline-none focus:border-indigo-500/70 focus:ring-2 focus:ring-indigo-500/20 transition-colors";

const FEATURES = [
  {
    icon: Search,
    title: "Busca inteligente por página",
    description:
      "Encontre cláusulas, multas e obrigações por significado ou termo exato com indicação da página de origem.",
  },
  {
    icon: CalendarClock,
    title: "Prazos extraídos com revisão humana",
    description:
      "Vigências, renovações automáticas, avisos prévios e valores identificados para confirmação rápida pela equipe.",
  },
  {
    icon: Bell,
    title: "Alertas automáticos por departamento",
    description:
      "Notificações de vencimento via webhooks assinados e controle de acesso isolado por área.",
  },
];

export function LoginPage() {
  const { user, login, register } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { notify } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState<AuthTab>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (user) {
    const redirectTo = (location.state as { from?: string } | null)?.from || "/";
    return <Navigate to={redirectTo} replace />;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (mode === "login") {
        await login(email.trim(), password);
        notify("Sessão iniciada.", "success");
      } else {
        await register(name.trim(), email.trim(), password);
        notify("Conta criada com perfil Leitor.", "success");
      }
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha na autenticação.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#fafafa] dark:bg-[#09090b]">
      {/* Coluna esquerda: identidade e proposta de valor */}
      <section className="hidden lg:flex lg:col-span-6 xl:col-span-7 relative flex-col justify-between p-12 bg-[#0c0c0f] text-zinc-50 border-r border-zinc-800/80 overflow-hidden">
        <div
          className="pointer-events-none absolute -top-32 -left-32 w-[520px] h-[520px] rounded-full opacity-30"
          style={{
            background: "radial-gradient(circle, rgba(99,102,241,0.32) 0%, rgba(12,12,15,0) 70%)",
          }}
        />

        <div className="relative z-10 flex items-center gap-3.5">
          <div className="rounded-xl p-0.5 ring-1 ring-white/15 bg-white/[0.04] shadow-lg shadow-indigo-500/15">
            <FolioLogo className="w-10 h-10" />
          </div>
          <div className="leading-none">
            <span className="block text-xl font-semibold tracking-tight text-white">Folio</span>
            <span className="block mt-1 text-xs font-medium text-zinc-300 tracking-wide">
              Docs &amp; Contracts
            </span>
          </div>
        </div>

        <div className="relative z-10 max-w-lg space-y-8">
          <div className="space-y-3">
            <h1 className="text-3xl font-semibold tracking-tight text-white leading-[1.15]">
              Inteligência documental e gestão de contratos em um só lugar.
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Organize contratos por departamento, localize cláusulas críticas em segundos e
              acompanhe vencimentos antes que virem risco operacional.
            </p>
          </div>

          <div className="space-y-4">
            {FEATURES.map(({ icon: Icon, title, description }) => (
              <div key={title} className="flex items-start gap-3.5">
                <div className="mt-0.5 rounded-lg border border-zinc-800 bg-[#111114] p-2 text-indigo-400 shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-xs font-semibold text-zinc-100">{title}</h2>
                  <p className="mt-0.5 text-xs text-zinc-400 leading-relaxed">{description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="relative z-10 text-xs text-zinc-500">
          Folio · Repositório contratual, busca inteligente e gestão de vencimentos
        </p>
      </section>

      {/* Coluna direita: formulário centralizado */}
      <section className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between p-6 sm:p-10">
        <div className="flex items-center justify-between lg:justify-end">
          <div className="flex lg:hidden items-center gap-2.5">
            <FolioLogo className="w-8 h-8" />
            <div className="leading-none">
              <span className="block text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                Folio
              </span>
              <span className="block mt-0.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Docs &amp; Contracts
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Alternar para tema claro" : "Alternar para tema escuro"}
            title={theme === "dark" ? "Alternar para tema claro" : "Alternar para tema escuro"}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <div className="w-full max-w-[380px] mx-auto my-10">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#111114] p-6 sm:p-7 shadow-sm">
            <h2 className="text-center text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 mb-5">
              {mode === "login" ? "Entrar no Folio" : "Criar sua conta"}
            </h2>

            <SegmentedControl
              fullWidth
              className="mb-5"
              value={mode}
              onChange={(next) => {
                setMode(next);
                setPassword("");
                setError(null);
              }}
              options={[
                { value: "login", label: "Entrar" },
                { value: "register", label: "Cadastrar" },
              ]}
            />

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "register" && (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-200 mb-1">
                    Nome completo
                  </label>
                  <input
                    type="text"
                    name="name"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex.: Marina Costa"
                    autoComplete="name"
                    className={INPUT_CLASS}
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-200 mb-1">
                  E-mail
                </label>
                <input
                  key={`email-${mode}`}
                  type="email"
                  name={mode === "login" ? "email" : "register_email"}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nome@empresa.com"
                  autoComplete={mode === "login" ? "username" : "email"}
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-200 mb-1">
                  Senha
                </label>
                <input
                  key={`password-${mode}`}
                  type="password"
                  name={mode === "login" ? "password" : "new_password"}
                  required
                  minLength={mode === "register" ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === "register" ? "Mínimo 8 caracteres" : "••••••••"}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  className={INPUT_CLASS}
                />
              </div>

              {error && (
                <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 py-2.5 text-xs font-semibold disabled:opacity-40 transition-colors"
              >
                {submitting
                  ? "Autenticando..."
                  : mode === "login"
                    ? "Entrar"
                    : "Criar conta e entrar"}
              </button>
            </form>

            {mode === "login" && import.meta.env.DEV && (
              <div className="mt-5 pt-4 border-t border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                <div className="font-mono leading-relaxed">
                  <div>admin@folio.local</div>
                  <div>ChangeMe123!</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEmail("admin@folio.local");
                    setPassword("ChangeMe123!");
                  }}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800/60 transition-colors shrink-0"
                >
                  Preencher dev
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="text-center lg:text-right text-[11px] text-zinc-400 dark:text-zinc-500">
          Acesso protegido por autenticação e escopo por departamento
        </div>
      </section>
    </div>
  );
}
