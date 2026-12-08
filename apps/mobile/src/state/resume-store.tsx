import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  cloneResumeWithNewId,
  createId,
  createSampleResume,
  normalizeImportedResume,
} from "@/core/resume";
import type { ResumeData } from "@/core/types";
import { STORAGE_KEYS, readJson, writeJson } from "./storage";

interface ResumeStoreState {
  resumes: ResumeData[];
  selectedId: string | null;
}

interface UndoSnapshot extends ResumeStoreState {
  label: string;
}

interface ResumeContextValue {
  resumes: ResumeData[];
  selectedId: string | null;
  selected: ResumeData | null;
  ready: boolean;
  undoLabel: string | null;
  importResume: (raw: unknown) => ResumeData;
  addSampleResume: () => ResumeData;
  select: (id: string | null) => void;
  remove: (id: string) => void;
  applyDraftResult: (updated: ResumeData, mode: "current" | "copy") => ResumeData;
  undo: () => void;
}

const ResumeContext = createContext<ResumeContextValue | null>(null);
const EMPTY_STORE: ResumeStoreState = { resumes: [], selectedId: null };

export function ResumeProvider({ children }: { children: React.ReactNode }) {
  const [store, setStore] = useState<ResumeStoreState>(EMPTY_STORE);
  const [ready, setReady] = useState(false);
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null);
  const hydrated = useRef(false);
  const storeRef = useRef(store);

  useEffect(() => {
    storeRef.current = store;
  }, [store]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const stored = await readJson<ResumeStoreState>(STORAGE_KEYS.resumes, EMPTY_STORE);
      if (!active) return;
      setStore({
        resumes: Array.isArray(stored.resumes) ? stored.resumes : [],
        selectedId: stored.selectedId ?? null,
      });
      hydrated.current = true;
      setReady(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated.current) return;
    void writeJson(STORAGE_KEYS.resumes, store);
  }, [store]);

  const importResume = useCallback((raw: unknown) => {
    const normalized = normalizeImportedResume(raw, new Date().toISOString());
    let result = normalized;
    setStore((current) => {
      const collision = current.resumes.some((resume) => resume.id === normalized.id);
      result = collision
        ? { ...normalized, id: createId("resume"), title: `${normalized.title}（导入）` }
        : normalized;
      return { resumes: [...current.resumes, result], selectedId: result.id };
    });
    return result;
  }, []);

  const addSampleResume = useCallback(() => {
    const sample = createSampleResume();
    setStore((current) => ({
      resumes: [...current.resumes, sample],
      selectedId: sample.id,
    }));
    return sample;
  }, []);

  const select = useCallback((id: string | null) => {
    setStore((current) => ({ ...current, selectedId: id }));
  }, []);

  const remove = useCallback((id: string) => {
    setStore((current) => ({
      resumes: current.resumes.filter((resume) => resume.id !== id),
      selectedId: current.selectedId === id ? null : current.selectedId,
    }));
    setUndoSnapshot(null);
  }, []);

  const applyDraftResult = useCallback(
    (updated: ResumeData, mode: "current" | "copy") => {
      const now = new Date().toISOString();
      let result: ResumeData = { ...updated, updatedAt: now };
      const before = storeRef.current;
      setUndoSnapshot({
        resumes: before.resumes,
        selectedId: before.selectedId,
        label: mode === "copy" ? "应用草稿为岗位副本" : "应用草稿",
      });
      setStore((current) => {
        if (mode === "copy") {
          result = cloneResumeWithNewId(result);
          return { resumes: [...current.resumes, result], selectedId: result.id };
        }
        return {
          resumes: current.resumes.map((resume) =>
            resume.id === result.id ? result : resume
          ),
          selectedId: current.selectedId,
        };
      });
      return result;
    },
    []
  );

  const undo = useCallback(() => {
    setUndoSnapshot((snapshot) => {
      if (!snapshot) return null;
      setStore({ resumes: snapshot.resumes, selectedId: snapshot.selectedId });
      return null;
    });
  }, []);

  const selected = useMemo(
    () => store.resumes.find((resume) => resume.id === store.selectedId) ?? null,
    [store]
  );

  const value = useMemo(
    () => ({
      resumes: store.resumes,
      selectedId: store.selectedId,
      selected,
      ready,
      undoLabel: undoSnapshot?.label ?? null,
      importResume,
      addSampleResume,
      select,
      remove,
      applyDraftResult,
      undo,
    }),
    [
      store,
      selected,
      ready,
      undoSnapshot,
      importResume,
      addSampleResume,
      select,
      remove,
      applyDraftResult,
      undo,
    ]
  );

  return <ResumeContext.Provider value={value}>{children}</ResumeContext.Provider>;
}

export function useResumes() {
  const value = useContext(ResumeContext);
  if (!value) throw new Error("useResumes must be used inside ResumeProvider");
  return value;
}
