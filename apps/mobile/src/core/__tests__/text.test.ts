import { describe, expect, it } from "vitest";
import { richTextToPlainText, textToRichText } from "../text";

describe("rich text conversion", () => {
  it("converts paragraphs and lists to plain text", () => {
    expect(
      richTextToPlainText("<p>第一段</p><ul><li>要点一</li><li>要点二</li></ul>")
    ).toBe("第一段\n- 要点一\n- 要点二");
  });

  it("escapes model output instead of executing tags", () => {
    const html = textToRichText('<script>alert("x")</script>');
    expect(html).toBe(
      "<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>"
    );
    expect(html).not.toContain("<script>");
  });

  it("renders bullet lines as a single list and bold markers", () => {
    expect(textToRichText("- 完成 **核心** 模块\n- 上线")).toBe(
      "<ul><li>完成 <strong>核心</strong> 模块</li><li>上线</li></ul>"
    );
  });

  it("round-trips plain text without HTML markup", () => {
    const plain = "负责需求分析\n- 推动上线";
    expect(richTextToPlainText(textToRichText(plain))).toBe(plain);
  });
});
