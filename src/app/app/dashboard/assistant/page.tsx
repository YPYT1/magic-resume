import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Bot,
  Check,
  Copy,
  FileText,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "@/i18n/compat/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { exportToPdf } from "@/utils/export";
import { useResumeStore } from "@/store/useResumeStore";
import { useAIConfigStore } from "@/store/useAIConfigStore";
import {
  getTaskModel,
  isModelConfigured,
  toAIConnection,
} from "@/config/ai-models";
import { fetchAIClient } from "@/lib/ai-client";
import {
  applyDraftToResume,
  buildAssistantResumeContext,
  describeDraftScope,
  isDraftStale,
  parseAssistantDraft,
  resumeFromDraft,
} from "@/lib/assistant/contract";
import { richTextToPlainText } from "@/lib/assistant/text";
import { matchResumeFromMessage } from "@/lib/assistant/selection";
import {
  ASSISTANT_LIMITS,
  type AssistantDraft,
  type AssistantOperation,
  type AssistantResumeContext,
  type AssistantTargets,
} from "@/lib/assistant/types";
import {
  useAssistantStore,
  type AssistantDraftRecord,
} from "@/store/useAssistantStore";
import type { ResumeData } from "@/types/resume";
import AssistantExportActions from "./AssistantExportActions";
import AssistantMobileLayout from "./AssistantMobileLayout";
import AssistantPreview, { ASSISTANT_PREVIEW_ID } from "./AssistantPreview";

const DATE_FORMAT: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
};

const targetLabel = (
  operation: AssistantOperation,
  context: AssistantResumeContext,
  t: (key: string, values?: Record<string, string | number>) => string
) => {
  if (operation.target === "selfEvaluation") return t("scope.selfEvaluation");
  if (operation.target === "project") {
    const project = context.projects.find((item) => item.id === operation.id);
    return `${t("scope.projects")} · ${project?.name || t("draft.unknownTarget")}`;
  }
  const experience = context.experiences.find((item) => item.id === operation.id);
  return `${t("scope.experience")} · ${
    [experience?.company, experience?.position].filter(Boolean).join(" · ") ||
    t("draft.unknownTarget")
  }`;
};

const currentTextFor = (
  resume: ResumeData,
  operation: AssistantOperation
) => {
  if (operation.target === "selfEvaluation")
    return richTextToPlainText(resume.selfEvaluationContent);
  if (operation.target === "project")
    return richTextToPlainText(
      resume.projects.find((item) => item.id === operation.id)?.description
    );
  return richTextToPlainText(
    resume.experience.find((item) => item.id === operation.id)?.details
  );
};

interface ResumeListProps {
  resumes: ResumeData[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  t: (key: string) => string;
  locale: string;
}

function ResumeList({ resumes, selectedId, onSelect, t, locale }: ResumeListProps) {
  return (
    <div className="space-y-1.5">
      {resumes.map((resume) => (
        <button
          key={resume.id}
          type="button"
          onClick={() => onSelect(resume.id)}
          className={`w-full rounded-xl border px-3 py-2 text-left transition-colors ${
            resume.id === selectedId
              ? "border-primary/40 bg-primary/10"
              : "border-border/60 bg-background hover:bg-muted/60"
          }`}
        >
          <span className="flex items-center gap-2">
            <FileText className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              {resume.title || t("resume.untitled")}
            </span>
            {resume.id === selectedId && <Check className="size-3.5 text-primary" />}
          </span>
          <span className="mt-0.5 block pl-6 text-[11px] text-muted-foreground">
            {t("resume.updated")}{" "}
            {new Date(resume.updatedAt).toLocaleString(locale, DATE_FORMAT)}
          </span>
        </button>
      ))}
    </div>
  );
}

interface ScopePanelProps {
  resume: ResumeData;
  scope: AssistantTargets;
  setScope: React.Dispatch<React.SetStateAction<AssistantTargets>>;
  t: (key: string) => string;
}

function ScopePanel({ resume, scope, setScope, t }: ScopePanelProps) {
  const toggleProject = (id: string) =>
    setScope((state) => ({
      ...state,
      projectIds: state.projectIds.includes(id)
        ? state.projectIds.filter((item) => item !== id)
        : [...state.projectIds, id],
    }));
  const toggleExperience = (id: string) =>
    setScope((state) => ({
      ...state,
      experienceIds: state.experienceIds.includes(id)
        ? state.experienceIds.filter((item) => item !== id)
        : [...state.experienceIds, id],
    }));

  return (
    <div className="space-y-2 text-sm">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={scope.selfEvaluation}
          onChange={(event) =>
            setScope((state) => ({ ...state, selfEvaluation: event.target.checked }))
          }
        />
        <span>{t("scope.selfEvaluation")}</span>
      </label>
      {resume.projects.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{t("scope.projects")}</p>
          {resume.projects.map((project) => (
            <label key={project.id} className="flex items-center gap-2 pl-2">
              <input
                type="checkbox"
                checked={scope.projectIds.includes(project.id)}
                onChange={() => toggleProject(project.id)}
              />
              <span className="truncate">{project.name || t("resume.untitled")}</span>
            </label>
          ))}
        </div>
      )}
      {resume.experience.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{t("scope.experience")}</p>
          {resume.experience.map((experience) => (
            <label key={experience.id} className="flex items-center gap-2 pl-2">
              <input
                type="checkbox"
                checked={scope.experienceIds.includes(experience.id)}
                onChange={() => toggleExperience(experience.id)}
              />
              <span className="truncate">
                {[experience.company, experience.position].filter(Boolean).join(" · ") ||
                  t("resume.untitled")}
              </span>
            </label>
          ))}
        </div>
      )}
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {t("scope.hint")}
      </p>
    </div>
  );
}

function DraftCard({
  record,
  resume,
  context,
  blocked,
  applying,
  t,
  onApply,
  onCopy,
  onRestore,
  onDiscard,
  onClarify,
  canRestore,
}: {
  record: AssistantDraftRecord;
  resume: ResumeData;
  context: AssistantResumeContext;
  blocked: "stale" | "expired" | null;
  applying: boolean;
  t: (key: string, values?: Record<string, string | number>) => string;
  onApply: () => void;
  onCopy: () => void;
  onRestore: () => void;
  onDiscard: () => void;
  onClarify: (optionId: string, label: string) => void;
  canRestore: boolean;
}) {
  const { draft } = record;

  if (draft.clarification) {
    return (
      <div className="rounded-2xl border border-amber-300/60 bg-amber-50/60 p-4 text-sm dark:border-amber-500/30 dark:bg-amber-500/10">
        <p className="font-medium">{t("draft.clarifyTitle")}</p>
        <p className="mt-1 text-muted-foreground">{draft.clarification.message}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {draft.clarification.options.map((option) => (
            <Button
              key={option.id}
              size="sm"
              variant="outline"
              onClick={() => onClarify(option.id, option.label)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>
    );
  }

  const scopeLines = describeDraftScope(context, draft);

  return (
    <div className="rounded-2xl border border-primary/20 bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles className="size-4 text-primary" />
        <p className="text-sm font-semibold">{t("draft.title")}</p>
        {draft.jobTitle && (
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
            {draft.jobTitle}
          </span>
        )}
      </div>
      {draft.summary && (
        <p className="mt-1.5 text-sm text-muted-foreground">{draft.summary}</p>
      )}

      <ul className="mt-2 list-inside list-disc space-y-1.5 text-sm">
        {scopeLines.map((line, index) => (
          <li key={`${line}-${index}`}>{line}</li>
        ))}
      </ul>

      <div className="mt-2 space-y-1">
        {draft.operations.map((operation, index) => (
          <details
            key={`${operation.target}-${operation.id ?? ""}-${index}`}
            className="rounded-lg bg-muted/50 px-2.5 py-1.5"
          >
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
              {targetLabel(operation, context, t)} · {t("draft.viewDiff")}
            </summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div>
                <p className="text-[11px] font-medium text-muted-foreground">
                  {t("draft.before")}
                </p>
                <p className="mt-0.5 max-h-40 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed">
                  {currentTextFor(resume, operation) || t("draft.emptyValue")}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-primary">
                  {t("draft.after")}
                </p>
                <p className="mt-0.5 max-h-40 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed">
                  {operation.content}
                </p>
              </div>
            </div>
          </details>
        ))}
      </div>

      {draft.questions.length > 0 && (
        <div className="mt-3 rounded-lg border border-border/60 px-3 py-2">
          <p className="text-xs font-medium">{t("draft.questions")}</p>
          <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs text-muted-foreground">
            {draft.questions.map((question, index) => (
              <li key={`${question}-${index}`}>{question}</li>
            ))}
          </ul>
        </div>
      )}

      {blocked && (
        <p className="mt-2 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
          {t(`draft.${blocked}`)}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={onApply} disabled={!!blocked || applying}>
          {applying ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Check className="mr-1.5 size-3.5" />}
          {t("draft.applyCurrent")}
        </Button>
        <Button size="sm" variant="outline" onClick={onCopy} disabled={!!blocked || applying}>
          <Copy className="mr-1.5 size-3.5" />
          {t("draft.saveCopy")}
        </Button>
        {canRestore && (
          <Button size="sm" variant="ghost" onClick={onRestore} disabled={applying}>
            <RefreshCw className="mr-1.5 size-3.5" />
            {t("draft.restore")}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onDiscard} disabled={applying}>
          <Trash2 className="mr-1.5 size-3.5" />
          {t("draft.discard")}
        </Button>
      </div>
    </div>
  );
}

export default function AssistantPage() {
  const t = useTranslations("assistant");
  const locale = useLocale();
  const resumesRecord = useResumeStore((state) => state.resumes);
  const updateResume = useResumeStore((state) => state.updateResume);
  const duplicateResume = useResumeStore((state) => state.duplicateResume);
  const setActiveResume = useResumeStore((state) => state.setActiveResume);
  const undo = useResumeStore((state) => state.undo);
  const aiConfig = useAIConfigStore();

  const resumeId = useAssistantStore((state) => state.resumeId);
  const setSessionResume = useAssistantStore((state) => state.setResume);
  const jobDescription = useAssistantStore((state) => state.jobDescription);
  const setJobDescription = useAssistantStore((state) => state.setJobDescription);
  const messages = useAssistantStore((state) => state.messages);
  const addMessage = useAssistantStore((state) => state.addMessage);
  const draftRecord = useAssistantStore((state) => state.draft);
  const setDraft = useAssistantStore((state) => state.setDraft);
  const previousDrafts = useAssistantStore((state) => state.previousDrafts);
  const restorePreviousDraft = useAssistantStore((state) => state.restorePreviousDraft);
  const clearDraft = useAssistantStore((state) => state.clearDraft);
  const clearSession = useAssistantStore((state) => state.clearSession);

  const resumes = useMemo(
    () =>
      Object.values(resumesRecord).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt)
      ),
    [resumesRecord]
  );
  const resume = resumeId ? resumesRecord[resumeId] ?? null : null;

  const [scope, setScope] = useState<AssistantTargets>({
    selfEvaluation: true,
    projectIds: [],
    experienceIds: [],
  });
  const [input, setInput] = useState("");
  const [showJd, setShowJd] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [applying, setApplying] = useState(false);
  const [mobileTab, setMobileTab] = useState<"chat" | "preview">("chat");
  const [resumeClarify, setResumeClarify] = useState<
    { id: string; title: string }[] | null
  >(null);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const requestSeq = useRef(0);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!resume) return;
    setScope({
      selfEvaluation: true,
      projectIds: resume.projects.map((project) => project.id),
      experienceIds: resume.experience.map((experience) => experience.id),
    });
    setShowJd((current) => current || !!jobDescription);
    // Reset scope only when the selected resume changes; updates to the same
    // resume must not silently re-check items the user unchecked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume?.id]);

  useEffect(() => {
    if (resumeId && !resumesRecord[resumeId]) {
      clearSession();
    }
  }, [resumeId, resumesRecord, clearSession]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, draftRecord, generating]);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (!pdfPreviewUrl) return;
    return () => URL.revokeObjectURL(pdfPreviewUrl);
  }, [pdfPreviewUrl]);

  const context = useMemo(
    () => (resume ? buildAssistantResumeContext(resume) : null),
    [resume]
  );

  const draftExpired = !!(
    draftRecord &&
    Date.now() - Date.parse(draftRecord.createdAt) > ASSISTANT_LIMITS.draftTtlMs
  );
  const blocked: "stale" | "expired" | null = draftExpired
    ? "expired"
    : resume && draftRecord &&
        isDraftStale(draftRecord.baseUpdatedAt, resume.updatedAt)
      ? "stale"
      : null;

  const previewResume = useMemo(() => {
    if (!resume) return null;
    if (!draftRecord || draftRecord.draft.clarification) return resume;
    try {
      return resumeFromDraft(resume, draftRecord.draft);
    } catch {
      return resume;
    }
  }, [resume, draftRecord]);

  const errorText = useCallback(
    (code?: string) => {
      if (!code) return t("error.requestFailed");
      const key = `error.${code}`;
      const message = t(key);
      return message === key ? t("error.requestFailed") : message;
    },
    [t]
  );

  const readErrorCode = async (response: Response) => {
    try {
      const data = (await response.json()) as {
        code?: string;
        error?: { code?: string };
      };
      return data.code ?? data.error?.code;
    } catch {
      return undefined;
    }
  };

  const send = async (override?: string) => {
    const text = (override ?? input).trim();
    if (!text && !jobDescription.trim()) return;

    if (!resume) {
      const options = resumes.map((item) => ({
        id: item.id,
        title: item.title || t("resume.untitled"),
        updatedAt: item.updatedAt,
      }));
      const match = matchResumeFromMessage(text, options);
      if (match.kind === "selected") {
        // Selecting the first resume does not clear this session, so add the
        // user message after the selection is committed.
        setSessionResume(match.id);
        addMessage({ role: "user", content: text || t("chat.jdOnly") });
        addMessage({
          role: "assistant",
          content: t("message.selected", { title: match.title }),
        });
        setResumeClarify(null);
        setInput("");
        return;
      }
      addMessage({ role: "user", content: text || t("chat.jdOnly") });
      if (match.kind === "ambiguous") {
        setResumeClarify(
          match.options.map((item) => ({
            id: item.id,
            title: item.title || t("resume.untitled"),
          }))
        );
        addMessage({ role: "assistant", content: t("message.ambiguousResume") });
        setInput("");
        return;
      }
      addMessage({ role: "assistant", content: t("message.noMatch") });
      setInput("");
      return;
    }

    if (generating) return;

    if (
      !scope.selfEvaluation &&
      scope.projectIds.length === 0 &&
      scope.experienceIds.length === 0
    ) {
      toast.error(t("scope.required"));
      return;
    }

    const model = getTaskModel(aiConfig, "text");
    if (!model || model.needsReauth || !isModelConfigured(model)) {
      toast.error(t("error.configRequired"));
      return;
    }

    const effectiveInstruction =
      text || t("chat.defaultInstruction");
    const fullContext = buildAssistantResumeContext(resume);
    const effectiveTargets = scope;
    // Only send the material the user allowed. This also keeps the model from
    // reading unrelated projects when a single item was selected.
    const effectiveContext: AssistantResumeContext = {
      ...fullContext,
      selfEvaluation: effectiveTargets.selfEvaluation ? fullContext.selfEvaluation : "",
      projects: fullContext.projects.filter((project) =>
        effectiveTargets.projectIds.includes(project.id)
      ),
      experiences: fullContext.experiences.filter((experience) =>
        effectiveTargets.experienceIds.includes(experience.id)
      ),
    };
    // A draft generated under a wider scope cannot be used as the revision
    // baseline after the user narrows it; fall back to a fresh generation.
    let previousDraft: AssistantDraft | null = null;
    if (draftRecord && draftRecord.draft.operations.length) {
      try {
        parseAssistantDraft(draftRecord.draft, effectiveContext, effectiveTargets);
        previousDraft = draftRecord.draft;
      } catch {
        previousDraft = null;
      }
    }

    addMessage({ role: "user", content: text || t("chat.jdOnly") });
    setInput("");
    setResumeClarify(null);
    setGenerating(true);

    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    const seq = ++requestSeq.current;

    try {
      const response = await fetchAIClient(model, "/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connection: toAIConnection(model),
          context: effectiveContext,
          targets: effectiveTargets,
          instruction: effectiveInstruction,
          jobDescription: jobDescription.trim(),
          previousDraft,
        }),
        signal: controller.signal,
      });

      if (seq !== requestSeq.current) return;
      if (!response.ok) {
        const code = await readErrorCode(response);
        addMessage({
          role: "assistant",
          tone: "error",
          content: errorText(code),
        });
        return;
      }

      const payload = (await response.json()) as { draft?: unknown };
      if (seq !== requestSeq.current) return;

      let parsed;
      try {
        parsed = parseAssistantDraft(
          payload.draft,
          effectiveContext,
          effectiveTargets
        );
      } catch {
        addMessage({
          role: "assistant",
          tone: "error",
          content: t("draft.invalid"),
        });
        return;
      }

      setDraft({
        draft: parsed,
        createdAt: new Date().toISOString(),
        baseUpdatedAt: resume.updatedAt,
      });
      addMessage({
        role: "assistant",
        content: parsed.clarification
          ? parsed.clarification.message
          : parsed.summary || t("draft.generated"),
      });
    } catch (error) {
      if (controller.signal.aborted || seq !== requestSeq.current) return;
      const message =
        error instanceof Error && error.message
          ? error.message
          : errorText();
      addMessage({ role: "assistant", tone: "error", content: message });
    } finally {
      if (seq === requestSeq.current) setGenerating(false);
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
    requestSeq.current += 1;
    setGenerating(false);
    addMessage({ role: "assistant", tone: "info", content: t("message.cancelled") });
  };

  const applyDraft = (mode: "current" | "copy") => {
    if (!resume || !draftRecord) return;
    const current = useResumeStore.getState().resumes[resume.id];
    if (!current) return;
    if (
      Date.now() - Date.parse(draftRecord.createdAt) >
      ASSISTANT_LIMITS.draftTtlMs
    ) {
      toast.error(t("draft.expired"));
      return;
    }
    if (isDraftStale(draftRecord.baseUpdatedAt, current.updatedAt)) {
      toast.error(t("draft.stale"));
      return;
    }

    const fullContext = buildAssistantResumeContext(current);
    const targets = scope;
    const currentContext: AssistantResumeContext = {
      ...fullContext,
      selfEvaluation: targets.selfEvaluation ? fullContext.selfEvaluation : "",
      projects: fullContext.projects.filter((project) =>
        targets.projectIds.includes(project.id)
      ),
      experiences: fullContext.experiences.filter((experience) =>
        targets.experienceIds.includes(experience.id)
      ),
    };

    let validated;
    try {
      validated = parseAssistantDraft(draftRecord.draft, currentContext, targets);
    } catch {
      toast.error(t("draft.invalid"));
      return;
    }
    if (!validated.operations.length) return;

    const { result } = applyDraftToResume(current, validated);
    setApplying(true);
    try {
      if (mode === "current") {
        setActiveResume(current.id);
        // One update call = one undo step for the whole batch.
        updateResume(current.id, result.data);
        clearDraft();
        toast.success(t("draft.applied"), {
          action: { label: t("draft.undo"), onClick: () => undo() },
        });
      } else {
        const newId = duplicateResume(current.id);
        if (!newId) {
          toast.error(errorText());
          return;
        }
        const title = [current.title, validated.jobTitle || t("draft.copySuffix")]
          .filter(Boolean)
          .join(" · ");
        updateResume(newId, { ...result.data, title });
        clearDraft();
        toast.success(t("draft.copied"), {
          action: {
            label: t("draft.openCopy"),
            onClick: () => setSessionResume(newId),
          },
        });
      }
    } finally {
      setApplying(false);
    }
  };

  const handleClarify = (optionId: string, label: string) => {
    const option = draftRecord?.draft.clarification?.options.find(
      (item) => item.id === optionId
    );
    if (!option) return;
    void send(t("message.clarifyInstruction", { label }));
  };

  const showPreviewForExport = () => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setMobileTab("preview");
    }
  };

  const pdfFileName = () => {
    const date = new Date().toISOString().slice(0, 10);
    return [previewResume?.title, draftRecord?.draft.jobTitle, date]
      .filter(Boolean)
      .join("_")
      .replace(/[\\/:*?"<>|]/g, "_");
  };

  /**
   * Separate from the direct export button: generate the PDF now, show the real
   * file in a dialog, and only download it after the user confirms.
   */
  const openPdfPreview = async () => {
    if (!previewResume || pdfLoading) return;
    showPreviewForExport();
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );
    setPdfLoading(true);
    const blob = await exportToPdf({
      elementId: ASSISTANT_PREVIEW_ID,
      title: pdfFileName(),
      pagePadding: previewResume.globalSettings?.pagePadding || 0,
      fontFamily: previewResume.globalSettings?.fontFamily,
      errorMessage: t("preview.exportFailed"),
      download: false,
    });
    setPdfLoading(false);
    if (!blob) return;
    setPdfPreviewUrl(URL.createObjectURL(blob));
  };

  const closePdfPreview = (open: boolean) => {
    if (open) return;
    setPdfPreviewUrl(null);
  };

  const downloadPdfPreview = () => {
    if (!pdfPreviewUrl) return;
    const link = document.createElement("a");
    link.href = pdfPreviewUrl;
    link.download = `${pdfFileName()}.pdf`;
    link.click();
    toast.success(t("preview.exported"));
  };

  const selectResume = (id: string) => {
    setSessionResume(id);
    setResumeClarify(null);
  };

  const canSend = !generating && (input.trim().length > 0 || !!jobDescription.trim());

  return (
    <div className="flex h-[calc(100dvh-3rem)] min-h-[480px] flex-col bg-background">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border/60 px-3 py-2 sm:px-4">
        <Bot className="size-5 text-primary" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold sm:text-base">{t("title")}</h1>
          <p className="truncate text-[11px] text-muted-foreground">
            {resume
              ? t("resume.current", { title: resume.title || t("resume.untitled") })
              : t("resume.none")}
          </p>
        </div>
        {resume && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              clearSession();
              setResumeClarify(null);
            }}
          >
            <Trash2 className="mr-1 size-3.5" />
            {t("chat.newSession")}
          </Button>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-60 shrink-0 flex-col overflow-y-auto border-r border-border/60 p-3 md:flex lg:w-64">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("resume.select")}
          </p>
          <ResumeList
            resumes={resumes}
            selectedId={resumeId}
            onSelect={selectResume}
            t={t}
            locale={locale}
          />
          {resume && (
            <div className="mt-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("scope.title")}
              </p>
              <ScopePanel resume={resume} scope={scope} setScope={setScope} t={t} />
            </div>
          )}
        </aside>

        <AssistantMobileLayout
          view={mobileTab}
          onViewChange={setMobileTab}
          labels={{ chat: t("chat.tab"), preview: t("preview.tab") }}
          chat={
        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-4 sm:px-5">
            {resumes.length === 0 && (
              <div className="rounded-2xl border border-dashed border-border/70 p-6 text-center text-sm text-muted-foreground">
                {t("resume.empty")}
              </div>
            )}
            {resumes.length > 0 && messages.length === 0 && (
              <div className="rounded-2xl border border-border/60 bg-muted/30 p-5 text-sm">
                <p className="font-medium">{t("chat.emptyTitle")}</p>
                <p className="mt-1 text-muted-foreground">{t("chat.emptyHint")}</p>
              </div>
            )}

            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    message.role === "user"
                      ? "bg-primary text-primary-foreground"
                      : message.tone === "error"
                        ? "border border-destructive/30 bg-destructive/5 text-destructive"
                        : "border border-border/60 bg-card"
                  }`}
                >
                  {message.content}
                </div>
              </div>
            ))}

            {resumeClarify && (
              <div className="rounded-2xl border border-amber-300/60 bg-amber-50/60 p-4 text-sm dark:border-amber-500/30 dark:bg-amber-500/10">
                <p className="font-medium">{t("clarify.title")}</p>
                <p className="mt-1 text-muted-foreground">{t("clarify.hint")}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {resumeClarify.map((option) => (
                    <Button
                      key={option.id}
                      size="sm"
                      variant="outline"
                      onClick={() => selectResume(option.id)}
                    >
                      {option.title}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {resume && draftRecord && context && (
              <DraftCard
                record={draftRecord}
                resume={resume}
                context={context}
                blocked={blocked}
                applying={applying}
                t={t}
                onApply={() => applyDraft("current")}
                onCopy={() => applyDraft("copy")}
                onRestore={restorePreviousDraft}
                onDiscard={clearDraft}
                onClarify={handleClarify}
                canRestore={previousDrafts.length > 0}
              />
            )}

            {generating && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                {t("chat.generating")}
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {resume && (
            <details className="shrink-0 border-t border-border/60 px-3 py-2 md:hidden">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                {t("resume.switch")} · {t("scope.title")}
              </summary>
              <div className="max-h-[45vh] space-y-3 overflow-y-auto pt-2">
                <ResumeList
                  resumes={resumes}
                  selectedId={resumeId}
                  onSelect={selectResume}
                  t={t}
                  locale={locale}
                />
                <ScopePanel resume={resume} scope={scope} setScope={setScope} t={t} />
              </div>
            </details>
          )}

          <div className="shrink-0 border-t border-border/60 px-3 py-2.5 sm:px-5">
            {showJd && (
              <div className="mb-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-muted-foreground">
                    {t("chat.jdLabel")}
                  </label>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      setJobDescription("");
                      setShowJd(false);
                    }}
                  >
                    {t("chat.jdClear")}
                  </button>
                </div>
                <Textarea
                  value={jobDescription}
                  onChange={(event) => setJobDescription(event.target.value)}
                  placeholder={t("chat.jdPlaceholder")}
                  className="mt-1 max-h-40 min-h-[72px] resize-y text-sm"
                />
              </div>
            )}
            <div className="flex items-end gap-2">
              <Textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    if (canSend) void send();
                  }
                }}
                placeholder={t("chat.placeholder")}
                className="max-h-40 min-h-[44px] flex-1 resize-y text-sm"
                rows={1}
              />
              {generating ? (
                <Button size="icon" variant="outline" onClick={cancel} aria-label={t("chat.cancel")}>
                  <Square className="size-4" />
                </Button>
              ) : (
                <Button
                  size="icon"
                  onClick={() => void send()}
                  disabled={!canSend}
                  aria-label={t("chat.send")}
                >
                  <Send className="size-4" />
                </Button>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
              {!showJd && (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 hover:text-foreground"
                  onClick={() => setShowJd(true)}
                >
                  <FileText className="size-3" />
                  {t("chat.jdToggle")}
                </button>
              )}
              {jobDescription && (
                <span className="inline-flex items-center gap-1 text-primary">
                  <Check className="size-3" />
                  {t("chat.jdAttached")}
                </span>
              )}
              <span className="ml-auto hidden sm:inline">{t("chat.sendHint")}</span>
            </div>
          </div>
        </section>
          }
          preview={
        <section className="flex min-h-0 min-w-0 flex-1 flex-col border-border/60 md:w-[46%] md:max-w-[620px] md:flex-none md:border-l">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border/60 px-3 py-2">
            <p className="text-sm font-semibold">{t("preview.title")}</p>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
              {draftRecord && !draftRecord.draft.clarification
                ? t("preview.draft")
                : t("preview.original")}
            </span>
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void openPdfPreview()}
                disabled={!previewResume || pdfLoading}
              >
                {pdfLoading ? (
                  <Loader2 className="mr-1 size-3.5 animate-spin" />
                ) : (
                  <FileText className="mr-1 size-3.5" />
                )}
                {t("preview.pdfPreview")}
              </Button>
              <AssistantExportActions
                resume={previewResume}
                previewElementId={ASSISTANT_PREVIEW_ID}
                onRequestPreview={showPreviewForExport}
              />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            {previewResume ? (
              <AssistantPreview resume={previewResume} className="h-full" />
            ) : (
              <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
                {t("resume.none")}
              </div>
            )}
          </div>
          <p className="shrink-0 border-t border-border/60 px-3 py-1.5 text-[11px] text-muted-foreground">
            {t("preview.note")}
          </p>
        </section>
          }
        />
      </div>

      <Dialog open={!!pdfPreviewUrl} onOpenChange={closePdfPreview}>
        <DialogContent className="flex h-[85vh] max-w-4xl flex-col">
          <DialogHeader>
            <DialogTitle>{t("preview.pdfTitle")}</DialogTitle>
            <DialogDescription>{t("preview.pdfNote")}</DialogDescription>
          </DialogHeader>
          {pdfPreviewUrl && (
            <iframe
              src={pdfPreviewUrl}
              title={t("preview.pdfTitle")}
              className="min-h-0 w-full flex-1 rounded-lg border border-border/60 bg-white"
            />
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => closePdfPreview(false)}>
              {t("preview.close")}
            </Button>
            <Button onClick={downloadPdfPreview}>
              <FileText className="mr-1.5 size-4" />
              {t("preview.downloadPdf")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
