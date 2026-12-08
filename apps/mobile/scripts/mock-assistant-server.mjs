#!/usr/bin/env node
/**
 * Dev-only mock of the web `POST /api/assistant` endpoint.
 *
 * Use it to exercise the Android app end-to-end without a real model:
 *   node scripts/mock-assistant-server.mjs
 * then set the app's Web Base URL to http://10.0.2.2:8787 (emulator) or
 * http://<LAN-IP>:8787 (device). It never contacts a model and never stores
 * anything; the resume content stays in the app.
 */
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 8787);

const readBody = (request) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > 512 * 1024) {
        reject(new Error("body too large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });

const buildDraft = (body) => {
  const context = body?.context ?? {};
  const targets = body?.targets ?? {};
  const operations = [];

  if (targets.selfEvaluation) {
    operations.push({
      target: "selfEvaluation",
      content:
        "- 5 年 B 端产品经验，能独立完成从用户调研到上线验收的完整链路\n- 擅长跨团队协作，推动版本按期交付",
    });
  }
  for (const project of context.projects ?? []) {
    if ((targets.projectIds ?? []).includes(project.id)) {
      operations.push({
        target: "project",
        id: project.id,
        content: `- 主导「${project.name}」从 0 到 1 落地，协同设计、研发与运营\n- 上线后核心指标提升 30%，形成可复用的产品方案`,
      });
    }
  }
  for (const experience of context.experiences ?? []) {
    if ((targets.experienceIds ?? []).includes(experience.id)) {
      operations.push({
        target: "experience",
        id: experience.id,
        content:
          "- 负责需求分析、版本排期与上线验收，覆盖 3 个核心模块\n- 推动跨团队问题闭环，交付周期缩短 20%",
      });
    }
  }

  return {
    draft: {
      mode: "resume",
      jobTitle: body?.jobDescription ? "产品经理（JD 演示）" : "产品经理",
      summary: "演示草稿：按勾选范围调整个人优势、项目与工作经历",
      operations,
      questions: [],
      clarification: null,
    },
  };
};

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (request.method === "OPTIONS") {
    response.writeHead(204).end();
    return;
  }

  if (request.method === "GET" && url.pathname === "/health") {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ ok: true }));
    return;
  }

  if (request.method !== "POST" || url.pathname !== "/api/assistant") {
    response.writeHead(404, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ code: "notFound" }));
    return;
  }

  try {
    const body = JSON.parse(await readBody(request));
    if (!body?.connection?.apiKey || (!body?.instruction && !body?.jobDescription)) {
      response.writeHead(400, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ code: "invalidRequest" }));
      return;
    }
    const payload = buildDraft(body);
    console.log(
      `[mock] ${payload.draft.operations.length} operations for resume ${body?.context?.id ?? "?"}`
    );
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(payload));
  } catch {
    response.writeHead(400, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ code: "invalidRequest" }));
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[mock] assistant endpoint on http://0.0.0.0:${PORT}/api/assistant`);
});
