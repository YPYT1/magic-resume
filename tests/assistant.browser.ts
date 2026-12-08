import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { initialResumeState } from "../src/config/initialResumeData";

// Start the dev server first: `node_modules/.bin/vite dev --port 3000 --strictPort`.
// All fixture data stays in an isolated browser context; no real model is called.
const origin = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
const RESUME_ID = "assistant-browser-test";

const resume = {
  ...initialResumeState,
  id: RESUME_ID,
  title: "测试岗位简历",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  templateId: "classic",
  selfEvaluationContent: "<p>原始个人优势</p>",
  menuSections: [
    ...initialResumeState.menuSections,
    { id: "selfEvaluation", title: "个人优势", icon: "✨", enabled: true, order: 5 },
  ],
};

const draftPayload = {
  draft: {
    mode: "resume",
    jobTitle: "产品经理",
    summary: "只修改个人优势",
    clarification: null,
    operations: [
      {
        target: "selfEvaluation",
        content: "- 有 B 端产品规划经验\n- 能推动跨团队上线验收",
      },
    ],
    questions: [],
  },
};

const aiConfig = {
  models: [
    {
      id: "fixture-model",
      provider: "deepseek",
      protocol: "chat-completions",
      apiKey: "fixture-key",
      model: "fixture-chat",
      baseUrl: "https://api.deepseek.com/v1",
      name: "Fixture",
      supportsPdf: false,
    },
  ],
  textModelId: "fixture-model",
  pdfModelId: null,
};

test("assistant tailors a resume, previews the draft, applies one undoable batch", { timeout: 90_000 }, async (t) => {
  const browser = await chromium.launch(
    process.env.TEST_BROWSER_CHANNEL
      ? { channel: process.env.TEST_BROWSER_CHANNEL }
      : {}
  );
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  let requestBody: Record<string, any> | null = null;
  await page.route("**/api/assistant", async (route) => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(draftPayload),
    });
  });

  await page.goto(origin);
  await page.evaluate(
    ({ resume: fixture, aiConfig: config }) => {
      localStorage.setItem(
        "resume-storage",
        JSON.stringify({
          state: { resumes: { [fixture.id]: fixture }, activeResumeId: fixture.id },
          version: 0,
        })
      );
      localStorage.setItem(
        "ai-config-storage",
        JSON.stringify({ state: config, version: 2 })
      );
      localStorage.removeItem("assistant-session-v1");
    },
    { resume, aiConfig }
  );

  await page.goto(`${origin}/app/dashboard/assistant`);
  await page.getByRole("heading", { name: "AI 简历助手" }).waitFor();
  await page.getByRole("button", { name: /测试岗位简历/ }).first().click();

  const input = page.getByPlaceholder("描述你想怎么改");
  await input.fill("把个人优势写得更适合产品经理岗位");
  await page.getByRole("button", { name: "发送" }).click();

  await page.getByText("只修改个人优势").first().waitFor();
  assert.ok(await page.getByText("候选修改").first().isVisible());

  assert.ok(requestBody, "assistant endpoint was called");
  assert.equal(requestBody!.targets.selfEvaluation, true);
  assert.equal(requestBody!.instruction, "把个人优势写得更适合产品经理岗位");
  assert.ok(requestBody!.context.projects.some((project: any) => project.id === "p1"));
  const contextPayload = JSON.stringify(requestBody!.context);
  assert.equal(contextPayload.includes("13800138000"), false);
  assert.equal(contextPayload.includes("北京大学"), false);
  assert.equal(contextPayload.includes("fixture-key"), false);

  // The preview shows the candidate before anything is written back.
  await page.waitForSelector("#assistant-resume-preview");
  assert.match(
    await page.locator("#assistant-resume-preview").innerText(),
    /有 B 端产品规划经验/
  );

  await page.getByRole("button", { name: "应用到当前简历" }).click();
  await page.waitForTimeout(300);

  const state = await page.evaluate(async (id) => {
    const { useResumeStore } = await import("/src/store/useResumeStore.ts");
    const store = useResumeStore.getState();
    return {
      selfEvaluation: store.resumes[id].selfEvaluationContent,
      projects: store.resumes[id].projects,
      history: store.history[id]?.length ?? 0,
    };
  }, RESUME_ID);
  assert.match(state.selfEvaluation, /B 端产品规划经验/);
  assert.deepEqual(
    state.projects.map((project: any) => project.id),
    ["p1", "p2", "p3"]
  );
  assert.equal(state.history, 1, "one apply produces one undo step");

  const undone = await page.evaluate(async (id) => {
    const { useResumeStore } = await import("/src/store/useResumeStore.ts");
    useResumeStore.getState().undo();
    return useResumeStore.getState().resumes[id].selfEvaluationContent;
  }, RESUME_ID);
  assert.equal(undone, "<p>原始个人优势</p>");

  // Narrow-screen layout: chat and preview are separate tabs.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByRole("tab", { name: "预览", exact: true }).click();
  await page.waitForSelector("#assistant-resume-preview");
  assert.ok(await page.locator("#assistant-resume-preview").isVisible());
  await page.getByRole("tab", { name: "对话", exact: true }).click();
  await page.getByPlaceholder("描述你想怎么改").waitFor();

  assert.deepEqual(pageErrors, []);
});
