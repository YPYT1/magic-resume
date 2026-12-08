/**
 * Safe plain-text <-> rich-text helpers for the assistant.
 *
 * Model output is always treated as untrusted plain text. It is HTML-escaped
 * before any tag is added, so an operation can never inject markup into the
 * resume. Resume fields are converted back to plain text before they are sent
 * to the model, which keeps prompts readable and bounded.
 */

const HTML_ESCAPE_REGEX = /[&<>"']/g;
const ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export const escapeHtml = (text: string) =>
  text.replace(HTML_ESCAPE_REGEX, (char) => ESCAPE_MAP[char] ?? char);

const ENTITY_MAP: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export const decodeEntities = (text: string) =>
  text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const code =
        entity[1]?.toLowerCase() === "x"
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return ENTITY_MAP[entity.toLowerCase()] ?? match;
  });

/**
 * Convert a resume rich-text field into bounded plain text. Supports the markup
 * TipTap/imports actually produce; unknown tags are stripped rather than
 * interpreted.
 */
export const richTextToPlainText = (html?: string): string => {
  if (!html) return "";

  if (!/<\/?[a-z][\s\S]*>/i.test(html)) return decodeEntities(html).trim();

  const text = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|h[1-6]|tr)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/(?:ul|ol|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  return decodeEntities(text)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\n\n(?=- )/g, "\n")
    .replace(/^\s+|\s+$/g, "")
    .trim();
};

const BULLET_REGEX = /^\s*(?:[-*•·]|\d+[.)])\s+(.*)$/;

const renderInline = (line: string) => {
  const escaped = escapeHtml(line);
  // Only paired double-asterisks become bold; everything else stays literal.
  return escaped.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
};

/**
 * Convert assistant plain text to rich text accepted by the resume templates.
 * Bullet lines become a single `<ul>`; other lines become paragraphs. The input
 * is escaped first, so tags in the model output are displayed, never executed.
 */
export const textToRichText = (text: string): string => {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let bullets: string[] = [];

  const flushBullets = () => {
    if (!bullets.length) return;
    blocks.push(`<ul>${bullets.map((item) => `<li>${item}</li>`).join("")}</ul>`);
    bullets = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushBullets();
      continue;
    }
    const bullet = line.match(BULLET_REGEX);
    if (bullet) {
      bullets.push(renderInline(bullet[1]?.trim() ?? ""));
      continue;
    }
    flushBullets();
    blocks.push(`<p>${renderInline(line)}</p>`);
  }
  flushBullets();

  return blocks.join("");
};

/** Estimate whether an operation would visibly change a field. */
export const richTextDiffers = (current: string | undefined, next: string) =>
  richTextToPlainText(current) !== richTextToPlainText(next);
