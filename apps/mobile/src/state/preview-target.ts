import type { ResumeData } from "@/core/types";

/**
 * The exact snapshot the preview/export screen should show. Keeping it out of
 * the route params avoids serializing a whole resume and guarantees the PDF,
 * JSON and Markdown exports all read the same object the user previewed.
 */
let target: ResumeData | null = null;

export const setPreviewTarget = (resume: ResumeData | null) => {
  target = resume;
};

export const getPreviewTarget = () => target;
