/**
 * Resume and assistant contracts shared by the Expo app.
 *
 * These shapes mirror `src/types/resume.ts` and `src/lib/assistant/types.ts`
 * in the web project. Keep them in sync when the web contract changes: the
 * mobile app talks to the same `POST /api/assistant` endpoint.
 */

export const ASSISTANT_LIMITS = {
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
  draftTtlMs: 6 * 60 * 60 * 1000,
} as const;

export interface Project {
  id: string;
  name: string;
  role: string;
  date: string;
  description: string;
  visible?: boolean;
  link?: string;
  linkLabel?: string;
}

export interface Experience {
  id: string;
  company: string;
  position: string;
  date: string;
  details: string;
  visible?: boolean;
}

export interface Education {
  id: string;
  school: string;
  major: string;
  degree: string;
  startDate: string;
  endDate: string;
  gpa?: string;
  description?: string;
  visible?: boolean;
}

export interface BasicInfo {
  name: string;
  title: string;
  email: string;
  phone: string;
  location: string;
  employementStatus?: string;
  birthDate?: string;
  photo?: string;
  [key: string]: unknown;
}

export interface GlobalSettings {
  themeColor?: string;
  fontFamily?: string;
  baseFontSize?: number;
  pagePadding?: number;
  [key: string]: unknown;
}

export interface ResumeData {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  templateId?: string | null;
  basic: BasicInfo;
  education: Education[];
  experience: Experience[];
  projects: Project[];
  certificates: unknown[];
  customData: Record<string, unknown[]>;
  skillContent: string;
  selfEvaluationContent: string;
  menuSections?: unknown[];
  globalSettings?: GlobalSettings;
  [key: string]: unknown;
}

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

export interface AssistantResumeContext {
  id: string;
  title: string;
  selfEvaluation: string;
  projects: AssistantProjectSummary[];
  experiences: AssistantExperienceSummary[];
}

export interface AssistantTargets {
  selfEvaluation: boolean;
  projectIds: string[];
  experienceIds: string[];
}

export type AssistantOperationTarget = "selfEvaluation" | "project" | "experience";

export interface AssistantOperation {
  target: AssistantOperationTarget;
  id?: string;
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

export interface AssistantApplyResult {
  data: Partial<{
    projects: Project[];
    experience: Experience[];
    selfEvaluationContent: string;
  }>;
  sections: Array<"个人优势" | "项目经历" | "工作经历">;
}

export interface AIConnection {
  provider: string;
  protocol: string;
  apiKey: string;
  model: string;
  baseUrl: string;
}

export interface AssistantRequestPayload {
  connection: AIConnection;
  context: AssistantResumeContext;
  targets: AssistantTargets;
  instruction: string;
  jobDescription: string;
  previousDraft: AssistantDraft | null;
}

/** Providers and default protocol / base URL supported by the web server. */
export const AI_PROVIDER_PRESETS = {
  deepseek: {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    protocol: "chat-completions",
    modelHint: "deepseek-chat",
  },
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    protocol: "chat-completions",
    modelHint: "gpt-4o-mini",
  },
  gemini: {
    label: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com",
    protocol: "gemini",
    modelHint: "gemini-flash-latest",
  },
  anthropic: {
    label: "Anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    protocol: "anthropic",
    modelHint: "claude-sonnet-4-5",
  },
  qwen: {
    label: "Qwen",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    protocol: "chat-completions",
    modelHint: "qwen-plus",
  },
  doubao: {
    label: "Doubao",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    protocol: "chat-completions",
    modelHint: "",
  },
} as const;

export type AIProviderKey = keyof typeof AI_PROVIDER_PRESETS;
