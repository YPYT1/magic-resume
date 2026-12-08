/**
 * Deterministic local resume selection for the assistant.
 *
 * Matching is intentionally conservative: a name is matched only when the
 * instruction contains the resume title, or when the message is a short name
 * that the title contains. Several matches are returned as an ambiguity so the
 * UI can ask instead of guessing.
 */

export interface AssistantResumeOption {
  id: string;
  title: string;
  updatedAt?: string;
}

export type ResumeMatch =
  | { kind: "selected"; id: string; title: string }
  | { kind: "ambiguous"; options: AssistantResumeOption[] }
  | { kind: "none" };

const normalize = (value: string) => value.replace(/\s+/g, "").toLowerCase();

const SWITCH_COMMAND_REGEX =
  /^(?:请|帮我)?(?:切换(?:到|至)?|换成|换到|改用|使用|打开|用)\s*[「“"]?([^「」“”"，,。.\n]{1,60}?)[」”"]?\s*(?:这份|那个|的)?(?:简历)?\s*$/;

const GENERIC_NAMES = new Set(["简历", "我的", "这份", "那个", "当前", "默认"]);

const matchText = (raw: string, resumes: AssistantResumeOption[]): ResumeMatch => {
  const text = normalize(raw);
  if (!text) return { kind: "none" };

  const byTitleContained = resumes.filter((resume) => {
    const title = normalize(resume.title);
    return title.length >= 2 && text.includes(title);
  });
  if (byTitleContained.length === 1)
    return { kind: "selected", id: byTitleContained[0].id, title: byTitleContained[0].title };
  if (byTitleContained.length > 1) return { kind: "ambiguous", options: byTitleContained };

  const short = text.replace(/的简历$|简历$/g, "");
  if (short.length > 12 || GENERIC_NAMES.has(short)) return { kind: "none" };
  const byTitleContainsText = resumes.filter((resume) => {
    const title = normalize(resume.title);
    return title.length >= 2 && title.includes(short);
  });
  if (byTitleContainsText.length === 1)
    return {
      kind: "selected",
      id: byTitleContainsText[0].id,
      title: byTitleContainsText[0].title,
    };
  if (byTitleContainsText.length > 1) return { kind: "ambiguous", options: byTitleContainsText };
  return { kind: "none" };
};

/**
 * Extract a resume switch command (“换到张三的简历”), otherwise try to match the
 * whole message against resume titles.
 */
export const matchResumeFromMessage = (
  message: string,
  resumes: AssistantResumeOption[]
): ResumeMatch => {
  const trimmed = message.trim();
  if (!trimmed) return { kind: "none" };

  const command = trimmed.match(SWITCH_COMMAND_REGEX);
  if (command?.[1]) {
    const target = command[1].trim();
    const match = matchText(target, resumes);
    if (match.kind !== "none") return match;
  }

  return matchText(trimmed, resumes);
};

/** Is the message only a resume switch command (so it should not be sent to AI)? */
export const isResumeSwitchCommand = (message: string) =>
  SWITCH_COMMAND_REGEX.test(message.trim());
