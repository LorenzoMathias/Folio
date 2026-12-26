import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { api } from "../lib/api";
import type { DeadlineSummary } from "../types/api";

export interface TopbarConfig {
  title: string;
  breadcrumb?: { label: string; to: string };
  actions?: ReactNode;
}

interface WorkspaceContextValue {
  topbar: TopbarConfig;
  setTopbar: (config: TopbarConfig) => void;
  summary: DeadlineSummary | null;
  refreshSummary: () => Promise<void>;
  openUploadModal: () => void;
  openDeadlineModal: () => void;
  dataVersion: number;
  bumpDataVersion: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({
  children,
  onOpenUpload,
  onOpenDeadline,
}: {
  children: ReactNode;
  onOpenUpload: () => void;
  onOpenDeadline: () => void;
}) {
  const [topbar, setTopbarState] = useState<TopbarConfig>({ title: "Visão Geral" });
  const [summary, setSummary] = useState<DeadlineSummary | null>(null);
  const [dataVersion, setDataVersion] = useState(0);

  const setTopbar = useCallback((config: TopbarConfig) => {
    setTopbarState(config);
  }, []);

  const refreshSummary = useCallback(async () => {
    try {
      const res = await api.getDeadlinesSummary();
      setSummary(res);
    } catch {
      // ignore transient errors in sidebar indicator
    }
  }, []);

  const bumpDataVersion = useCallback(() => {
    setDataVersion((v) => v + 1);
    void refreshSummary();
  }, [refreshSummary]);

  useEffect(() => {
    void refreshSummary();
  }, [refreshSummary]);

  return (
    <WorkspaceContext.Provider
      value={{
        topbar,
        setTopbar,
        summary,
        refreshSummary,
        openUploadModal: onOpenUpload,
        openDeadlineModal: onOpenDeadline,
        dataVersion,
        bumpDataVersion,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return ctx;
}
