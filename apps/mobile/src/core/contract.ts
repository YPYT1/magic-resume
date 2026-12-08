/**
 * Assistant contract ported from the web project (`src/lib/assistant/contract.ts`).
 *
 * The server remains authoritative; this module lets the mobile app build the
 * minimal context, validate model output before showing it, and apply a draft
 * exactly like the web client does.
 */
import { richTextToPlainText, textToRichText } from "./text";
import {
  ASSISTANT_LIMITS,
  type AssistantApplyResult,
  type AssistantDraft,
  type AssistantExperienceSummary,
  type AssistantOperation,
  type AssistantProjectSummary,
  type AssistantResumeContext,
  type AssistantTargets,
  type ResumeData,
} from "./types";

export class ContractError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status = 400) {
    super(code);
    this.name = "ContractError";
    this.code = code;
    this.status = status;
  }
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const asString = (value: unknown): string => (typeof value === "string" ? value : "");

const truncate = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max)}…` : text;

export const cloneResume = (resume: ResumeData): ResumeData =>
  typeof structuredClone === "function"
    ? structuredClone(resume)
    : (JSON.parse(JSON.stringify(resume)) as ResumeData);

const contextText = (
  html: string | undefined,
  max = ASSISTANT_LIMITS.maxContextFieldChars
) => truncate(richTextToPlainText(html), max);

/** Build the minimal, bounded resume context that may be sent to a model. */
export const buildAssistantResumeContext = (
  resume: ResumeData
): AssistantResumeContext => ({
  id: resume.id,
  title: truncate(resume.title, 200),
  selfEvaluation: contextText(resume.selfEvaluationContent),
  projects: (resume.projects ?? [])
    .slice(0, ASSISTANT_LIMITS.maxResumeContextItems)
    .map(
      (project): AssistantProjectSummary => ({
        id: project.id,
        name: truncate(project.name, 200),
        role: truncate(project.role, 200),
        date: truncate(project.date, 100),
        description: contextText(project.description),
      })
    ),
  experiences: (resume.experience ?? [])
    .slice(0, ASSISTANT_LIMITS.maxResumeContextItems)
    .map(
      (experience): AssistantExperienceSummary => ({
        id: experience.id,
        company: truncate(experience.company, 200),
        position: truncate(experience.position, 200),
        date: truncate(experience.date, 100),
        details: contextText(experience.details),
      })
    ),
});

/** Every editable target is allowed when the caller supplies no narrower scope. */
export const allAssistantTargets = (
  context: AssistantResumeContext
): AssistantTargets => ({
  selfEvaluation: true,
  projectIds: context.projects.map((project) => project.id),
  experienceIds: context.experiences.map((experience) => experience.id),
});

/** Keep only the material the user put in scope; nothing else leaves the device. */
export const scopedAssistantContext = (
  context: AssistantResumeContext,
  targets: AssistantTargets
): AssistantResumeContext => ({
  ...context,
  selfEvaluation: targets.selfEvaluation ? context.selfEvaluation : "",
  projects: context.projects.filter((project) =>
    targets.projectIds.includes(project.id)
  ),
  experiences: context.experiences.filter((experience) =>
    targets.experienceIds.includes(experience.id)
  ),
});

const stringArray = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

/** Validate the user-selected edit scope against the supplied resume context. */
export const validateAssistantTargets = (
  value: unknown,
  context: AssistantResumeContext
): AssistantTargets => {
  if (value === undefined || value === null) return allAssistantTargets(context);
  const targets = asRecord(value);
  const projectIds = new Set(context.projects.map((project) => project.id));
  const experienceIds = new Set(context.experiences.map((experience) => experience.id));

  const known = (ids: string[], allowed: Set<string>) =>
    Array.from(new Set(ids.filter((id) => allowed.has(id))));

  return {
    selfEvaluation: targets.selfEvaluation !== false,
    projectIds: known(stringArray(targets.projectIds), projectIds),
    experienceIds: known(stringArray(targets.experienceIds), experienceIds),
  };
};

const targetKey = (operation: AssistantOperation) =>
  operation.target === "selfEvaluation"
    ? "selfEvaluation"
    : `${operation.target}:${operation.id ?? ""}`;

const operationAllowed = (operation: AssistantOperation, targets: AssistantTargets) => {
  if (operation.target === "selfEvaluation") return targets.selfEvaluation;
  if (operation.target === "project")
    return !!operation.id && targets.projectIds.includes(operation.id);
  return !!operation.id && targets.experienceIds.includes(operation.id);
};

/**
 * Parse and validate a draft (model output or a restored local draft) against
 * the resume context and the user's edit scope.
 */
export const parseAssistantDraft = (
  value: unknown,
  context: AssistantResumeContext,
  targets: AssistantTargets
): AssistantDraft => {
  const draft = asRecord(value);
  if (draft.mode !== "resume") throw new ContractError("invalidOutput", 502);

  const jobTitle = truncate(asString(draft.jobTitle).trim(), 200);
  const summary = truncate(asString(draft.summary).trim(), ASSISTANT_LIMITS.maxSummaryChars);
  const questions = Array.isArray(draft.questions)
    ? draft.questions
        .filter((question): question is string => typeof question === "string")
        .map((question) => truncate(question.trim(), ASSISTANT_LIMITS.maxQuestionChars))
        .filter(Boolean)
        .slice(0, ASSISTANT_LIMITS.maxQuestions)
    : [];

  const projectIds = new Set(context.projects.map((project) => project.id));
  const experienceIds = new Set(context.experiences.map((experience) => experience.id));

  let clarification: AssistantDraft["clarification"] = null;
  if (draft.clarification !== undefined && draft.clarification !== null) {
    const raw = asRecord(draft.clarification);
    const message = truncate(asString(raw.message).trim(), ASSISTANT_LIMITS.maxSummaryChars);
    const options = Array.isArray(raw.options)
      ? raw.options
          .map((option) => {
            const record = asRecord(option);
            return {
              id: asString(record.id).trim(),
              label: truncate(asString(record.label).trim(), 200),
            };
          })
          .filter(
            (option) =>
              option.id &&
              option.label &&
              (projectIds.has(option.id) || experienceIds.has(option.id))
          )
          .slice(0, ASSISTANT_LIMITS.maxClarificationOptions)
      : [];
    if (!message || !options.length) throw new ContractError("invalidOutput", 502);
    clarification = { message, options };
  }

  const rawOperations = Array.isArray(draft.operations) ? draft.operations : [];
  if (rawOperations.length > ASSISTANT_LIMITS.maxOperations)
    throw new ContractError("invalidOutput", 502);

  const seen = new Set<string>();
  const operations: AssistantOperation[] = [];

  for (const item of rawOperations) {
    const record = asRecord(item);
    const target = record.target;
    if (target !== "selfEvaluation" && target !== "project" && target !== "experience")
      throw new ContractError("invalidOutput", 502);

    const content = asString(record.content).trim();
    if (!content || content.length > ASSISTANT_LIMITS.maxOperationChars)
      throw new ContractError("invalidOutput", 502);
    if (!/\S/.test(content)) throw new ContractError("invalidOutput", 502);

    const operation: AssistantOperation = { target, content };
    if (target !== "selfEvaluation") {
      const id = asString(record.id).trim();
      if (!id) throw new ContractError("invalidOutput", 502);
      if (target === "project" && !projectIds.has(id))
        throw new ContractError("invalidOutput", 502);
      if (target === "experience" && !experienceIds.has(id))
        throw new ContractError("invalidOutput", 502);
      operation.id = id;
    }

    if (!operationAllowed(operation, targets))
      throw new ContractError("invalidOutput", 502);

    const key = targetKey(operation);
    if (seen.has(key)) throw new ContractError("invalidOutput", 502);
    seen.add(key);
    operations.push(operation);
  }

  const requiresOperations = !clarification;
  if (requiresOperations && operations.length === 0)
    throw new ContractError("invalidOutput", 502);
  if (clarification && operations.length > 0)
    throw new ContractError("invalidOutput", 502);

  return { mode: "resume", jobTitle, summary, operations, questions, clarification };
};

/**
 * Apply a validated draft to a clone of the resume. Only the three permitted
 * fields are touched; identity, education, certificates and every other field
 * keep their exact value.
 */
export const applyDraftToResume = (
  resume: ResumeData,
  draft: AssistantDraft
): { resume: ResumeData; result: AssistantApplyResult } => {
  const next = cloneResume(resume);
  const sections = new Set<AssistantApplyResult["sections"][number]>();
  const data: AssistantApplyResult["data"] = {};

  for (const operation of draft.operations) {
    const rich = textToRichText(operation.content);
    if (operation.target === "selfEvaluation") {
      next.selfEvaluationContent = rich;
      data.selfEvaluationContent = rich;
      sections.add("个人优势");
      continue;
    }
    if (operation.target === "project") {
      const project = (next.projects ?? []).find((item) => item.id === operation.id);
      if (!project) continue;
      project.description = rich;
      data.projects = next.projects;
      sections.add("项目经历");
      continue;
    }
    if (operation.target === "experience") {
      const experience = (next.experience ?? []).find((item) => item.id === operation.id);
      if (!experience) continue;
      experience.details = rich;
      data.experience = next.experience;
      sections.add("工作经历");
    }
  }

  return { resume: next, result: { data, sections: Array.from(sections) } };
};

/** Short human labels for the draft card; never includes full model output. */
export const describeDraftScope = (
  context: AssistantResumeContext,
  draft: AssistantDraft
): string[] => {
  const projectNames = new Map(
    context.projects.map((project) => [project.id, project.name || "未命名项目"])
  );
  const experienceNames = new Map(
    context.experiences.map((experience) => [
      experience.id,
      [experience.company, experience.position].filter(Boolean).join(" · ") ||
        "未命名工作经历",
    ])
  );

  return draft.operations.map((operation) => {
    if (operation.target === "selfEvaluation") return "个人优势";
    if (operation.target === "project")
      return `项目经历 · ${projectNames.get(operation.id ?? "") ?? "未知项目"}`;
    return `工作经历 · ${experienceNames.get(operation.id ?? "") ?? "未知经历"}`;
  });
};

/** Plain-text “before” value for one draft operation. */
export const currentTextForOperation = (
  resume: ResumeData,
  operation: AssistantOperation
): string => {
  if (operation.target === "selfEvaluation")
    return richTextToPlainText(resume.selfEvaluationContent);
  if (operation.target === "project") {
    const project = (resume.projects ?? []).find((item) => item.id === operation.id);
    return richTextToPlainText(project?.description);
  }
  const experience = (resume.experience ?? []).find((item) => item.id === operation.id);
  return richTextToPlainText(experience?.details);
};

/** A draft is stale once the underlying resume changed after it was generated. */
export const isDraftStale = (draftBaseUpdatedAt: string, resumeUpdatedAt: string) =>
  draftBaseUpdatedAt !== resumeUpdatedAt;

export const isDraftExpired = (createdAt: string, now = Date.now()) => {
  const created = Date.parse(createdAt);
  return !Number.isFinite(created) || now - created > ASSISTANT_LIMITS.draftTtlMs;
};

/** Build the read-only resume used by the preview and the exports. */
export const resumeFromDraft = (resume: ResumeData, draft: AssistantDraft) =>
  applyDraftToResume(resume, draft).resume;
