import React, { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_TEMPLATES } from "@/config";
import { normalizeFontFamily } from "@/utils/fonts";
import { RESUME_LAYOUT_CSS } from "@/utils/resumeLayout";
import ResumeTemplateComponent from "@/components/templates";
import type { ResumeData } from "@/types/resume";

export const ASSISTANT_PREVIEW_ID = "assistant-resume-preview";

const A4_WIDTH_PX = (210 * 96) / 25.4;

/**
 * Render the real resume template for a draft (or the original) at a readable
 * scale. This is the only preview element, so PDF export always matches what
 * the user is looking at.
 */
export default function AssistantPreview({
  resume,
  className,
}: {
  resume: ResumeData;
  className?: string;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  const template = useMemo(
    () =>
      DEFAULT_TEMPLATES.find((item) => item.id === resume.templateId) ||
      DEFAULT_TEMPLATES[0],
    [resume.templateId]
  );
  const pagePadding = resume.globalSettings?.pagePadding || 0;
  const fontFamily = normalizeFontFamily(resume.globalSettings?.fontFamily);

  useEffect(() => {
    const element = wrapperRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const available = element.clientWidth - 24;
      setZoom(Math.min(1, Math.max(0.32, available / A4_WIDTH_PX)));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={wrapperRef}
      className={`w-full overflow-auto bg-muted/40 p-3 ${className ?? ""}`}
    >
      <div className="mx-auto w-fit" style={{ zoom }}>
        <div className="w-[210mm] min-w-[210mm] min-h-[297mm] bg-white shadow-lg">
          <div
            id={ASSISTANT_PREVIEW_ID}
            data-resume-document
            data-auto-one-page={resume.globalSettings?.autoOnePage ? "true" : "false"}
            style={{
              fontFamily,
              padding: `${pagePadding}px`,
              width: "100%",
            }}
            className="relative"
          >
            <style>{RESUME_LAYOUT_CSS}</style>
            <div data-resume-content style={{ width: "100%", display: "flow-root" }}>
              <ResumeTemplateComponent data={resume} template={template} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
