import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { File, Paths } from "expo-file-system";
import {
  resumeFileName,
  resumeToJson,
  resumeToMarkdown,
  resumeToPdfHtml,
} from "@/core/export";
import type { ResumeData } from "@/core/types";

export interface ExportResult {
  uri: string;
  fileName: string;
}

const ensureSharing = async () => {
  if (!(await Sharing.isAvailableAsync()))
    throw new Error("当前设备不支持系统分享。");
};

const writeAndShare = async (
  fileName: string,
  content: string,
  mimeType: string
): Promise<ExportResult> => {
  const file = new File(Paths.cache, fileName);
  if (file.exists) file.delete();
  file.create();
  await file.write(content);
  await ensureSharing();
  await Sharing.shareAsync(file.uri, {
    mimeType,
    dialogTitle: `导出 ${fileName}`,
    UTI: mimeType === "application/json" ? "public.json" : "net.daringfireball.markdown",
  });
  return { uri: file.uri, fileName };
};

export const exportResumeAsJson = (resume: ResumeData) =>
  writeAndShare(
    resumeFileName(resume, "json"),
    resumeToJson(resume),
    "application/json"
  );

export const exportResumeAsMarkdown = (resume: ResumeData) =>
  writeAndShare(
    resumeFileName(resume, "md"),
    resumeToMarkdown(resume),
    "text/markdown"
  );

/** Render the PDF locally with the device print engine (no server needed). */
export const generateResumePdf = async (resume: ResumeData): Promise<ExportResult> => {
  const result = await Print.printToFileAsync({
    html: resumeToPdfHtml(resume),
    width: 595,
    height: 842,
  });
  const fileName = resumeFileName(resume, "pdf");
  const target = new File(Paths.cache, fileName);
  if (target.exists) target.delete();
  const generated = new File(result.uri);
  await generated.move(target);
  return { uri: target.uri, fileName };
};

export const shareResumePdf = async (uri: string, fileName: string) => {
  await ensureSharing();
  await Sharing.shareAsync(uri, {
    mimeType: "application/pdf",
    dialogTitle: `分享 ${fileName}`,
    UTI: "com.adobe.pdf",
  });
};

export const previewPdf = async (uri: string) => {
  const file = new File(uri);
  if (await File.canPreview(file)) {
    await File.preview(file);
    return true;
  }
  return false;
};
