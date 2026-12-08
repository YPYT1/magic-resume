import { describe, expect, it } from "vitest";
import {
  ContractError,
  allAssistantTargets,
  applyDraftToResume,
  buildAssistantResumeContext,
  isDraftExpired,
  isDraftStale,
  parseAssistantDraft,
  scopedAssistantContext,
} from "../contract";
import { createSampleResume } from "../resume";
import type { AssistantDraft } from "../types";

const makeDraft = (overrides: Partial<AssistantDraft> = {}): AssistantDraft => ({
  mode: "resume",
  jobTitle: "产品经理",
  summary: "调整个人优势",
  operations: [{ target: "selfEvaluation", content: "新的个人优势" }],
  questions: [],
  clarification: null,
  ...overrides,
});

describe("assistant contract", () => {
  it("builds a minimal bounded context and enforces scope", () => {
    const resume = createSampleResume();
    const context = buildAssistantResumeContext(resume);
    expect(context.projects).toHaveLength(2);
    expect(context.experiences).toHaveLength(1);
    expect(context.selfEvaluation).toContain("5 年");

    const scoped = scopedAssistantContext(context, {
      selfEvaluation: false,
      projectIds: [context.projects[1]!.id],
      experienceIds: [],
    });
    expect(scoped.selfEvaluation).toBe("");
    expect(scoped.projects).toHaveLength(1);
    expect(scoped.experiences).toHaveLength(0);
  });

  it("accepts a draft inside the selected scope", () => {
    const resume = createSampleResume();
    const context = buildAssistantResumeContext(resume);
    const targets = allAssistantTargets(context);
    const parsed = parseAssistantDraft(makeDraft(), context, targets);
    expect(parsed.operations).toHaveLength(1);
    expect(parsed.mode).toBe("resume");
  });

  it("rejects operations outside the user's scope", () => {
    const resume = createSampleResume();
    const context = buildAssistantResumeContext(resume);
    const targets = {
      selfEvaluation: true,
      projectIds: [],
      experienceIds: [],
    };
    expect(() =>
      parseAssistantDraft(
        makeDraft({
          operations: [
            { target: "project", id: context.projects[0]!.id, content: "改项目" },
          ],
        }),
        context,
        targets
      )
    ).toThrow(ContractError);
  });

  it("rejects unknown project ids and empty drafts", () => {
    const resume = createSampleResume();
    const context = buildAssistantResumeContext(resume);
    const targets = allAssistantTargets(context);
    expect(() =>
      parseAssistantDraft(
        makeDraft({
          operations: [{ target: "project", id: "missing", content: "x" }],
        }),
        context,
        targets
      )
    ).toThrow(ContractError);
    expect(() =>
      parseAssistantDraft(makeDraft({ operations: [] }), context, targets)
    ).toThrow(ContractError);
  });

  it("accepts clarification without operations and rejects mixing both", () => {
    const resume = createSampleResume();
    const context = buildAssistantResumeContext(resume);
    const targets = allAssistantTargets(context);
    const clarification = {
      message: "你指的是哪个项目？",
      options: [{ id: context.projects[0]!.id, label: context.projects[0]!.name }],
    };
    expect(
      parseAssistantDraft(
        makeDraft({ operations: [], clarification }),
        context,
        targets
      ).clarification?.options
    ).toHaveLength(1);
    expect(() =>
      parseAssistantDraft(makeDraft({ clarification }), context, targets)
    ).toThrow(ContractError);
  });

  it("applies only permitted fields and leaves identity/education untouched", () => {
    const resume = createSampleResume();
    const context = buildAssistantResumeContext(resume);
    const draft = makeDraft({
      operations: [
        { target: "selfEvaluation", content: "- 新优势一\n- 新优势二" },
        {
          target: "project",
          id: context.projects[0]!.id,
          content: "新的项目描述",
        },
        {
          target: "experience",
          id: context.experiences[0]!.id,
          content: "新的工作描述",
        },
      ],
    });
    const { resume: next, result } = applyDraftToResume(resume, draft);

    expect(next.basic).toEqual(resume.basic);
    expect(next.education).toEqual(resume.education);
    expect(next.selfEvaluationContent).toContain("<li>新优势一</li>");
    expect(next.projects[0]!.description).toBe("<p>新的项目描述</p>");
    expect(next.projects[1]).toEqual(resume.projects[1]);
    expect(next.experience[0]!.details).toBe("<p>新的工作描述</p>");
    expect(result.sections.sort()).toEqual(["个人优势", "工作经历", "项目经历"]);

    // The source resume must not be mutated.
    expect(resume.selfEvaluationContent).toContain("5 年");
  });

  it("detects stale and expired drafts", () => {
    expect(isDraftStale("a", "b")).toBe(true);
    expect(isDraftStale("a", "a")).toBe(false);
    const now = Date.parse("2026-01-01T00:00:00.000Z");
    expect(isDraftExpired("2026-01-01T01:00:00.000Z", now)).toBe(false);
    expect(isDraftExpired("2025-12-31T08:00:00.000Z", now)).toBe(true);
    expect(isDraftExpired("not-a-date", now)).toBe(true);
  });
});
