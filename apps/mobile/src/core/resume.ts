/**
 * Import validation and normalization for resumes exchanged with the web app.
 *
 * The web JSON export is a raw `ResumeData` object. Older or hand-edited files
 * may miss optional sections, so the importer fills safe defaults and keeps
 * every unknown field untouched for round-tripping.
 */
import type { Education, Experience, Project, ResumeData } from "./types";
import { ContractError } from "./contract";

export const createId = (prefix = "id") =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const asString = (value: unknown, fallback = "") =>
  typeof value === "string" ? value : fallback;

const asArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

const normalizeProject = (value: unknown): Project | null => {
  const record = asRecord(value);
  if (!Object.keys(record).length) return null;
  return {
    ...record,
    id: asString(record.id) || createId("project"),
    name: asString(record.name),
    role: asString(record.role),
    date: asString(record.date),
    description: asString(record.description),
    visible: record.visible !== false,
  } as Project;
};

const normalizeExperience = (value: unknown): Experience | null => {
  const record = asRecord(value);
  if (!Object.keys(record).length) return null;
  return {
    ...record,
    id: asString(record.id) || createId("experience"),
    company: asString(record.company),
    position: asString(record.position),
    date: asString(record.date),
    details: asString(record.details),
    visible: record.visible !== false,
  } as Experience;
};

const normalizeEducation = (value: unknown): Education | null => {
  const record = asRecord(value);
  if (!Object.keys(record).length) return null;
  return {
    ...record,
    id: asString(record.id) || createId("education"),
    school: asString(record.school),
    major: asString(record.major),
    degree: asString(record.degree),
    startDate: asString(record.startDate),
    endDate: asString(record.endDate),
    visible: record.visible !== false,
  } as Education;
};

/**
 * Validate a parsed JSON value and return a complete `ResumeData`.
 * Throws `ContractError("invalidResume")` when the file is not usable.
 */
export const normalizeImportedResume = (
  value: unknown,
  now = new Date().toISOString()
): ResumeData => {
  const record = asRecord(value);
  if (!record || Array.isArray(value)) throw new ContractError("invalidResume");

  const basic = asRecord(record.basic);
  const title = asString(record.title).trim();
  const hasIdentity =
    !!title || !!asString(basic.name).trim() || !!asString(basic.email).trim();
  if (!hasIdentity) throw new ContractError("invalidResume");

  const projects = asArray(record.projects)
    .map(normalizeProject)
    .filter((item): item is Project => item !== null);
  const experience = asArray(record.experience)
    .map(normalizeExperience)
    .filter((item): item is Experience => item !== null);
  const education = asArray(record.education)
    .map(normalizeEducation)
    .filter((item): item is Education => item !== null);

  return {
    ...record,
    id: asString(record.id) || createId("resume"),
    title: title || `${asString(basic.name, "未命名")}的简历`,
    createdAt: asString(record.createdAt) || now,
    updatedAt: asString(record.updatedAt) || now,
    templateId: (record.templateId as string | null | undefined) ?? null,
    basic: {
      name: "",
      title: "",
      email: "",
      phone: "",
      location: "",
      ...basic,
    },
    education,
    experience,
    projects,
    certificates: asArray(record.certificates),
    customData: asRecord(record.customData),
    skillContent: asString(record.skillContent),
    selfEvaluationContent: asString(record.selfEvaluationContent),
    menuSections: asArray(record.menuSections),
    globalSettings: asRecord(record.globalSettings),
  } as ResumeData;
};

export const cloneResumeWithNewId = (
  resume: ResumeData,
  suffix = "岗位定制版"
): ResumeData => {
  const now = new Date().toISOString();
  return {
    ...JSON.parse(JSON.stringify(resume)),
    id: createId("resume"),
    title: `${resume.title || "未命名简历"} · ${suffix}`,
    createdAt: now,
    updatedAt: now,
  } as ResumeData;
};

export const resumeSummaryLabel = (resume: ResumeData) => {
  const name = resume.basic?.name?.trim();
  return name ? `${resume.title || "未命名简历"}（${name}）` : resume.title || "未命名简历";
};

/** A synthetic resume used only for onboarding/demo; never user data. */
export const createSampleResume = (): ResumeData => {
  const now = new Date().toISOString();
  return {
    id: createId("resume"),
    title: "示例简历 · 产品经理",
    createdAt: now,
    updatedAt: now,
    templateId: null,
    basic: {
      name: "示例用户",
      title: "产品经理",
      email: "demo@example.com",
      phone: "138-0000-0000",
      location: "上海",
      employementStatus: "在职",
      birthDate: "",
      photo: "",
      customFields: [],
      icons: {},
      fieldOrder: [],
      githubKey: "",
      githubUseName: "",
      githubContributionsVisible: false,
    },
    education: [
      {
        id: "edu_demo",
        school: "示例大学",
        major: "信息管理",
        degree: "本科",
        startDate: "2016-09",
        endDate: "2020-06",
        visible: true,
      },
    ],
    experience: [
      {
        id: "exp_demo",
        company: "示例科技",
        position: "产品经理",
        date: "2022-03 - 至今",
        details:
          "<p>负责企业协作产品的需求分析与版本规划。</p><ul><li>主导 3 个核心模块从 0 到 1 上线。</li><li>与设计、研发协作，将版本交付周期缩短 20%。</li></ul>",
        visible: true,
      },
    ],
    projects: [
      {
        id: "project_demo",
        name: "示例协作平台",
        role: "产品负责人",
        date: "2024",
        description:
          "<p>面向中小团队的项目协作工具。</p><ul><li>完成用户调研与竞品分析，确定 MVP 范围。</li><li>推动上线后月活增长 35%。</li></ul>",
        visible: true,
      },
      {
        id: "project_demo_2",
        name: "示例数据看板",
        role: "产品经理",
        date: "2023",
        description: "<p>为运营团队搭建指标看板，覆盖 12 项核心指标。</p>",
        visible: true,
      },
    ],
    certificates: [],
    customData: {},
    skillContent: "<p>产品规划、需求分析、用户研究、数据驱动决策</p>",
    selfEvaluationContent:
      "<p>5 年 B 端产品经验，擅长从用户问题出发拆解需求并推动跨团队落地。</p>",
    menuSections: [],
    globalSettings: {},
  } as ResumeData;
};
