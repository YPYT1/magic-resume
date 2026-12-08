import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Static contract test for RA-01B.
 *
 * The workspace has no installed dependencies in this session, and the module
 * imports the app's `@/` aliases plus React/UI packages, so it cannot be
 * imported by plain `tsx --test` here. These checks pin the behaviours the
 * integration in RA-01A depends on: the prop contract, which export helpers
 * are used, the "never export a stale preview" guard, and the no-store-write
 * rule. Runtime exports are covered by RA-01D's browser suite.
 */
const source = readFileSync(
  fileURLToPath(
    new URL(
      "../src/app/app/dashboard/assistant/AssistantExportActions.tsx",
      import.meta.url
    )
  ),
  "utf8"
);

test("exports a default component and the agreed props", () => {
  assert.match(source, /export default function AssistantExportActions\(/);
  const signature = source.slice(
    source.indexOf("export default function AssistantExportActions")
  );
  assert.match(signature, /\bresume,/);
  assert.match(signature, /\bpreviewElementId,/);
  assert.match(signature, /\bonRequestPreview,?/);
});

test("reuses the existing JSON, Markdown and PDF export helpers", () => {
  assert.match(source, /exportResumeAsJson/);
  assert.match(source, /exportResumeAsMarkdown/);
  assert.match(source, /exportToPdf/);
  // Direct server-side generation, not the browser print dialog.
  assert.doesNotMatch(source, /exportResumeToBrowserPrint/);
});

test("JSON and Markdown export the snapshot passed in, not store state", () => {
  assert.doesNotMatch(source, /useResumeStore/);
  assert.doesNotMatch(source, /updateResume|getState\(\)/);
  const jsonCall = source.slice(source.indexOf("exportResumeAsJson({"));
  assert.match(jsonCall.slice(0, 160), /resume/);
  const mdCall = source.slice(source.indexOf("exportResumeAsMarkdown({"));
  assert.match(mdCall.slice(0, 200), /resume/);
});

test("PDF reveals the preview and aborts instead of exporting a stale render", () => {
  assert.match(source, /onRequestPreview\?\.\(\)/);
  assert.match(source, /waitForPreviewElement\(previewElementId\)/);

  const toastIndex = source.indexOf('toast.error(t("preview.exportFailed"))');
  const pdfCallIndex = source.indexOf("await exportToPdf({");
  assert.ok(toastIndex > -1, "missing failure toast for an unavailable preview");
  assert.ok(pdfCallIndex > toastIndex, "PDF export must be guarded by the abort path");

  const pdfCall = source.slice(pdfCallIndex);
  assert.match(pdfCall.slice(0, 120), /elementId:\s*previewElementId/);
});

test("preview readiness requires a laid-out box, not just presence", () => {
  assert.match(source, /export async function waitForPreviewElement/);
  assert.match(source, /rect\.width\s*>\s*0\s*&&\s*rect\.height\s*>\s*0/);
});

test("busy state guards double starts and resets in finally", () => {
  assert.match(source, /busyRef\.current = true/);
  assert.match(source, /finally \{/);
  assert.match(source, /busyRef\.current = false/);
});
