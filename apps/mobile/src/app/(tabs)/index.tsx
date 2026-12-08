import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Badge, Button, Card, SectionTitle, colors } from "@/components/ui";
import { ContractError } from "@/core/contract";
import { resumeSummaryLabel } from "@/core/resume";
import type { ResumeData } from "@/core/types";
import { setPreviewTarget } from "@/state/preview-target";
import { useResumes } from "@/state/resume-store";

export default function ResumesScreen() {
  const { resumes, selectedId, importResume, addSampleResume, select, remove } =
    useResumes();
  const [importing, setImporting] = useState(false);
  const router = useRouter();

  const handleImport = async () => {
    setImporting(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["application/json", "text/plain", "application/octet-stream"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      const text = await new File(asset.uri).text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new ContractError("invalidResume");
      }
      importResume(parsed);
      Alert.alert("导入成功", "已加入本地简历列表并设为当前简历。");
    } catch (error) {
      const message =
        error instanceof ContractError
          ? "文件不是有效的 Magic Resume JSON（需包含标题或姓名/邮箱）。"
          : error instanceof Error
            ? error.message
            : "导入失败，请重试。";
      Alert.alert("导入失败", message);
    } finally {
      setImporting(false);
    }
  };

  const handleSample = () => {
    addSampleResume();
    Alert.alert("已载入示例简历", "示例数据仅用于试用功能，不会上传。");
  };

  const openPreview = (resume: ResumeData) => {
    setPreviewTarget(resume);
    router.push("/preview");
  };

  const confirmRemove = (resume: ResumeData) => {
    Alert.alert("删除简历", `确定删除「${resume.title}」？此操作不可撤销。`, [
      { text: "取消", style: "cancel" },
      { text: "删除", style: "destructive", onPress: () => remove(resume.id) },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>我的简历</Text>
            <Text style={styles.subtitle}>
              从 Magic Resume 导出的 JSON 文件导入，数据只保存在本机。
            </Text>
          </View>
          <Badge label={`${resumes.length} 份`} />
        </View>

        <View style={styles.actions}>
          <Button
            label="导入 JSON 简历"
            onPress={() => void handleImport()}
            busy={importing}
            style={styles.actionButton}
          />
          <Button
            label="载入示例简历"
            variant="secondary"
            onPress={handleSample}
            style={styles.actionButton}
          />
        </View>

        <Card>
          <SectionTitle
            title="本地简历"
            caption="选择一份作为助手的当前简历。切换简历会重置对话草稿。"
          />
          {resumes.length === 0 ? (
            <Text style={styles.empty}>
              还没有简历。先导入网页端导出的 JSON，或载入示例简历体验。
            </Text>
          ) : (
            resumes.map((resume) => {
              const active = resume.id === selectedId;
              return (
                <Pressable
                  key={resume.id}
                  onPress={() => select(resume.id)}
                  style={({ pressed }) => [
                    styles.resumeRow,
                    active && styles.resumeRowActive,
                    pressed && styles.rowPressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <View style={styles.resumeMain}>
                    <Text style={styles.resumeTitle}>
                      {resumeSummaryLabel(resume)}
                    </Text>
                    <Text style={styles.resumeMeta}>
                      {resume.basic?.title || "未填写求职方向"} · 更新于{" "}
                      {formatWhen(resume.updatedAt)}
                    </Text>
                  </View>
                  {active ? <Badge label="当前" tone="primary" /> : null}
                  <View style={styles.rowActions}>
                    <Button
                      label="预览"
                      variant="ghost"
                      onPress={() => openPreview(resume)}
                      style={styles.smallButton}
                    />
                    <Button
                      label="删除"
                      variant="ghost"
                      onPress={() => confirmRemove(resume)}
                      style={styles.smallButton}
                    />
                  </View>
                </Pressable>
              );
            })
          )}
        </Card>

        {selectedId ? (
          <Button label="去 AI 助手修改简历 →" onPress={() => router.navigate("/assistant")} />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const formatWhen = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "未知";
  return `${date.getMonth() + 1}月${date.getDate()}日`;
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  headerText: { flex: 1, gap: 4 },
  title: { fontSize: 26, fontWeight: "800", color: colors.text },
  subtitle: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  actions: { flexDirection: "row", gap: 10 },
  actionButton: { flex: 1 },
  empty: { fontSize: 13.5, color: colors.muted, lineHeight: 20 },
  resumeRow: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 8,
  },
  resumeRowActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  rowPressed: { opacity: 0.8 },
  resumeMain: { gap: 3 },
  resumeTitle: { fontSize: 15, fontWeight: "700", color: colors.text },
  resumeMeta: { fontSize: 12, color: colors.muted },
  rowActions: { flexDirection: "row", gap: 4 },
  smallButton: { minHeight: 32, paddingHorizontal: 10 },
});
