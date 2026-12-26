import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, FileText, Upload, X } from "lucide-react";

import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../../contexts/ToastContext";
import { ApiError, api } from "../../lib/api";
import { formatBytes } from "../../lib/format";
import type { DocumentItem } from "../../types/api";
import { Modal } from "../ui/Modal";

const ACCEPTED_EXTENSIONS = ".pdf,.docx,.md,.markdown";

export function UploadDocumentModal({
  open,
  onClose,
  onUploaded,
}: {
  open: boolean;
  onClose: () => void;
  onUploaded?: (doc: DocumentItem) => void;
}) {
  const { user, departments, isAdmin } = useAuth();
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictDocId, setConflictDocId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFile(null);
      setTitle("");
      setTagsRaw("");
      setError(null);
      setConflictDocId(null);
      setDepartmentId(user?.department_id || departments[0]?.id || "");
    }
  }, [open, user?.department_id, departments]);

  const pickFile = (candidate: File | null) => {
    if (!candidate) return;
    setFile(candidate);
    setError(null);
    setConflictDocId(null);
    if (!title.trim()) {
      setTitle(candidate.name.replace(/\.[^.]+$/, ""));
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) pickFile(dropped);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file) {
      setError("Selecione um arquivo PDF, DOCX ou Markdown.");
      return;
    }
    if (isAdmin && !departmentId) {
      setError("Selecione um departamento de destino.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setConflictDocId(null);

    try {
      const tags = tagsRaw
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const doc = await api.uploadDocument({
        file,
        title: title.trim() || undefined,
        department_id: isAdmin ? departmentId : undefined,
        tags,
      });
      notify("Documento enviado e enfileirado para processamento.", "success");
      onUploaded?.(doc);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const existingId =
          typeof err.body?.existing_document_id === "string"
            ? err.body.existing_document_id
            : null;
        setConflictDocId(existingId);
        setError("Um documento idêntico (mesmo SHA-256) já existe neste departamento.");
      } else {
        setError(err instanceof Error ? err.message : "Falha ao enviar documento.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Enviar documento"
      description="Aceita PDF, DOCX ou Markdown (.md) de até 20 MB. A indexação ocorre de forma assíncrona."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`cursor-pointer rounded-xl border border-dashed p-6 text-center transition-colors ${
            dragging
              ? "border-zinc-900 dark:border-zinc-200 bg-zinc-100/70 dark:bg-surface-elevated"
              : "border-zinc-300 dark:border-white/[0.12] hover:border-zinc-400 dark:hover:border-white/[0.22] bg-zinc-50/70 dark:bg-[#101013]"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_EXTENSIONS}
            className="hidden"
            onChange={(e) => pickFile(e.target.files?.[0] || null)}
          />
          {file ? (
            <div className="flex items-center justify-between gap-3 text-left">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-surface-dark p-2">
                  <FileText className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                    {file.name}
                  </p>
                  <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                    {formatBytes(file.size)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                className="rounded-lg p-1 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                aria-label="Remover arquivo"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1.5">
              <Upload className="w-5 h-5 text-zinc-400" />
              <p className="text-xs font-medium text-zinc-700 dark:text-zinc-200">
                Arraste um arquivo aqui ou clique para selecionar
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                PDF · DOCX · MD (máx. 20 MB)
              </p>
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Título
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Contrato Master de Serviços 2026"
              maxLength={255}
              className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101013] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Tags (separadas por vírgula)
              </label>
              <input
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="contratos, fornecedores, 2026"
                className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101013] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 dark:focus:ring-zinc-600"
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
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p>{error}</p>
              {conflictDocId && (
                <Link
                  to={`/documents/${conflictDocId}`}
                  onClick={onClose}
                  className="inline-flex items-center font-medium underline underline-offset-2 hover:opacity-80"
                >
                  Abrir documento existente →
                </Link>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-white/[0.06]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-200 dark:border-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-surface-elevated transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={submitting || !file}
            className="rounded-lg bg-zinc-900 dark:bg-zinc-100 px-3.5 py-1.5 text-xs font-medium text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-white disabled:opacity-40 transition-colors"
          >
            {submitting ? "Enviando..." : "Enviar documento"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
