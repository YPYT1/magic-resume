import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { Download, FileJson, FileText, Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "@/i18n/compat/client";
import { Button } from "@/components/ui/button";
import {
  exportResumeAsJson,
  exportResumeAsMarkdown,
  exportToPdf,
} from "@/utils/export";
import { cn } from "@/lib/utils";
import type { ResumeData } from "@/types/resume";

export interface AssistantExportActionsProps {
  /**
   * The exact snapshot the assistant preview is showing (draft applied) or the
   * original resume. JSON and Markdown are generated from this object, so they
   * can never drift from what the user sees.
   */
  resume: ResumeData | null;
  /** DOM id of the single mounted resume preview (`data-resume-document`). */
  previewElementId: string;
  /**
   * Ask the parent to reveal the preview (e.g. switch the mobile tab from chat
   * to preview). Called when the PDF target is not measurable yet.
   */
  onRequestPreview?: () => void;
}

type ExportKind = "pdf" | "json" | "markdown";

const isMeasurable = (element: HTMLElement | null): boolean => {
  if (!element) return false;
  // Guard against non-browser hosts and test doubles.
  if (typeof element.getBoundingClientRect !== "function") return true;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
};

export interface WaitForPreviewOptions {
  attempts?: number;
  intervalMs?: number;
  getElement?: (id: string) => HTMLElement | null;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    if (
      typeof window !== "undefined" &&
      typeof window.requestAnimationFrame === "function"
    ) {
      // Two frames: one for the state change that reveals the panel, one for
      // the browser to lay the A4 document out before we measure it.
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() => resolve())
      );
      return;
    }
    setTimeout(resolve, ms);
  });

/**
 * Wait until the preview element exists *and* has a laid-out box. A hidden
 * mobile panel can contain the element while measuring zero, which would
 * produce an empty or stale PDF, so visibility is part of readiness.
 */
export async function waitForPreviewElement(
  id: string,
  options: WaitForPreviewOptions = {}
): Promise<HTMLElement | null> {
  const attempts = options.attempts ?? 60;
  const intervalMs = options.intervalMs ?? 25;
  const getElement =
    options.getElement ??
    ((elementId: string) =>
      typeof document === "undefined"
        ? null
        : document.getElementById(elementId));
  const sleep = options.sleep ?? defaultSleep;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const element = getElement(id);
    if (isMeasurable(element)) return element;
    if (attempt < attempts - 1) await sleep(intervalMs);
  }

  return null;
}

/**
 * Export controls for the assistant preview.
 *
 * PDF is generated from the live preview DOM (`previewElementId`) through the
 * existing direct-generation endpoint in `@/utils/export` (Puppeteer on the
 * server), not through the browser print dialog in `@/utils/print`. That keeps
 * the downloaded file deterministic and skips the print UI, at the cost of
 * requiring the PDF service to be reachable. Browser printing is intentionally
 * not used here; it would be a separate "print" entry if the product wants it.
 *
 * The component never writes to the resume store, so an in-progress draft stays
 * editable while an export runs.
 */
export default function AssistantExportActions({
  resume,
  previewElementId,
  onRequestPreview,
}: AssistantExportActionsProps) {
  const t = useTranslations("assistant");
  const locale = useLocale();
  const [active, setActive] = useState<ExportKind | null>(null);
  // Ref guard so a double click cannot start two exports before React commits
  // the disabled state.
  const busyRef = useRef(false);

  const runExport = useCallback(
    async (kind: ExportKind, action: () => Promise<void> | void) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setActive(kind);
      try {
        await action();
      } finally {
        busyRef.current = false;
        setActive(null);
      }
    },
    []
  );

  const handleJson = () => {
    if (!resume) return;
    void runExport("json", () => {
      exportResumeAsJson({
        resume,
        title: resume.title,
        successMessage: t("preview.exported"),
        errorMessage: t("preview.exportFailed"),
      });
    });
  };

  const handleMarkdown = () => {
    if (!resume) return;
    void runExport("markdown", () => {
      exportResumeAsMarkdown({
        resume,
        title: resume.title,
        successMessage: t("preview.exported"),
        errorMessage: t("preview.exportFailed"),
        markdownOptions: { locale },
      });
    });
  };

  const handlePdf = () => {
    if (!resume) return;
    void runExport("pdf", async () => {
      let element = isMeasurable(
        typeof document === "undefined"
          ? null
          : document.getElementById(previewElementId)
      )
        ? document.getElementById(previewElementId)
        : null;

      if (!element) {
        onRequestPreview?.();
        element = await waitForPreviewElement(previewElementId);
      }

      // Never fall through to a previous render: if the current snapshot's
      // preview cannot be found, fail instead of exporting an older PDF.
      if (!element) {
        toast.error(t("preview.exportFailed"));
        return;
      }

      await exportToPdf({
        elementId: previewElementId,
        title: resume.title || "resume",
        pagePadding: resume.globalSettings?.pagePadding || 0,
        fontFamily: resume.globalSettings?.fontFamily,
        successMessage: t("preview.exported"),
        errorMessage: t("preview.exportFailed"),
      });
    });
  };

  const busy = active !== null;
  const disabled = !resume || busy;

  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      role="group"
      aria-busy={busy}
      data-assistant-export-actions
    >
      <Button
        size="sm"
        variant="outline"
        onClick={handlePdf}
        disabled={disabled}
        aria-label={t("preview.pdf")}
      >
        {active === "pdf" ? (
          <Loader2 className="mr-1 size-3.5 animate-spin" />
        ) : (
          <Download className="mr-1 size-3.5" />
        )}
        <span className={cn(active === "pdf" && "opacity-80")}>
          {t("preview.pdf")}
        </span>
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={handleJson}
        disabled={disabled}
        aria-label="JSON"
      >
        {active === "json" ? (
          <Loader2 className="mr-1 size-3.5 animate-spin" />
        ) : (
          <FileJson className="mr-1 size-3.5" />
        )}
        <span className={cn(active === "json" && "opacity-80")}>JSON</span>
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={handleMarkdown}
        disabled={disabled}
        aria-label="Markdown"
      >
        {active === "markdown" ? (
          <Loader2 className="mr-1 size-3.5 animate-spin" />
        ) : (
          <FileText className="mr-1 size-3.5" />
        )}
        <span className={cn(active === "markdown" && "opacity-80")}>
          Markdown
        </span>
      </Button>
    </div>
  );
}
