import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { JD_RESUME_WRITER_INSTRUCTIONS } from "../src/lib/assistant/skill-instructions";
import { buildAssistantPrompt } from "../src/lib/assistant/prompt";
import { initialResumeState } from "../src/config/initialResumeData";
import type { ResumeData } from "../src/types/resume";
import { allAssistantTargets, buildAssistantResumeContext } from "../src/lib/assistant/contract";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const skillPath = resolve(root, "改造/技能/jd-resume-writer/SKILL.md");

test(
  "embedded writing instructions keep the signature sentences of the skill",
  { skip: !existsSync(skillPath) && "改造/ 技能文档未随仓库提供" },
  () => {
    const skill = readFileSync(skillPath, "utf8");
    const signatureSentences = [
      "区分岗位的必备职责、加分项和招聘套话。",
      "每个项目优先交付 2–4 条完整要点",
      "默认两三句、组成一段。",
      "把个人参与程度写清楚",
      "专业词在语境准确时保留",
      "删除为了凑字数或硬贴关键词而写的空句",
      "先看哪些岗位要求可用对口项目直接支撑",
    ];
    for (const sentence of signatureSentences) {
      assert.ok(skill.includes(sentence), `SKILL.md 缺少签名句：${sentence}`);
      assert.ok(
        JD_RESUME_WRITER_INSTRUCTIONS.includes(sentence),
        `内置写作指令缺少签名句：${sentence}`
      );
    }
  }
);

test("prompt contains the user instruction, JD, allowed scope, and JSON contract", () => {
  const resume: ResumeData = {
    ...initialResumeState,
    id: "prompt-test",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    templateId: "classic",
  };
  const context = buildAssistantResumeContext(resume);
  const targets = allAssistantTargets(context);
  const { system, text } = buildAssistantPrompt({
    context,
    targets,
    instruction: "把项目经历写得更突出跨团队协作",
    jobDescription: "岗位：产品经理，负责 B 端平台。",
    previousDraft: null,
  });

  assert.match(system, /返回格式/);
  assert.match(system, /只能修改/);
  assert.match(system, /clarification/);
  assert.match(text, /把项目经历写得更突出跨团队协作/);
  assert.match(text, /岗位：产品经理/);
  assert.match(text, /"id": "p1"/);
  assert.match(text, /"selfEvaluation": true/);
  assert.equal(text.includes("北京大学"), false);
  assert.equal(text.includes("13800138000"), false);
});

test("prompt includes the previous draft as the revision baseline", () => {
  const context = buildAssistantResumeContext({
    ...initialResumeState,
    id: "prompt-test",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    templateId: "classic",
  } as ResumeData);
  const targets = allAssistantTargets(context);
  const { text } = buildAssistantPrompt({
    context,
    targets,
    instruction: "写得更口语一点",
    jobDescription: "",
    previousDraft: {
      mode: "resume",
      jobTitle: "",
      summary: "初稿",
      clarification: null,
      operations: [{ target: "selfEvaluation", content: "- 初稿内容" }],
      questions: [],
    },
  });
  assert.match(text, /初稿内容/);
  assert.match(text, /写得更口语一点/);
});
