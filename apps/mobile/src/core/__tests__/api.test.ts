import { describe, expect, it } from "vitest";
import {
  assistantErrorMessage,
  callAssistant,
  buildAssistantRequest,
  buildWebEndpoint,
  defaultSettings,
  isValidHttpUrl,
  normalizeBaseUrl,
  toAIConnection,
  validateSettings,
} from "../api";
import { createSampleResume } from "../resume";
import {
  allAssistantTargets,
  buildAssistantResumeContext,
} from "../contract";

const validSettings = () => ({
  ...defaultSettings(),
  webBaseUrl: "https://resume.example.com/",
  model: "deepseek-chat",
  apiKey: "sk-test",
});

describe("assistant API boundary", () => {
  it("normalizes URLs and builds the assistant endpoint", () => {
    expect(normalizeBaseUrl("http://10.0.2.2:5173///")).toBe("http://10.0.2.2:5173");
    expect(buildWebEndpoint("https://resume.example.com/")).toBe(
      "https://resume.example.com/api/assistant"
    );
    expect(isValidHttpUrl("https://x.test")).toBe(true);
    expect(isValidHttpUrl("ftp://x.test")).toBe(false);
    expect(isValidHttpUrl("not a url")).toBe(false);
  });

  it("requires a web URL, API key and model, without embedding a key", () => {
    expect(validateSettings(defaultSettings())).toBeTruthy();
    expect(validateSettings({ ...validSettings(), apiKey: "" })).toBeTruthy();
    expect(validateSettings({ ...validSettings(), model: "" })).toBeTruthy();
    expect(validateSettings(validSettings())).toBeNull();
  });

  it("builds the same payload contract as the web client", () => {
    const resume = createSampleResume();
    const context = buildAssistantResumeContext(resume);
    const targets = allAssistantTargets(context);
    const payload = buildAssistantRequest({
      settings: validSettings(),
      context,
      targets,
      instruction: "  改个人优势  ",
      jobDescription: "JD",
      previousDraft: null,
    });
    expect(payload.connection).toEqual({
      provider: "deepseek",
      protocol: "chat-completions",
      apiKey: "sk-test",
      model: "deepseek-chat",
      baseUrl: "https://api.deepseek.com/v1",
    });
    expect(payload.context.projects).toHaveLength(2);
    expect(payload.instruction).toBe("  改个人优势  ");
    expect(payload.previousDraft).toBeNull();
    expect(Object.keys(payload).sort()).toEqual([
      "connection",
      "context",
      "instruction",
      "jobDescription",
      "previousDraft",
      "targets",
    ]);
  });

  it("uses the provider preset unless overridden", () => {
    const connection = toAIConnection(validSettings());
    expect(connection.baseUrl).toBe("https://api.deepseek.com/v1");
    const overridden = toAIConnection({
      ...validSettings(),
      providerBaseUrl: "https://proxy.example.com/v1/",
    });
    expect(overridden.baseUrl).toBe("https://proxy.example.com/v1");
  });

  it("maps server error codes to actionable Chinese messages", () => {
    expect(assistantErrorMessage("timeout")).toContain("超时");
    expect(assistantErrorMessage("invalidOutput")).toContain("无法解析");
    expect(assistantErrorMessage(undefined, "自定义")).toBe("自定义");
  });

  it("posts to the web endpoint and returns the draft payload", async () => {
    const resume = createSampleResume();
    const context = buildAssistantResumeContext(resume);
    const targets = allAssistantTargets(context);
    const settings = validSettings();
    let seenUrl = "";
    let seenBody = "";
    const fetcher = (async (input: string, init?: RequestInit) => {
      seenUrl = input;
      seenBody = String(init?.body ?? "");
      return new Response(
        JSON.stringify({
          draft: {
            mode: "resume",
            jobTitle: "产品经理",
            summary: "摘要",
            operations: [{ target: "selfEvaluation", content: "新优势" }],
            questions: [],
            clarification: null,
          },
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const result = await callAssistant({
      settings,
      payload: buildAssistantRequest({
        settings,
        context,
        targets,
        instruction: "改优势",
        jobDescription: "",
        previousDraft: null,
      }),
      fetcher,
    });

    expect(seenUrl).toBe("https://resume.example.com/api/assistant");
    expect(JSON.parse(seenBody).instruction).toBe("改优势");
    expect(result.draft.operations).toHaveLength(1);
  });

  it("surfaces the server error code and status", async () => {
    const fetcher = (async () =>
      new Response(JSON.stringify({ code: "timeout" }), { status: 504 })) as unknown as typeof fetch;
    await expect(
      callAssistant({
        settings: validSettings(),
        payload: buildAssistantRequest({
          settings: validSettings(),
          context: {
            id: "r1",
            title: "t",
            selfEvaluation: "",
            projects: [],
            experiences: [],
          },
          targets: { selfEvaluation: true, projectIds: [], experienceIds: [] },
          instruction: "x",
          jobDescription: "",
          previousDraft: null,
        }),
        fetcher,
      })
    ).rejects.toMatchObject({ code: "timeout", status: 504 });
  });
});
