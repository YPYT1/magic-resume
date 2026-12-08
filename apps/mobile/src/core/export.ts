/**
 * JSON / Markdown / PDF text generation for the mobile MVP.
 *
 * JSON keeps the exact `ResumeData` shape so files round-trip with the web app.
 * Markdown uses the same section order and plain-text conversion as the web
 * exporter. PDF is rendered by the device's print engine from a compact A4 HTML
 * document; it is intentionally a simple mobile template, not the web theme
 * renderer (see README "未完成项").
 */
import { escapeHtml, richTextToPlainText } from "./text";
import type { ResumeData } from "./types";

export const getSafeFileName = (title: string) =>
  (title || "resume").replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim() ||
  "resume";

export const resumeFileName = (resume: ResumeData, ext: string) => {
  const date = new Date().toISOString().slice(0, 10);
  return `${getSafeFileName(resume.title)}-${date}.${ext}`;
};

export const resumeToJson = (resume: ResumeData) => JSON.stringify(resume, null, 2);

/** Convert rich-text resume content to markdown-friendly plain text. */
export const richTextToMarkdown = (html?: string) => {
  const text = richTextToPlainText(html);
  return text
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return "";
      if (/^-\s+/.test(trimmed)) return trimmed;
      return trimmed.replace(/^•\s*/, "- ");
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

export const resumeToMarkdown = (resume: ResumeData): string => {
  const sections: string[] = [];
  const basic = resume.basic ?? {};
  const title = resume.title?.trim() || basic.name?.trim() || "简历";
  const push = (heading: string, body: string | undefined) => {
    const content = (body ?? "").trim();
    if (content) sections.push(`## ${heading}\n\n${content}`);
  };

  const header = [`# ${title}`];
  const identity = [basic.name, basic.title, basic.location]
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter(Boolean);
  if (identity.length) header.push(identity.join(" · "));
  const contact = [basic.phone, basic.email]
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter(Boolean);
  if (contact.length) header.push(contact.join(" · "));

  push(
    "工作经历",
    (resume.experience ?? [])
      .map((item) =>
        [
          `### ${[item.company, item.position].filter(Boolean).join(" · ")}`,
          item.date ? `_${item.date}_` : "",
          richTextToMarkdown(item.details),
        ]
          .filter(Boolean)
          .join("\n\n")
      )
      .join("\n\n")
  );

  push(
    "项目经历",
    (resume.projects ?? [])
      .map((item) =>
        [
          `### ${[item.name, item.role].filter(Boolean).join(" · ")}`,
          item.date ? `_${item.date}_` : "",
          richTextToMarkdown(item.description),
        ]
          .filter(Boolean)
          .join("\n\n")
      )
      .join("\n\n")
  );

  push(
    "教育经历",
    (resume.education ?? [])
      .map((item) =>
        [
          `### ${[item.school, item.major, item.degree].filter(Boolean).join(" · ")}`,
          [item.startDate, item.endDate].filter(Boolean).join(" - "),
          richTextToMarkdown(item.description),
        ]
          .filter(Boolean)
          .join("\n\n")
      )
      .join("\n\n")
  );

  push("技能", richTextToMarkdown(resume.skillContent));
  push("个人优势", richTextToMarkdown(resume.selfEvaluationContent));

  return `${header.join("\n\n")}\n\n${sections.join("\n\n")}\n`;
};

const textToHtmlParagraphs = (text: string) => {
  const lines = text.split("\n").map((line) => line.trim());
  const blocks: string[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (!bullets.length) return;
    blocks.push(`<ul>${bullets.join("")}</ul>`);
    bullets = [];
  };
  for (const line of lines) {
    if (!line) {
      flush();
      continue;
    }
    const bullet = line.match(/^[-*•·]\s+(.*)$/);
    if (bullet) {
      bullets.push(`<li>${escapeHtml(bullet[1])}</li>`);
      continue;
    }
    flush();
    blocks.push(`<p>${escapeHtml(line)}</p>`);
  }
  flush();
  return blocks.join("");
};

/** A self-contained A4 HTML document for the device print engine. */
export const resumeToPdfHtml = (resume: ResumeData): string => {
  const basic = resume.basic ?? {};
  const value = (key: string) =>
    typeof basic[key] === "string" ? (basic[key] as string).trim() : "";

  const contact = [value("phone"), value("email"), value("location")]
    .filter(Boolean)
    .map(escapeHtml)
    .join(" · ");

  const section = (heading: string, body: string) =>
    body ? `<section><h2>${escapeHtml(heading)}</h2>${body}</section>` : "";

  const experience = (resume.experience ?? [])
    .map(
      (item) => `<article>
        <div class="row"><strong>${escapeHtml(item.company || "")}</strong><span>${escapeHtml(
          item.date || ""
        )}</span></div>
        <div class="role">${escapeHtml(item.position || "")}</div>
        ${textToHtmlParagraphs(richTextToPlainText(item.details))}
      </article>`
    )
    .join("");

  const projects = (resume.projects ?? [])
    .map(
      (item) => `<article>
        <div class="row"><strong>${escapeHtml(item.name || "")}</strong><span>${escapeHtml(
          item.date || ""
        )}</span></div>
        <div class="role">${escapeHtml(item.role || "")}</div>
        ${textToHtmlParagraphs(richTextToPlainText(item.description))}
      </article>`
    )
    .join("");

  const education = (resume.education ?? [])
    .map(
      (item) => `<article>
        <div class="row"><strong>${escapeHtml(item.school || "")}</strong><span>${escapeHtml(
          [item.startDate, item.endDate].filter(Boolean).join(" - ")
        )}</span></div>
        <div class="role">${escapeHtml([item.major, item.degree].filter(Boolean).join(" · "))}</div>
        ${textToHtmlParagraphs(richTextToPlainText(item.description))}
      </article>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "PingFang SC", "Noto Sans CJK SC", sans-serif; color: #1f2937; font-size: 11.5pt; line-height: 1.6; margin: 0; }
  h1 { font-size: 22pt; margin: 0 0 2px; }
  .subtitle { color: #4b5563; font-size: 12pt; margin-bottom: 4px; }
  .contact { color: #6b7280; font-size: 10pt; }
  h2 { font-size: 13pt; border-bottom: 1.5px solid #d1d5db; padding-bottom: 3px; margin: 18px 0 8px; }
  article { margin-bottom: 10px; }
  .row { display: flex; justify-content: space-between; gap: 12px; }
  .row span { color: #6b7280; font-size: 10pt; white-space: nowrap; }
  .role { color: #4b5563; font-size: 10.5pt; margin-bottom: 2px; }
  p { margin: 3px 0; }
  ul { margin: 3px 0; padding-left: 18px; }
  li { margin: 2px 0; }
</style></head>
<body>
  <header>
    <h1>${escapeHtml(value("name") || resume.title || "简历")}</h1>
    ${value("title") ? `<div class="subtitle">${escapeHtml(value("title"))}</div>` : ""}
    ${contact ? `<div class="contact">${contact}</div>` : ""}
  </header>
  ${section("工作经历", experience)}
  ${section("项目经历", projects)}
  ${section("教育经历", education)}
  ${section("技能", textToHtmlParagraphs(richTextToPlainText(resume.skillContent)))}
  ${section("个人优势", textToHtmlParagraphs(richTextToPlainText(resume.selfEvaluationContent)))}
</body></html>`;
};
