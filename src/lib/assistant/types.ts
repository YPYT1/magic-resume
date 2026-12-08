/**
 * Shared contract for the AI resume assistant (task RA-01).
 *
 * The client, the server route and the tests all import these definitions so a
 * model response is validated against the same shape everywhere. Content is
 * plain text on the wire; conversion to safe rich text happens in
 * `contract.ts` before it reaches a resume field.
 */

export const ASSISTANT_LIMITS = {
  /** Bounded request body for the assistant endpoint (not the PDF import size). */
  maxRequestBytes: 256 * 1024,
  maxJobDescriptionChars: 12_000,
  maxInstructionChars: 4_000,
  maxResumeContextItems: 40,
  maxContextFieldChars: 2_000,
  maxOperations: 40,
  maxOperationChars: 6_000,
  maxQuestions: 5,
  maxQuestionChars: 300,
  maxSummaryChars: 500,
  maxClarificationOptions: 8,
  /** A draft is discarded after this long when restored from local storage. */
  draftTtlMs: 6 * 60 * 60 * 1000,
} as const;

export interface AssistantProjectSummary {
  id: string;
  name: string;
  role: string;
  date: string;
  description: string;
}

export interface AssistantExperienceSummary {
  id: string;
  company: string;
  position: string;
  date: string;
  details: string;
}

/** The smallest useful slice of a resume sent to the model. */
export interface AssistantResumeContext {
  id: string;
  title: string;
  selfEvaluation: string;
  projects: AssistantProjectSummary[];
  experiences: AssistantExperienceSummary[];
}

/** Edit scope chosen by the user before a request; also enforced server-side. */
export interface AssistantTargets {
  selfEvaluation: boolean;
  projectIds: string[];
  experienceIds: string[];
}

export type AssistantOperationTarget = "selfEvaluation" | "project" | "experience";

export interface AssistantOperation {
  target: AssistantOperationTarget;
  /** Present for project and experience operations. */
  id?: string;
  /** Plain text; bullets start with "- ". */
  content: string;
}

export interface AssistantClarificationOption {
  id: string;
  label: string;
}

export interface AssistantClarification {
  message: string;
  options: AssistantClarificationOption[];
}

export interface AssistantDraft {
  mode: "resume";
  jobTitle: string;
  summary: string;
  operations: AssistantOperation[];
  questions: string[];
  clarification: AssistantClarification | null;
}

/** Result of applying a draft, kept separate so the pure step is testable. */
export interface AssistantApplyResult {
  data: Partial<{
    projects: import("../../types/resume").Project[];
    experience: import("../../types/resume").Experience[];
    selfEvaluationContent: string;
  }>;
  sections: Array<"个人优势" | "项目经历" | "工作经历">;
}
