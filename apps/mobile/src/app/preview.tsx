import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ResumePreview } from "@/components/resume-preview";
import { Button, Card, colors } from "@/components/ui";
import {
  exportResumeAsJson,
  exportResumeAsMarkdown,
  generateResumePdf,
  previewPdf,
  shareResumePdf,
} from "@/services/export-files";
import { getPreviewTarget } from "@/state/preview-target";
import { useResumes } from "@/state/resume-store";

type ExportKind = "pdf" | "json" | "markdown";

export default function PreviewScreen() {
  const { selected } = useResumes();
  const router = useRouter();
  const resume = useMemo(() => getPreviewTarget() ?? selected, [selected]);
  const [busy, setBusy] = useState<ExportKind | null>(null);

  const run = async (kind: ExportKind, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    try {
      await action();
    } catch (error) {
      Alert.alert(
        "导出失败",
        error instanceof Error ? error.message : "请稍后重试。"
      );
    } finally {
      setBusy(null);
    }
  };

  const handlePdf = () => {
    if (!resume) return;
    void run("pdf", async () => {
      const pdf = await generateResumePdf(resume);
      Alert.alert("PDF 已生成", `${pdf.fileName}\n先预览确认，或直接分享/保存。`, [
        {
          text: "分享",
          onPress: () => {
            void shareResumePdf(pdf.uri, pdf.fileName).catch(() =>
              Alert.alert("分享失败", "当前设备无法打开系统分享。")
            );
          },
        },
        {
          text: "预览 PDF",
          onPress: () => {
            void previewPdf(pdf.uri).then((ok) => {
              if (!ok) Alert.alert("无法预览", "该设备没有可用的 PDF 预览器。");
            });
          },
        },
        { text: "稍后", style: "cancel" },
      ]);
    });
  };

  if (!resume) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.empty}>
          <Text style={styles.muted}>没有可预览的简历。</Text>
          <Button label="返回" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Card>
          <Text style={styles.name}>{resume.title}</Text>
          <Text style={styles.muted}>
            这是应用草稿后的快照。PDF 使用设备本地排版生成，版式与网页端模板不同。
          </Text>
          <View style={styles.actions}>
            <Button
              label="PDF"
              onPress={handlePdf}
              busy={busy === "pdf"}
              style={styles.action}
            />
            <Button
              label="JSON"
              variant="secondary"
              onPress={() =>
                resume &&
                void run("json", async () => {
                  await exportResumeAsJson(resume);
                })
              }
              busy={busy === "json"}
              style={styles.action}
            />
            <Button
              label="Markdown"
              variant="secondary"
              onPress={() =>
                resume &&
                void run("markdown", async () => {
                  await exportResumeAsMarkdown(resume);
                })
              }
              busy={busy === "markdown"}
              style={styles.action}
            />
          </View>
        </Card>

        <ResumePreview resume={resume} />

        <Button label="返回助手" variant="secondary" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, gap: 12, paddingBottom: 32 },
  empty: { flex: 1, justifyContent: "center", alignItems: "center", gap: 12 },
  muted: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  name: { fontSize: 18, fontWeight: "800", color: colors.text },
  actions: { flexDirection: "row", gap: 8 },
  action: { flex: 1 },
});
