/**
 * RA-01D: repeatable browser acceptance for the AI resume assistant.
 *
 * Scope of this file (the only file RA-01D adds):
 *   - pick the intended resume among several seeded resumes
 *   - complete-scope and single-target ("local") candidate generation
 *   - follow-up revision built on the previous draft
 *   - cancelled / late (stale) response must not overwrite the current draft
 *   - model refusal leaves the existing draft intact; user can discard it
 *   - apply to the current resume (single undo step) and save-as-copy
 *   - preview plus JSON / Markdown / PDF export all reflect the same draft
 *   - desktop and emulated narrow-screen (mobile tab) paths
 *
 * Everything is synthetic: resumes are seeded in local storage, POST
 * /api/assistant is intercepted with a fake model, and the remote PDF service is
 * intercepted. No credentials, real resumes or paid model calls are involved.
 *
 * Coverage limitations (recorded deliberately):
 *   - Narrow screen is an emulated 390x844 viewport with touch, not a physical
 *     iOS/Android device, keyboard or safe-area run.
 *   - PDF is rendered locally from the exact preview payload the page posts and
 *     parsed back, so the download is a real, openable PDF containing the draft
 *     text. The production remote PDF service (Puppeteer) itself is not called,
 *     so its network/typography behaviour is not covered.
 *   - A true out-of-order response on a still-running request cannot be
 *     produced from the UI (the send button is disabled while generating).
 *     The stale path covered here is: cancel an in-flight request, start a new
 *     one, then let the abandoned request answer late. The aborted response
 *     must never reach the draft.
 *   - Chromium only (desktop + emulated mobile). WebKit/Safari, real networks,
 *     authentication and multi-device sync are out of scope.
 *
 * Chromium selection: by default Playwright's bundled browser is used. Set
 * PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH to run against another Chromium build
 * (for example the local Google Chrome when bundled Chromium is unavailable).
 *
 * Run against a fresh dev server (see tests/README.md):
 *   pnpm dev
 *   node --test tests/assistant-e2e.browser.mjs
 * TEST_BASE_URL overrides http://127.0.0.1:3000.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { readSavedResumeStorage } from "./helpers/resume-storage.mjs";

const origin = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
const chromiumExecutablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim() || undefined;
const launchOptions = chromiumExecutablePath ? { executablePath: chromiumExecutablePath } : {};
const artifacts = "node_modules/.cache/assistant-e2e";
await mkdir(artifacts, { recursive: true });

const ZH = {
  title: "AI 简历助手",
  send: "发送",
  cancel: "取消",
  generating: "正在生成候选修改…",
  cancelled: "已取消本次生成。",
  apply: "应用到当前简历",
  saveCopy: "另存副本",
  undo: "撤销",
  discard: "丢弃草稿",
  pdfPreview: "PDF 预览",
  pdfTitle: "PDF 预览",
  downloadPdf: "下载 PDF",
  close: "关闭",
  jdToggle: "附上岗位 JD",
  jdPlaceholder: "粘贴岗位 JD，Agent 会据此定向优化",
  instructionPlaceholder: "描述你想怎么改，例如：把个人优势写得更适合这个岗位",
  applied: "已应用到当前简历",
  copied: "已另存为岗位副本",
  refused: "模型拒绝处理这段内容，请调整指令后重试。",
  previewTab: "预览",
  chatTab: "对话",
  originalSelf: "原始个人优势",
};

const JD_TEXT = "负责 B 端产品规划与跨团队推进，重视上线验收与数据闭环。";
const ORIGINAL_SELF = `<p>${ZH.originalSelf}</p>`;

const makeResume = ({ id, title, marker }) => ({
  id,
  title,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-02T08:00:00.000Z",
  templateId: "classic",
  basic: {
    name: `候选人${marker}`,
    title: "高级前端工程师",
    employementStatus: "在职",
    email: `candidate-${marker}@example.invalid`,
    phone: "13800000000",
    location: "示例城市",
    birthDate: "1995-01",
    fieldOrder: [],
    icons: {
      email: "Mail",
      phone: "Phone",
      birthDate: "CalendarRange",
      employementStatus: "Briefcase",
      location: "MapPin",
    },
    photoConfig: {
      width: 90,
      height: 120,
      aspectRatio: "1:1",
      borderRadius: "none",
      customBorderRadius: 0,
      visible: true,
    },
    customFields: [],
    photo: "",
    githubKey: "",
    githubUseName: "",
    githubContributionsVisible: false,
  },
  education: [
    {
      id: `edu-${marker}`,
      school: "示例大学",
      major: "计算机科学与技术",
      degree: "本科",
      startDate: "2016-09",
      endDate: "2020-06",
      visible: true,
      gpa: "",
      logo: "",
      description: "<p>受保护的教育描述</p>",
    },
  ],
  experience: [
    {
      id: "e1",
      company: "示例科技",
      position: "前端工程师",
      date: "2021.01 - 2023.01",
      visible: true,
      logo: "",
      details: "<ul><li>原始工作内容一</li></ul>",
    },
    {
      id: "e2",
      company: "另一家公司",
      position: "开发工程师",
      date: "2019.01 - 2020.12",
      visible: true,
      logo: "",
      details: "<ul><li>原始工作内容二</li></ul>",
    },
  ],
  projects: [
    {
      id: "p1",
      name: "项目一",
      role: "负责人",
      date: "2022.01 - 2022.12",
      description: "<ul><li>原始项目内容一</li></ul>",
      visible: true,
    },
    {
      id: "p2",
      name: "项目二",
      role: "核心开发",
      date: "2021.01 - 2021.12",
      description: "<ul><li>原始项目内容二</li></ul>",
      visible: true,
    },
    {
      id: "p3",
      name: "项目三",
      role: "参与者",
      date: "2020.01 - 2020.12",
      description: "<ul><li>原始项目内容三</li></ul>",
      visible: true,
    },
  ],
  publications: [],
  certificates: [],
  customData: {},
  skillContent: "<ul><li>原始技能内容</li></ul>",
  selfEvaluationContent: ORIGINAL_SELF,
  activeSection: "basic",
  draggingProjectId: null,
  menuSections: [
    { id: "basic", title: "基本信息", icon: "👤", enabled: true, order: 0 },
    { id: "skills", title: "专业技能", icon: "⚡", enabled: true, order: 1 },
    { id: "experience", title: "工作经验", icon: "💼", enabled: true, order: 2 },
    { id: "projects", title: "项目经历", icon: "🚀", enabled: true, order: 3 },
    { id: "education", title: "教育经历", icon: "🎓", enabled: true, order: 4 },
    { id: "selfEvaluation", title: "个人优势", icon: "🌟", enabled: true, order: 5 },
  ],
  globalSettings: {
    baseFontSize: 16,
    pagePadding: 32,
    paragraphSpacing: 12,
    lineHeight: 1.5,
    sectionSpacing: 10,
    headerSize: 18,
    subheaderSize: 16,
    useIconMode: true,
    themeColor: "#000000",
    centerSubtitle: true,
  },
});

const RESUME_A = makeResume({ id: "e2e-resume-a", title: "张三的简历", marker: "甲" });
const RESUME_B = makeResume({ id: "e2e-resume-b", title: "李四的简历", marker: "乙" });

const AI_CONFIG = {
  state: {
    models: [
      {
        id: "e2e-fixture-chat",
        name: "E2E Fixture Chat",
        provider: "openai",
        protocol: "chat-completions",
        apiKey: "local-fixture-key",
        model: "fixture-chat",
        baseUrl: "https://api.openai.com/v1",
        supportsPdf: false,
        authMethod: "api-key",
        generation: 0,
        needsReauth: false,
      },
    ],
    textModelId: "e2e-fixture-chat",
    pdfModelId: null,
  },
  version: 2,
};

const draftOf = ({ jobTitle = "产品经理", summary, operations, questions = [] }) => ({
  mode: "resume",
  jobTitle,
  summary,
  clarification: null,
  operations,
  questions,
});

const operation = (target, id, content) => (id ? { target, id, content } : { target, content });

const V1 = draftOf({
  summary: "V1候选已生成",
  operations: [
    operation("selfEvaluation", null, "- V1优势内容"),
    operation("project", "p1", "- V1项目内容"),
    operation("experience", "e1", "- V1工作内容"),
  ],
});

const V2 = draftOf({
  summary: "V2修订已生成",
  operations: [
    operation("selfEvaluation", null, "- V2精简优势"),
    operation("project", "p1", "- V2精简项目"),
  ],
});

const STALE = draftOf({
  summary: "STALE不应出现",
  operations: [operation("selfEvaluation", null, "- STALE不应出现")],
});

const V4 = draftOf({
  summary: "V4候选已生成",
  operations: [
    operation("selfEvaluation", null, "- V4最终优势"),
    operation("project", "p1", "- V4最终项目"),
  ],
});

const LOCAL = draftOf({
  summary: "LOCAL候选已生成",
  operations: [operation("project", "p1", "- LOCAL项目专属")],
});

const APPLY = draftOf({
  summary: "APPLY候选已生成",
  operations: [
    operation("selfEvaluation", null, "- APPLY优势内容"),
    operation("project", "p1", "- APPLY项目内容"),
    operation("experience", "e1", "- APPLY工作内容"),
  ],
});

const COPY = draftOf({
  summary: "COPY候选已生成",
  operations: [
    operation("selfEvaluation", null, "- COPY优势内容"),
    operation("project", "p1", "- COPY项目内容"),
  ],
});

const EXPORT = draftOf({
  summary: "EXPORT候选已生成",
  operations: [
    operation("selfEvaluation", null, "- EXPORT优势内容"),
    operation("project", "p1", "- EXPORT项目内容"),
    operation("experience", "e1", "- EXPORT工作内容"),
  ],
});

const MOBILE = draftOf({
  summary: "MOBILE候选已生成",
  operations: [
    operation("selfEvaluation", null, "- MOBILE优势内容"),
    operation("project", "p1", "- MOBILE项目内容"),
  ],
});

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const waitFor = async (predicate, label, timeout = 30_000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
};

/** Record every assistant request and answer from a per-test response queue. */
const installAssistantRoute = (page) => {
  const requests = [];
  const queue = [];
  const held = [];
  page.route("**/api/assistant", async (route) => {
    let body = null;
    try {
      body = route.request().postDataJSON();
    } catch {
      // A malformed body is still recorded below so a test fails with evidence.
    }
    requests.push({ body, aborted: false });
    const next = queue.shift();
    if (!next) {
      await route
        .fulfill({ status: 500, json: { code: "networkError" } })
        .catch(() => {});
      return;
    }
    if (next.hold) {
      held.push({ route, next });
      return;
    }
    if (next.error) {
      await route
        .fulfill({ status: next.status ?? 502, json: { code: next.error } })
        .catch(() => {});
      return;
    }
    await route.fulfill({ status: 200, json: { draft: next.draft } }).catch(() => {});
  });
  return { requests, queue, held };
};

const installPdfRoute = (page, browser) => {
  const pdfRequests = [];
  const pdfBuffers = [];
  let renderPagePromise = null;
  const getRenderPage = () => {
    renderPagePromise ??= browser.newPage();
    return renderPagePromise;
  };
  page.route("**/generate-pdf", async (route) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: CORS_HEADERS }).catch(() => {});
      return;
    }
    let payload = null;
    try {
      payload = route.request().postDataJSON();
    } catch {
      // Recorded as null so the test fails with the request it actually saw.
    }
    pdfRequests.push(payload);
    if (!payload?.content) {
      await route
        .fulfill({ status: 400, headers: CORS_HEADERS, body: "missing payload" })
        .catch(() => {});
      return;
    }
    // Render the posted preview payload to a real PDF, mirroring the existing
    // preview browser test, then hand the file back like the remote service.
    const renderPage = await getRenderPage();
    await renderPage.setContent(
      `<!doctype html><html><head><style>${payload.styles ?? ""}</style></head><body>${
        payload.content
      }</body></html>`
    );
    await renderPage.evaluate(() => document.fonts.ready);
    const margin = `${payload.margin ?? 0}px`;
    const bytes = await renderPage.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: margin, bottom: margin, left: margin, right: margin },
    });
    pdfBuffers.push(bytes);
    await route
      .fulfill({
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "application/pdf" },
        body: bytes,
      })
      .catch(() => {});
  });
  return { pdfRequests, pdfBuffers };
};

const readPdfText = async (buffer) => {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: new Uint8Array(buffer) }).promise;
  try {
    let text = "";
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const pdfPage = await pdf.getPage(pageNumber);
      const content = await pdfPage.getTextContent();
      text += content.items.map((item) => item.str ?? "").join("");
    }
    return { pages: pdf.numPages, text: text.replace(/\s/g, "") };
  } finally {
    await pdf.destroy();
  }
};

const seedStorage = async (page, resumes) => {
  await page.goto(origin);
  await page.evaluate(
    ({ resumeStorage, aiConfig }) => {
      localStorage.clear();
      localStorage.setItem("resume-storage", JSON.stringify(resumeStorage));
      localStorage.setItem("ai-config-storage", JSON.stringify(aiConfig));
    },
    {
      resumeStorage: {
        state: {
          resumes: Object.fromEntries(resumes.map((resume) => [resume.id, resume])),
          activeResumeId: resumes[0].id,
        },
        version: 0,
      },
      aiConfig: AI_CONFIG,
    }
  );
  await page.goto(`${origin}/app/dashboard/assistant`);
  await page.getByRole("heading", { name: ZH.title }).waitFor();
};

const instructionBox = (page) => page.getByPlaceholder(ZH.instructionPlaceholder, { exact: true });

const visible = (locator) => locator.filter({ visible: true }).first();

const checkbox = (page, name) => visible(page.getByRole("checkbox", { name, exact: true }));

const resumeButton = (page, title) =>
  visible(page.getByRole("button").filter({ hasText: title }));

const waitForCount = async (collection, count, label) =>
  waitFor(() => collection.length >= count, label).then(() => collection[count - 1]);

const sendInstruction = async (page, harness, text) => {
  const before = harness.requests.length;
  await instructionBox(page).fill(text);
  await page.getByRole("button", { name: ZH.send, exact: true }).click();
  return waitForCount(harness.requests, before + 1, `assistant request for "${text}"`);
};

const readStorage = (page) => page.evaluate(readSavedResumeStorage);

const downloadAndRead = async (page, buttonName) => {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    page.getByRole("button", { name: buttonName, exact: true }).click(),
  ]);
  const path = await download.path();
  assert.ok(path, `download for ${buttonName} has a path`);
  return { download, buffer: await readFile(path) };
};

/**
 * The current page previews the generated PDF in a dialog and downloads it from
 * there ("PDF 预览" -> "下载 PDF"), instead of downloading immediately.
 */
const previewAndDownloadPdf = async (page) => {
  await page.getByRole("button", { name: ZH.pdfPreview, exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("heading", { name: ZH.pdfTitle, exact: true })
    .waitFor({ timeout: 120_000 });
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    dialog.getByRole("button", { name: ZH.downloadPdf, exact: true }).click(),
  ]);
  const path = await download.path();
  assert.ok(path, "PDF download has a path");
  const buffer = await readFile(path);
  await dialog.getByRole("button", { name: ZH.close, exact: true }).click();
  await dialog.waitFor({ state: "hidden" }).catch(() => {});
  return { download, buffer };
};

test(
  "chromium desktop: tailoring, revisions, stale/refused responses, apply/undo/copy and exports",
  { timeout: 240_000 },
  async (t) => {
    const browser = await chromium.launch(launchOptions);
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width: 1280, height: 1000 },
      acceptDownloads: true,
    });
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const harness = installAssistantRoute(page);
    const pdf = installPdfRoute(page, browser);

    await seedStorage(page, [RESUME_A, RESUME_B]);

    // --- Target resume: both synthetic resumes are offered; the intended one wins.
    await resumeButton(page, RESUME_B.title).click();
    await page.getByText(`当前简历：${RESUME_B.title}`, { exact: false }).waitFor();
    await resumeButton(page, RESUME_A.title).click();
    await page.getByText(`当前简历：${RESUME_A.title}`, { exact: false }).waitFor();

    // --- Complete-scope modification with a pasted JD.
    await page.getByRole("button", { name: ZH.jdToggle, exact: true }).click();
    await page.getByPlaceholder(ZH.jdPlaceholder, { exact: true }).fill(JD_TEXT);
    harness.queue.push({ draft: V1 });
    const fullRequest = (await sendInstruction(page, harness, "按 JD 整体优化简历")).body;
    await page.getByText(V1.summary, { exact: true }).first().waitFor();
    await page
      .locator("#assistant-resume-preview")
      .getByText("V1优势内容", { exact: true })
      .first()
      .waitFor();

    assert.equal(fullRequest.context.id, RESUME_A.id);
    assert.deepEqual(
      fullRequest.context.projects.map((item) => item.id),
      ["p1", "p2", "p3"]
    );
    assert.deepEqual(
      fullRequest.context.experiences.map((item) => item.id),
      ["e1", "e2"]
    );
    assert.match(fullRequest.context.selfEvaluation, /原始个人优势/);
    assert.equal(fullRequest.jobDescription, JD_TEXT);
    assert.equal(fullRequest.targets.selfEvaluation, true);
    assert.deepEqual(fullRequest.targets.projectIds, ["p1", "p2", "p3"]);
    assert.deepEqual(fullRequest.targets.experienceIds, ["e1", "e2"]);

    // --- Follow-up revision is built on the previous draft.
    harness.queue.push({ draft: V2 });
    const followUp = (await sendInstruction(page, harness, "再精简一点")).body;
    await page.getByText(V2.summary, { exact: true }).first().waitFor();
    await page
      .locator("#assistant-resume-preview")
      .getByText("V2精简优势", { exact: true })
      .first()
      .waitFor();
    assert.ok(followUp.previousDraft, "follow-up sends the previous draft");
    assert.equal(followUp.previousDraft.operations[0].content, "- V1优势内容");
    assert.equal(
      await page
        .locator("#assistant-resume-preview")
        .getByText("V1优势内容", { exact: true })
        .count(),
      0,
      "the previous candidate is no longer previewed"
    );

    // --- Cancelled request + late (stale) response must not overwrite the draft.
    harness.queue.push({ draft: STALE, hold: true });
    await instructionBox(page).fill("第三个请求，将被取消");
    await page.getByRole("button", { name: ZH.send, exact: true }).click();
    await waitForCount(harness.requests, 3, "held third request");
    await page.getByText(ZH.generating, { exact: false }).waitFor();
    await page.getByRole("button", { name: ZH.cancel, exact: true }).click();
    await page.getByText(ZH.cancelled, { exact: true }).waitFor();

    harness.queue.push({ draft: V4 });
    await sendInstruction(page, harness, "第四个请求");
    await page.getByText(V4.summary, { exact: true }).first().waitFor();
    assert.equal(harness.held.length, 1, "the stale answer was held");
    await harness.held[0].route
      .fulfill({ status: 200, json: { draft: STALE } })
      .catch(() => {});
    await page.waitForTimeout(600);
    assert.equal(
      await page.getByText("STALE不应出现", { exact: false }).count(),
      0,
      "late answer from the cancelled request never reaches the UI"
    );
    await page
      .locator("#assistant-resume-preview")
      .getByText("V4最终优势", { exact: true })
      .first()
      .waitFor();

    // --- Model refusal surfaces an error and keeps the current draft.
    harness.queue.push({ error: "refused", status: 502 });
    await sendInstruction(page, harness, "触发拒绝");
    await page.getByText(ZH.refused, { exact: true }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: ZH.apply, exact: true }).isEnabled(),
      true,
      "a refused request does not invalidate the existing draft"
    );

    // Discard (user rejection) returns the preview to the original resume.
    await page.getByRole("button", { name: ZH.discard, exact: true }).click();
    await page
      .locator("#assistant-resume-preview")
      .getByText(ZH.originalSelf, { exact: true })
      .first()
      .waitFor();

    // --- Local modification: only the checked target reaches the model.
    await checkbox(page, "个人优势").uncheck();
    for (const name of ["项目二", "项目三", "示例科技 · 前端工程师", "另一家公司 · 开发工程师"]) {
      await checkbox(page, name).uncheck();
    }
    harness.queue.push({ draft: LOCAL });
    const localRequest = (await sendInstruction(page, harness, "只改第一个项目")).body;
    await page.getByText(LOCAL.summary, { exact: true }).first().waitFor();
    await page.getByText("项目经历 · 项目一", { exact: true }).first().waitFor();

    assert.equal(localRequest.context.id, RESUME_A.id);
    assert.equal(localRequest.context.selfEvaluation, "");
    assert.deepEqual(localRequest.context.projects.map((item) => item.id), ["p1"]);
    assert.deepEqual(localRequest.context.experiences, []);
    assert.equal(localRequest.targets.selfEvaluation, false);
    assert.deepEqual(localRequest.targets.projectIds, ["p1"]);
    assert.deepEqual(localRequest.targets.experienceIds, []);
    assert.equal(localRequest.previousDraft, null);

    // --- Apply to the current resume: one update, one undo step, protected fields kept.
    await checkbox(page, "个人优势").check();
    for (const name of ["项目二", "项目三", "示例科技 · 前端工程师", "另一家公司 · 开发工程师"]) {
      await checkbox(page, name).check();
    }
    harness.queue.push({ draft: APPLY });
    await sendInstruction(page, harness, "生成可应用版本");
    await page.getByText(APPLY.summary, { exact: true }).first().waitFor();
    await page.getByRole("button", { name: ZH.apply, exact: true }).click();
    await page.getByText(ZH.applied, { exact: true }).waitFor();

    let saved = await readStorage(page);
    let applied = saved.state.resumes[RESUME_A.id];
    assert.match(applied.selfEvaluationContent, /APPLY优势内容/);
    assert.match(applied.projects.find((item) => item.id === "p1").description, /APPLY项目内容/);
    assert.match(applied.experience.find((item) => item.id === "e1").details, /APPLY工作内容/);
    // Protected fields and untouched items keep their exact values.
    assert.equal(applied.basic.name, RESUME_A.basic.name);
    assert.equal(applied.basic.email, RESUME_A.basic.email);
    assert.equal(applied.education[0].major, RESUME_A.education[0].major);
    assert.equal(
      applied.projects.find((item) => item.id === "p2").description,
      "<ul><li>原始项目内容二</li></ul>"
    );
    assert.equal(applied.skillContent, RESUME_A.skillContent);

    await page.getByRole("button", { name: ZH.undo, exact: true }).last().click();
    await page.waitForTimeout(400);
    saved = await readStorage(page);
    const undone = saved.state.resumes[RESUME_A.id];
    assert.equal(undone.selfEvaluationContent, ORIGINAL_SELF, "undo reverts the whole batch");
    assert.equal(
      undone.projects.find((item) => item.id === "p1").description,
      "<ul><li>原始项目内容一</li></ul>"
    );

    // --- Save as copy: original is untouched, copy holds the candidate content.
    harness.queue.push({ draft: COPY });
    await sendInstruction(page, harness, "另存一个岗位版本");
    await page.getByText(COPY.summary, { exact: true }).first().waitFor();
    await page.getByRole("button", { name: ZH.saveCopy, exact: true }).click();
    await page.getByText(ZH.copied, { exact: true }).waitFor();

    saved = await readStorage(page);
    const originalAfterCopy = saved.state.resumes[RESUME_A.id];
    assert.equal(originalAfterCopy.selfEvaluationContent, ORIGINAL_SELF);
    const copy = Object.values(saved.state.resumes).find(
      (resume) => resume.id !== RESUME_A.id && resume.id !== RESUME_B.id
    );
    assert.ok(copy, "a tailored copy was created");
    assert.notEqual(copy.id, RESUME_A.id);
    assert.match(copy.selfEvaluationContent, /COPY优势内容/);
    assert.match(copy.projects.find((item) => item.id === "p1").description, /COPY项目内容/);
    assert.equal(copy.basic.name, RESUME_A.basic.name);
    assert.match(copy.title, /产品经理/);

    // --- Preview and the three exports all use the same latest draft.
    harness.queue.push({ draft: EXPORT });
    await sendInstruction(page, harness, "生成导出版本");
    await page.getByText(EXPORT.summary, { exact: true }).first().waitFor();
    const preview = page.locator("#assistant-resume-preview");
    assert.equal(await preview.count(), 1, "exactly one preview document is mounted");
    for (const marker of ["EXPORT优势内容", "EXPORT项目内容", "EXPORT工作内容"]) {
      await preview.getByText(marker, { exact: true }).first().waitFor();
    }

    const json = await downloadAndRead(page, "JSON");
    const parsed = JSON.parse(json.buffer.toString("utf8"));
    assert.match(parsed.selfEvaluationContent, /EXPORT优势内容/);
    assert.match(
      parsed.projects.find((item) => item.id === "p1").description,
      /EXPORT项目内容/
    );
    assert.match(parsed.experience.find((item) => item.id === "e1").details, /EXPORT工作内容/);

    const markdown = await downloadAndRead(page, "Markdown");
    const markdownText = markdown.buffer.toString("utf8");
    assert.match(markdownText, /EXPORT优势内容/);
    assert.match(markdownText, /EXPORT项目内容/);
    assert.match(markdownText, /EXPORT工作内容/);
    assert.match(markdown.download.suggestedFilename(), /\.md$/);

    const pdfDownload = await previewAndDownloadPdf(page);
    assert.equal(pdfDownload.buffer.subarray(0, 5).toString("utf8"), "%PDF-");
    assert.match(pdfDownload.download.suggestedFilename(), /\.pdf$/);
    const pdfRequest = pdf.pdfRequests.find((body) => body && body.content);
    assert.ok(pdfRequest, "the page posted the preview DOM to the PDF service");
    assert.match(pdfRequest.content, /EXPORT优势内容/);
    assert.match(pdfRequest.content, /EXPORT项目内容/);
    assert.match(pdfRequest.content, /EXPORT工作内容/);
    const pdfText = await readPdfText(pdfDownload.buffer);
    assert.ok(pdfText.pages >= 1, "the downloaded PDF opens with at least one page");
    assert.match(pdfText.text, /EXPORT优势内容/);
    assert.match(pdfText.text, /EXPORT项目内容/);
    assert.match(pdfText.text, /EXPORT工作内容/);

    await page.screenshot({ path: `${artifacts}/desktop-assistant.png`, fullPage: true });
    assert.deepEqual(pageErrors, []);
  }
);

test(
  "chromium narrow screen: chat/preview switching keeps draft state and exports work",
  { timeout: 240_000 },
  async (t) => {
    const browser = await chromium.launch(launchOptions);
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      acceptDownloads: true,
    });
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const harness = installAssistantRoute(page);
    const pdf = installPdfRoute(page, browser);

    await seedStorage(page, [RESUME_A, RESUME_B]);

    // No resume list is visible before a resume exists; typing its name selects it.
    await instructionBox(page).fill("用张三的简历");
    await page.getByRole("button", { name: ZH.send, exact: true }).click();
    await page.getByText(`当前简历：${RESUME_A.title}`, { exact: false }).waitFor();
    assert.equal(harness.requests.length, 0, "local resume selection does not call the model");

    // The mobile scope/resume panel is reachable after selection.
    await page.locator("details:visible > summary").click();
    await checkbox(page, "个人优势").waitFor();

    harness.queue.push({ draft: MOBILE });
    const request = (await sendInstruction(page, harness, "移动端优化一下")).body;
    await page.getByText(MOBILE.summary, { exact: true }).first().waitFor();
    assert.equal(request.context.id, RESUME_A.id);

    // Draft state and unsent input survive chat <-> preview switching.
    const unsent = "未发送的移动端草稿";
    await instructionBox(page).fill(unsent);
    await visible(page.getByRole("tab", { name: ZH.previewTab, exact: true })).click();
    const preview = page.locator("#assistant-resume-preview");
    assert.equal(await preview.count(), 1, "only one preview document exists on mobile too");
    await preview.getByText("MOBILE优势内容", { exact: true }).first().waitFor();

    await visible(page.getByRole("tab", { name: ZH.chatTab, exact: true })).click();
    await page.getByText(MOBILE.summary, { exact: true }).first().waitFor();
    assert.equal(await instructionBox(page).inputValue(), unsent);

    // Exports are reachable from the preview panel on a narrow screen.
    await visible(page.getByRole("tab", { name: ZH.previewTab, exact: true })).click();
    await preview.getByText("MOBILE优势内容", { exact: true }).first().waitFor();

    const json = await downloadAndRead(page, "JSON");
    assert.match(JSON.parse(json.buffer.toString("utf8")).selfEvaluationContent, /MOBILE优势内容/);

    const markdown = await downloadAndRead(page, "Markdown");
    assert.match(markdown.buffer.toString("utf8"), /MOBILE优势内容/);

    const pdfDownload = await previewAndDownloadPdf(page);
    assert.equal(pdfDownload.buffer.subarray(0, 5).toString("utf8"), "%PDF-");
    const pdfRequest = pdf.pdfRequests.find((body) => body && body.content);
    assert.ok(pdfRequest, "mobile PDF export posts the current preview");
    assert.match(pdfRequest.content, /MOBILE优势内容/);
    const pdfText = await readPdfText(pdfDownload.buffer);
    assert.ok(pdfText.pages >= 1, "mobile PDF download opens with at least one page");
    assert.match(pdfText.text, /MOBILE优势内容/);

    await page.screenshot({ path: `${artifacts}/mobile-assistant.png`, fullPage: true });
    assert.deepEqual(pageErrors, []);
  }
);
