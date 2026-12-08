import { describe, expect, it } from "vitest";
import { ContractError } from "../contract";
import {
  getSafeFileName,
  resumeToJson,
  resumeToMarkdown,
  resumeToPdfHtml,
} from "../export";
import {
  cloneResumeWithNewId,
  createSampleResume,
  normalizeImportedResume,
} from "../resume";

describe("resume import", () => {
  it("rejects unrelated JSON and accepts a web export", () => {
    expect(() => normalizeImportedResume({ foo: "bar" })).toThrow(ContractError);
    const sample = createSampleResume();
    const imported = normalizeImportedResume(JSON.parse(JSON.stringify(sample)));
    expect(imported.id).toBe(sample.id);
    expect(imported.projects).toHaveLength(2);
    expect(imported.experience[0]!.details).toContain("企业协作产品");
  });

  it("fills defaults for older files and keeps unknown fields", () => {
    const imported = normalizeImportedResume({
      title: "旧版简历",
      basic: { name: "张三" },
      extra: { keep: true },
    });
    expect(imported.id).toMatch(/^resume_/);
    expect(imported.projects).toEqual([]);
    expect(imported.selfEvaluationContent).toBe("");
    expect(imported.basic.email).toBe("");
    expect((imported as Record<string, unknown>).extra).toEqual({ keep: true });
  });

  it("gives clones a new id and title", () => {
    const sample = createSampleResume();
    const clone = cloneResumeWithNewId(sample, "岗位版");
    expect(clone.id).not.toBe(sample.id);
    expect(clone.title).toContain("岗位版");
    expect(clone.projects).toEqual(sample.projects);
  });
});

describe("exports", () => {
  it("produces JSON that round-trips", () => {
    const sample = createSampleResume();
    const parsed = JSON.parse(resumeToJson(sample));
    expect(parsed.id).toBe(sample.id);
    expect(parsed.basic.name).toBe("示例用户");
  });

  it("produces markdown sections with bullets", () => {
    const sample = createSampleResume();
    const markdown = resumeToMarkdown(sample);
    expect(markdown).toContain("# 示例简历 · 产品经理");
    expect(markdown).toContain("## 工作经历");
    expect(markdown).toContain("## 项目经历");
    expect(markdown).toContain("## 个人优势");
    expect(markdown).toContain("- 主导 3 个核心模块从 0 到 1 上线。");
  });

  it("produces an A4 HTML document and escapes untrusted text", () => {
    const sample = createSampleResume();
    sample.selfEvaluationContent = "<p>优势 <script>alert(1)</script></p>";
    const html = resumeToPdfHtml(sample);
    expect(html).toContain("@page { size: A4");
    expect(html).toContain("示例用户");
    // Tags are stripped by the rich-text sanitizer, so only inert text remains.
    expect(html).not.toContain("<script>");
    expect(html).toContain("alert(1)");
  });

  it("sanitizes file names", () => {
    expect(getSafeFileName('a/b:c*?"<>|')).toBe("a_b_c______");
  });
});
