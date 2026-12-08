import { ASSISTANT_LIMITS, type AssistantDraft, type AssistantResumeContext, type AssistantTargets } from "./types";
import { JD_RESUME_WRITER_INSTRUCTIONS } from "./skill-instructions";

export interface AssistantPromptInput {
  context: AssistantResumeContext;
  targets: AssistantTargets;
  instruction: string;
  jobDescription: string;
  previousDraft?: AssistantDraft | null;
}

const OUTPUT_CONTRACT = `## 返回格式（必须严格遵守）

只返回一个 JSON 对象，不要 Markdown 代码块、前言、结语或解释。结构如下：

{
  "mode": "resume",
  "jobTitle": "从 JD 识别的岗位名称，无法识别时为空字符串",
  "summary": "一句话说明本次将修改哪些栏目，供用户确认",
  "clarification": null,
  "operations": [
    { "target": "selfEvaluation", "content": "纯文本个人优势" },
    { "target": "project", "id": "输入中的项目 id", "content": "纯文本项目描述" },
    { "target": "experience", "id": "输入中的工作经历 id", "content": "纯文本工作描述" }
  ],
  "questions": []
}

约束：
1. target 只能是 selfEvaluation、project、experience；project/experience 必须携带输入中真实存在的 id，禁止自造 id。
2. content 是纯文本，不要输出 HTML。需要分条时每行以 "- " 开头；不要输出 Markdown 标题。
3. 每个 target/id 最多出现一次；只返回真正需要改动的栏目。
4. 只能修改“用户允许修改的范围”中列出的内容；个人资料、联系方式、教育经历、证书、技能等一律不返回。
5. 如果用户指代的项目/经历无法唯一确定，clarification 返回 \`{ "message": "...", "options": [{ "id": "候选 id", "label": "候选名称" }] }\`，operations 必须为空数组；options 只能使用输入中的 id。不要猜测目标。
6. 无法从材料确定的数字、时间、公司或结果不要编造；必须提醒用户时写入 questions（最多 3 条）。
7. 用户要求“整份优化/全部定向调整”时，可以覆盖范围内所有项目与工作经历以及个人优势；身份与教育资料仍保持不动。
8. 以“上一版候选草稿”为最新基线追改：未被本次要求改变的内容要原样保留，不要回退到原始简历文本。
9. summary 不超过 120 字；单条 content 不超过 ${ASSISTANT_LIMITS.maxOperationChars} 字。`;

/** Build the system/user pair sent through the existing text-model adapter. */
export const buildAssistantPrompt = (input: AssistantPromptInput) => {
  const { context, targets, instruction, jobDescription, previousDraft } = input;
  const allowedProjects = context.projects.filter((project) =>
    targets.projectIds.includes(project.id)
  );
  const allowedExperiences = context.experiences.filter((experience) =>
    targets.experienceIds.includes(experience.id)
  );
  // Only send the resume material the user put in scope.
  const scopedContext = {
    ...context,
    selfEvaluation: targets.selfEvaluation ? context.selfEvaluation : "",
    projects: allowedProjects,
    experiences: allowedExperiences,
  };

  const system = [
    "你是一名中文简历写作与岗位适配助手，帮助求职者把现有简历改写到目标岗位。",
    "你的输出会被程序解析为结构化操作并写回简历，因此必须严格遵循下面的写作规范与 JSON 契约。",
    "",
    JD_RESUME_WRITER_INSTRUCTIONS,
    "",
    OUTPUT_CONTRACT,
  ].join("\n");

  const scope = {
    selfEvaluation: targets.selfEvaluation,
    projects: allowedProjects.map((project) => ({
      id: project.id,
      name: project.name,
      role: project.role,
    })),
    experiences: allowedExperiences.map((experience) => ({
      id: experience.id,
      company: experience.company,
      position: experience.position,
    })),
  };

  const user = [
    "## 当前简历（只包含允许看到的可编辑栏目）",
    JSON.stringify(scopedContext, null, 2),
    "",
    "## 用户允许修改的范围",
    JSON.stringify(scope, null, 2),
    "",
    "## 岗位 JD",
    jobDescription ? jobDescription : "（本次未提供 JD，按用户文字指令修改）",
    "",
    "## 用户指令",
    instruction,
    "",
    "## 上一版候选草稿（若存在，请在此基础上追改；否则忽略）",
    previousDraft ? JSON.stringify(previousDraft, null, 2) : "（无）",
  ].join("\n");

  return { system, text: user };
};
