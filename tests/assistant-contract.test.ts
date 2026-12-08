import test from "node:test";
import assert from "node:assert/strict";
import { initialResumeState } from "../src/config/initialResumeData";
import type { ResumeData } from "../src/types/resume";
import {
  allAssistantTargets,
  applyDraftToResume,
  buildAssistantResumeContext,
  isDraftStale,
  parseAssistantDraft,
  resumeFromDraft,
  validateAssistantContext,
  validateAssistantTargets,
} from "../src/lib/assistant/contract";
import { richTextToPlainText, textToRichText } from "../src/lib/assistant/text";
import { matchResumeFromMessage } from "../src/lib/assistant/selection";
import type { AssistantDraft } from "../src/lib/assistant/types";

const resume: ResumeData = {
  ...initialResumeState,
  id: "resume-1",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  templateId: "classic",
};

const context = buildAssistantResumeContext(resume);
const targets = allAssistantTargets(context);

const draftOf = (value: unknown) => parseAssistantDraft(value, context, targets);

test("context exposes stable ids and plain text only", () => {
  assert.equal(context.id, "resume-1");
  assert.deepEqual(
    context.projects.map((project) => project.id),
    ["p1", "p2", "p3"]
  );
  assert.deepEqual(
    context.experiences.map((experience) => experience.id),
    ["1"]
  );
  const serialized = JSON.stringify(context);
  assert.equal(serialized.includes("<li>"), false);
  assert.equal(serialized.includes("13800138000"), false);
  assert.equal(serialized.includes("zhangsan@example.com"), false);
});

test("client-supplied context is bounded and shape-checked", () => {
  const sanitized = validateAssistantContext({
    id: "r",
    title: "t",
    selfEvaluation: "x".repeat(10_000),
    projects: [{ id: "a", name: "n", role: "r", date: "d", description: "x".repeat(10_000) }],
    experiences: [],
    basic: { phone: "secret" },
  });
  assert.ok(sanitized.selfEvaluation.length <= 2_001);
  assert.ok(sanitized.projects[0].description.length <= 2_001);
  assert.equal("basic" in sanitized, false);
  assert.throws(() => validateAssistantContext({ id: "" }));
});

test("a self-evaluation draft changes exactly one field", () => {
  const draft = draftOf({
    mode: "resume",
    jobTitle: "",
    summary: "只改个人优势",
    clarification: null,
    operations: [
      { target: "selfEvaluation", content: "- 强调跨团队推进\n- 突出上线验收" },
    ],
    questions: [],
  });

  const { resume: next, result } = applyDraftToResume(resume, draft);
  assert.deepEqual(result.sections, ["个人优势"]);
  assert.deepEqual(result.data.projects, undefined);
  assert.deepEqual(result.data.experience, undefined);
  assert.notEqual(next.selfEvaluationContent, resume.selfEvaluationContent);
  assert.match(next.selfEvaluationContent, /<ul><li>强调跨团队推进<\/li>/);
  assert.deepEqual(next.basic, resume.basic);
  assert.deepEqual(next.education, resume.education);
  assert.deepEqual(next.projects, resume.projects);
  assert.deepEqual(next.experience, resume.experience);
  assert.equal(next.id, resume.id);
  assert.equal(next.templateId, resume.templateId);
});

test("project edits preserve every other project field and item order", () => {
  const draft = draftOf({
    mode: "resume",
    jobTitle: "产品经理",
    summary: "改项目",
    clarification: null,
    operations: [
      { target: "project", id: "p2", content: "- 负责开发者工具的增长与留存" },
    ],
    questions: [],
  });
  const { resume: next, result } = applyDraftToResume(resume, draft);

  assert.deepEqual(next.projects.map((project) => project.id), ["p1", "p2", "p3"]);
  assert.equal(next.projects[1].name, resume.projects[1].name);
  assert.equal(next.projects[1].role, resume.projects[1].role);
  assert.equal(next.projects[1].date, resume.projects[1].date);
  assert.equal(next.projects[1].visible, resume.projects[1].visible);
  assert.match(next.projects[1].description, /负责开发者工具/);
  assert.deepEqual(next.projects[0], resume.projects[0]);
  assert.deepEqual(next.projects[2], resume.projects[2]);
  assert.deepEqual(result.data?.projects?.map((project) => project.id), ["p1", "p2", "p3"]);
});

test("work-experience edits target the stable id, not an array index", () => {
  const draft = draftOf({
    mode: "resume",
    jobTitle: "",
    summary: "改工作",
    clarification: null,
    operations: [
      { target: "experience", id: "1", content: "- 负责创作者平台整体体验" },
    ],
    questions: [],
  });
  const { resume: next } = applyDraftToResume(resume, draft);
  assert.equal(next.experience[0].company, "字节跳动");
  assert.equal(next.experience[0].position, "高级前端工程师");
  assert.equal(next.experience[0].date, resume.experience[0].date);
  assert.match(next.experience[0].details, /创作者平台整体体验/);
});

test("operations outside the user's scope are rejected", () => {
  const limited = validateAssistantTargets(
    { selfEvaluation: false, projectIds: ["p1"], experienceIds: [] },
    context
  );
  assert.throws(
    () =>
      parseAssistantDraft(
        {
          mode: "resume",
          summary: "越权",
          operations: [
            { target: "selfEvaluation", content: "不应被接受" },
          ],
          questions: [],
          clarification: null,
        },
        context,
        limited
      ),
    /invalidOutput/
  );
  assert.throws(
    () =>
      parseAssistantDraft(
        {
          mode: "resume",
          summary: "越权",
          operations: [{ target: "project", id: "p3", content: "不应被接受" }],
          questions: [],
          clarification: null,
        },
        context,
        limited
      ),
    /invalidOutput/
  );
});

test("unknown ids, duplicate targets, and malformed modes are rejected", () => {
  const base = {
    mode: "resume",
    summary: "s",
    clarification: null,
    questions: [],
  };
  assert.throws(
    () => draftOf({ ...base, operations: [{ target: "project", id: "missing", content: "x" }] }),
    /invalidOutput/
  );
  assert.throws(
    () =>
      draftOf({
        ...base,
        operations: [
          { target: "selfEvaluation", content: "a" },
          { target: "selfEvaluation", content: "b" },
        ],
      }),
    /invalidOutput/
  );
  assert.throws(
    () => draftOf({ ...base, mode: "example", operations: [] }),
    /invalidOutput/
  );
  assert.throws(
    () => draftOf({ ...base, operations: [] }),
    /invalidOutput/
  );
});

test("clarification is accepted only without operations", () => {
  const clarificationDraft = draftOf({
    mode: "resume",
    jobTitle: "",
    summary: "需要确认",
    clarification: {
      message: "有两个相关项目，请选择",
      options: [
        { id: "p1", label: "抖音创作者中台" },
        { id: "p3", label: "前端监控平台" },
      ],
    },
    operations: [],
    questions: [],
  });
  assert.equal(clarificationDraft.operations.length, 0);
  assert.equal(clarificationDraft.clarification?.options.length, 2);

  assert.throws(
    () =>
      draftOf({
        mode: "resume",
        summary: "混合",
        clarification: {
          message: "m",
          options: [{ id: "p1", label: "项目" }],
        },
        operations: [{ target: "selfEvaluation", content: "x" }],
        questions: [],
      }),
    /invalidOutput/
  );

  assert.throws(
    () =>
      draftOf({
        mode: "resume",
        summary: "坏澄清",
        clarification: {
          message: "m",
          options: [{ id: "other-resume", label: "不存在" }],
        },
        operations: [],
        questions: [],
      }),
    /invalidOutput/
  );
});

test("plain text becomes escaped rich text", () => {
  const html = textToRichText(
    "第一段 <script>alert(1)</script>\n- 要点 **加粗**\n- 第二点"
  );
  assert.equal(html.includes("<script>"), false);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<ul><li>要点 <strong>加粗<\/strong><\/li><li>第二点<\/li><\/ul>/);
  assert.equal(
    richTextToPlainText("<p>第一段</p><ul><li>要点</li><li>第二点</li></ul>"),
    "第一段\n- 要点\n- 第二点"
  );
});

test("preview resume is a clone, never the live resume object", () => {
  const draft = draftOf({
    mode: "resume",
    summary: "s",
    clarification: null,
    operations: [{ target: "selfEvaluation", content: "新优势" }],
    questions: [],
  });
  const preview = resumeFromDraft(resume, draft);
  assert.notEqual(preview, resume);
  preview.projects.push(preview.projects[0]);
  assert.equal(resume.projects.length, 3);
});

test("draft staleness compares the resume version captured at generation", () => {
  assert.equal(isDraftStale("2026-01-02T00:00:00.000Z", "2026-01-02T00:00:00.000Z"), false);
  assert.equal(isDraftStale("2026-01-02T00:00:00.000Z", "2026-01-03T00:00:00.000Z"), true);
});

test("resume selection matches names and reports same-name ambiguity", () => {
  const options = [
    { id: "a", title: "张三的简历" },
    { id: "b", title: "张三的简历" },
    { id: "c", title: "李四的产品简历" },
  ];
  assert.deepEqual(matchResumeFromMessage("用李四的产品简历", options), {
    kind: "selected",
    id: "c",
    title: "李四的产品简历",
  });
  assert.deepEqual(matchResumeFromMessage("张三的简历", options), {
    kind: "ambiguous",
    options: [options[0], options[1]],
  });
  assert.deepEqual(matchResumeFromMessage("换成李四", options), {
    kind: "selected",
    id: "c",
    title: "李四的产品简历",
  });
  assert.equal(matchResumeFromMessage("帮我改改个人优势", options).kind, "none");
});

test("a draft survives JSON round-trip (local persistence shape)", () => {
  const draft: AssistantDraft = draftOf({
    mode: "resume",
    jobTitle: "运营负责人",
    summary: "改工作描述",
    clarification: null,
    operations: [{ target: "experience", id: "1", content: "- 负责增长" }],
    questions: ["指标口径？"],
  });
  const restored = parseAssistantDraft(JSON.parse(JSON.stringify(draft)), context, targets);
  assert.deepEqual(restored, draft);
});
