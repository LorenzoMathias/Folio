import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { AlertTriangle, Moon, Sun } from "lucide-react";

import { SegmentedControl } from "../components/ui/SegmentedControl";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";
import { useToast } from "../contexts/ToastContext";

type AuthTab = "login" | "register";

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
    const redirectTo =
      (location.state as { from?: string } | null)?.from || "/";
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
    <div className="min-h-screen bg-canvas-light dark:bg-canvas-dark folio-hatch">
      <div className="max-w-5xl mx-auto min-h-screen bg-canvas-light dark:bg-canvas-dark border-x border-zinc-200 dark:border-white/[0.06] flex flex-col justify-between px-4 sm:px-6 py-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 dark:border-white/[0.12] bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 font-mono text-xs font-bold">
              F
            </span>
            <span className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Folio
            </span>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-surface-elevated transition-colors"
            aria-label="Alternar tema"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <div className="w-full max-w-sm mx-auto my-12">
          <div className="rounded-2xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark p-6 shadow-sm">
            <div className="mb-5">
              <h1 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                {mode === "login" ? "Acessar Folio" : "Criar conta"}
              </h1>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Inteligência documental, busca híbrida e gestão de vencimentos.
              </p>
            </div>

            <SegmentedControl
              className="w-full justify-center mb-5"
              value={mode}
              onChange={(next) => {
                setMode(next);
                setError(null);
              }}
              options={[
                { value: "login", label: "Entrar" },
                { value: "register", label: "Cadastrar" },
              ]}
            />

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {mode === "register" && (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Nome
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Seu nome completo"
                    className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#101013] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  E-mail
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@folio.local"
                  autoComplete="email"
                  className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#101013] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Senha
                </label>
                <input
                  type="password"
                  required
                  minLength={mode === "register" ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#101013] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
                />
              </div>

              {error && (
                <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-zinc-900 dark:bg-zinc-100 py-2 text-xs font-medium text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-white disabled:opacity-40 transition-colors"
              >
                {submitting
                  ? "Processando..."
                  : mode === "login"
                    ? "Entrar"
                    : "Criar conta e entrar"}
              </button>
            </form>

            {mode === "login" && import.meta.env.DEV && (
              <div className="mt-4 pt-3.5 border-t border-zinc-200 dark:border-white/[0.06] flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                <div className="font-mono leading-relaxed">
                  <div>Seed dev: admin@folio.local</div>
                  <div>Senha: ChangeMe123!</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEmail("admin@folio.local");
                    setPassword("ChangeMe123!");
                  }}
                  className="rounded-lg border border-zinc-200 dark:border-white/[0.08] px-2 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-surface-elevated shrink-0"
                >
                  Preencher
                </button>
              </div>
            )}
          </div>
        </div>

        <p className="text-center text-[11px] font-mono text-zinc-400 dark:text-zinc-500">
          Folio · PostgreSQL 16 + pgvector + ARQ + MinIO
        </p>
      </div>
    </div>
  );
}
