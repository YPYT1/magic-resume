import test from "node:test";
import assert from "node:assert/strict";
import { createModelProfile } from "../src/config/ai-models";
import { initialResumeState } from "../src/config/initialResumeData";
import type { ResumeData } from "../src/types/resume";
import {
  allAssistantTargets,
  buildAssistantResumeContext,
} from "../src/lib/assistant/contract";
import { handleAssistantRequest } from "../src/lib/server/assistant";

const resume: ResumeData = {
  ...initialResumeState,
  id: "resume-route-test",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  templateId: "classic",
};
const context = buildAssistantResumeContext(resume);
const targets = allAssistantTargets(context);
const connection = {
  ...createModelProfile("deepseek", "fixture"),
  apiKey: "fixture-private-key",
  model: "fixture-chat",
};

const chatResponse = (content: string) => ({
  choices: [{ finish_reason: "stop", message: { content } }],
});

const requestOf = (body: Record<string, unknown>) =>
  new Request("http://localhost/api/assistant", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      connection,
      context,
      targets,
      instruction: "把个人优势写得更适合产品经理岗位",
      jobDescription: "负责 B 端产品规划与跨团队推进，重视上线验收。",
      ...body,
    }),
  });

const validDraft = {
  mode: "resume",
  jobTitle: "产品经理",
  summary: "只修改个人优势",
  clarification: null,
  operations: [{ target: "selfEvaluation", content: "- 有 B 端产品规划经验" }],
  questions: [],
};

test("assistant route sends a bounded prompt and returns a validated draft", async () => {
  let upstreamBody = "";
  const response = await handleAssistantRequest(requestOf({}), (async (_url, options) => {
    upstreamBody = String(options?.body ?? "");
    return Response.json(
      chatResponse("```json\n" + JSON.stringify(validDraft) + "\n```")
    );
  }) as typeof fetch);

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.draft.operations[0].target, "selfEvaluation");
  assert.equal(body.draft.operations[0].id, undefined);

  assert.ok(upstreamBody.includes("把个人优势写得更适合产品经理岗位"));
  assert.ok(upstreamBody.includes("负责 B 端产品规划与跨团队推进"));
  assert.ok(upstreamBody.includes("抖音创作者中台"));
  assert.ok(upstreamBody.includes("p1"));
  // Identity and education stay out of the model payload.
  assert.ok(!upstreamBody.includes("13800138000"));
  assert.ok(!upstreamBody.includes("北京大学"));
  assert.ok(!upstreamBody.includes(connection.apiKey));
});

test("assistant route rejects operations outside the selected scope", async () => {
  const scoped = {
    selfEvaluation: false,
    projectIds: ["p1"],
    experienceIds: [],
  };
  const response = await handleAssistantRequest(
    requestOf({
      targets: scoped,
      previousDraft: undefined,
    }),
    (async () =>
      Response.json(
        chatResponse(
          JSON.stringify({
            ...validDraft,
            operations: [{ target: "selfEvaluation", content: "越权修改" }],
          })
        )
      )) as typeof fetch
  );
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "invalidOutput");
});

test("assistant route rejects unknown project ids from the model", async () => {
  const response = await handleAssistantRequest(requestOf({}), (async () =>
    Response.json(
      chatResponse(
        JSON.stringify({
          ...validDraft,
          operations: [{ target: "project", id: "not-a-project", content: "x" }],
        })
      )
    )) as typeof fetch);
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "invalidOutput");
});

test("assistant route accepts a clarification without operations", async () => {
  const response = await handleAssistantRequest(requestOf({}), (async () =>
    Response.json(
      chatResponse(
        JSON.stringify({
          mode: "resume",
          jobTitle: "",
          summary: "需要确认",
          operations: [],
          questions: [],
          clarification: {
            message: "有两个相关项目，请选择",
            options: [
              { id: "p1", label: "抖音创作者中台" },
              { id: "p3", label: "前端监控平台" },
            ],
          },
        })
      )
    )) as typeof fetch);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.draft.operations.length, 0);
  assert.equal(body.draft.clarification.options.length, 2);
});

test("assistant route validates a previous draft before using it", async () => {
  let called = 0;
  const response = await handleAssistantRequest(
    requestOf({
      previousDraft: {
        mode: "resume",
        summary: "stale",
        clarification: null,
        questions: [],
        operations: [{ target: "project", id: "gone", content: "x" }],
      },
    }),
    (async () => {
      called++;
      return Response.json(chatResponse(JSON.stringify(validDraft)));
    }) as typeof fetch
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "invalidRequest");
  assert.equal(called, 0);
});

test("assistant route requires an instruction or job description", async () => {
  const response = await handleAssistantRequest(
    requestOf({ instruction: "", jobDescription: "" }),
    (async () => {
      throw new Error("upstream should not be called");
    }) as typeof fetch
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "invalidRequest");
});

test("assistant route maps empty model content to emptyOutput", async () => {
  const response = await handleAssistantRequest(requestOf({}), (async () =>
    Response.json(chatResponse("   "))) as typeof fetch);
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "emptyOutput");
});

test("assistant route rejects malformed model JSON", async () => {
  const response = await handleAssistantRequest(requestOf({}), (async () =>
    Response.json(chatResponse("not json at all"))) as typeof fetch);
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "invalidOutput");
});
