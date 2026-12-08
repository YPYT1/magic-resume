import type { ResumeData } from "../../types/resume";
import { ResumeImportError } from "../resume-import-schema";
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
} from "./types";

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const asString = (value: unknown): string =>
  typeof value === "string" ? value : "";

const truncate = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max)}…` : text;

const cloneResume = (resume: ResumeData): ResumeData =>
  typeof structuredClone === "function"
    ? structuredClone(resume)
    : (JSON.parse(JSON.stringify(resume)) as ResumeData);

/** Read one text field from the resume and keep only a bounded plain-text slice. */
const contextText = (html: string | undefined, max = ASSISTANT_LIMITS.maxContextFieldChars) =>
  truncate(richTextToPlainText(html), max);

/** Build the minimal, bounded resume context that may be sent to a model. */
export const buildAssistantResumeContext = (
  resume: ResumeData
): AssistantResumeContext => ({
  id: resume.id,
  title: truncate(resume.title, 200),
  selfEvaluation: contextText(resume.selfEvaluationContent),
  projects: resume.projects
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
  experiences: resume.experience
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

const stringArray = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

/**
 * Validate a resume context supplied by the browser. Only the prompt sees this
 * data, but it is still bounded and shape-checked so a malformed request cannot
 * grow the upstream payload without limit.
 */
export const validateAssistantContext = (value: unknown): AssistantResumeContext => {
  const context = asRecord(value);
  const id = asString(context.id).trim();
  if (!id || id.length > 200) throw new ResumeImportError("invalidRequest");

  const projects = Array.isArray(context.projects)
    ? context.projects.slice(0, ASSISTANT_LIMITS.maxResumeContextItems)
    : [];
  const experiences = Array.isArray(context.experiences)
    ? context.experiences.slice(0, ASSISTANT_LIMITS.maxResumeContextItems)
    : [];

  const readItems = <T>(
    items: unknown[],
    fields: readonly string[],
    map: (record: Record<string, unknown>) => T
  ): T[] =>
    items.map((item) => {
      const record = asRecord(item);
      const result: Record<string, string> = {};
      for (const field of fields) {
        result[field] = truncate(
          asString(record[field]).trim(),
          field === "id" ? 200 : ASSISTANT_LIMITS.maxContextFieldChars
        );
      }
      return map(result as unknown as Record<string, unknown>);
    });

  return {
    id,
    title: truncate(asString(context.title).trim(), 200),
    selfEvaluation: truncate(
      asString(context.selfEvaluation),
      ASSISTANT_LIMITS.maxContextFieldChars
    ),
    projects: readItems(
      projects,
      ["id", "name", "role", "date", "description"],
      (record) => ({
        id: asString(record.id),
        name: asString(record.name),
        role: asString(record.role),
        date: asString(record.date),
        description: asString(record.description),
      })
    ).filter((project) => project.id),
    experiences: readItems(
      experiences,
      ["id", "company", "position", "date", "details"],
      (record) => ({
        id: asString(record.id),
        company: asString(record.company),
        position: asString(record.position),
        date: asString(record.date),
        details: asString(record.details),
      })
    ).filter((experience) => experience.id),
  };
};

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
 * the resume context and the user's edit scope. Throws a resume-import error so
 * the route and the client share one error vocabulary.
 */
export const parseAssistantDraft = (
  value: unknown,
  context: AssistantResumeContext,
  targets: AssistantTargets
): AssistantDraft => {
  const draft = asRecord(value);
  if (draft.mode !== "resume") throw new ResumeImportError("invalidOutput", 502);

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
    if (!message || !options.length)
      throw new ResumeImportError("invalidOutput", 502);
    clarification = { message, options };
  }

  const rawOperations = Array.isArray(draft.operations) ? draft.operations : [];
  if (rawOperations.length > ASSISTANT_LIMITS.maxOperations)
    throw new ResumeImportError("invalidOutput", 502);

  const seen = new Set<string>();
  const operations: AssistantOperation[] = [];

  for (const item of rawOperations) {
    const record = asRecord(item);
    const target = record.target;
    if (target !== "selfEvaluation" && target !== "project" && target !== "experience")
      throw new ResumeImportError("invalidOutput", 502);

    const content = asString(record.content).trim();
    if (!content || content.length > ASSISTANT_LIMITS.maxOperationChars)
      throw new ResumeImportError("invalidOutput", 502);
    if (!/\S/.test(content)) throw new ResumeImportError("invalidOutput", 502);

    const operation: AssistantOperation = { target, content };
    if (target !== "selfEvaluation") {
      const id = asString(record.id).trim();
      if (!id) throw new ResumeImportError("invalidOutput", 502);
      if (target === "project" && !projectIds.has(id))
        throw new ResumeImportError("invalidOutput", 502);
      if (target === "experience" && !experienceIds.has(id))
        throw new ResumeImportError("invalidOutput", 502);
      operation.id = id;
    }

    // The server refuses anything the user did not put in scope; this is the
    // authoritative check even though the client re-validates before applying.
    if (!operationAllowed(operation, targets))
      throw new ResumeImportError("invalidOutput", 502);

    const key = targetKey(operation);
    if (seen.has(key)) throw new ResumeImportError("invalidOutput", 502);
    seen.add(key);
    operations.push(operation);
  }

  const requiresOperations = !clarification;
  if (requiresOperations && operations.length === 0)
    throw new ResumeImportError("invalidOutput", 502);
  if (clarification && operations.length > 0)
    throw new ResumeImportError("invalidOutput", 502);

  return { mode: "resume", jobTitle, summary, operations, questions, clarification };
};

/**
 * Apply a validated draft to a clone of the resume. Only the three permitted
 * fields are touched; identity, education, certificates and every other
 * project/experience field keep their exact value. The returned `data` is what
 * the UI passes to a single `updateResume` call.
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
      const project = next.projects.find((item) => item.id === operation.id);
      if (!project) continue;
      project.description = rich;
      data.projects = next.projects;
      sections.add("项目经历");
      continue;
    }
    if (operation.target === "experience") {
      const experience = next.experience.find((item) => item.id === operation.id);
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
  const projectNames = new Map(context.projects.map((project) => [project.id, project.name || "未命名项目"]));
  const experienceNames = new Map(
    context.experiences.map((experience) => [
      experience.id,
      [experience.company, experience.position].filter(Boolean).join(" · ") || "未命名工作经历",
    ])
  );

  return draft.operations.map((operation) => {
    if (operation.target === "selfEvaluation") return "个人优势";
    if (operation.target === "project")
      return `项目经历 · ${projectNames.get(operation.id ?? "") ?? "未知项目"}`;
    return `工作经历 · ${experienceNames.get(operation.id ?? "") ?? "未知经历"}`;
  });
};

/** A draft is stale once the underlying resume changed after it was generated. */
export const isDraftStale = (draftBaseUpdatedAt: string, resumeUpdatedAt: string) =>
  draftBaseUpdatedAt !== resumeUpdatedAt;

/** Build the read-only resume used by the preview and the exports. */
export const resumeFromDraft = (resume: ResumeData, draft: AssistantDraft) =>
  applyDraftToResume(resume, draft).resume;
