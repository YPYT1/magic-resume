import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Badge, Button, Card, SectionTitle, colors } from "@/components/ui";
import {
  buildAssistantRequest,
  callAssistant,
  assistantErrorMessage,
  validateSettings,
} from "@/core/api";
import {
  ContractError,
  allAssistantTargets,
  buildAssistantResumeContext,
  currentTextForOperation,
  describeDraftScope,
  isDraftExpired,
  isDraftStale,
  parseAssistantDraft,
  resumeFromDraft,
  scopedAssistantContext,
} from "@/core/contract";
import type {
  AssistantDraft,
  AssistantResumeContext,
  AssistantTargets,
  ResumeData,
} from "@/core/types";
import { setPreviewTarget } from "@/state/preview-target";
import { useResumes } from "@/state/resume-store";
import { useSettings } from "@/state/settings-store";

interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "info" | "error";
  content: string;
}

interface DraftRecord {
  draft: AssistantDraft;
  createdAt: string;
  baseUpdatedAt: string;
}

let messageSeq = 0;
const messageId = () => `m_${Date.now().toString(36)}_${++messageSeq}`;

const EMPTY_TARGETS: AssistantTargets = {
  selfEvaluation: false,
  projectIds: [],
  experienceIds: [],
};

export default function AssistantScreen() {
  const {
    selected,
    selectedId,
    resumes,
    select,
    undoLabel,
    undo,
    applyDraftResult,
  } = useResumes();
  const { settings, ready: settingsReady } = useSettings();
  const router = useRouter();

  const [targets, setTargets] = useState<AssistantTargets>(EMPTY_TARGETS);
  const [jd, setJd] = useState("");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draftRecord, setDraftRecord] = useState<DraftRecord | null>(null);
  const [generating, setGenerating] = useState(false);
  const [showScope, setShowScope] = useState(true);
  const [showJd, setShowJd] = useState(false);
  const [expandedOriginal, setExpandedOriginal] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const requestSeq = useRef(0);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const lastResumeId = useRef<string | null>(null);

  const context = useMemo(
    () => (selected ? buildAssistantResumeContext(selected) : null),
    [selected]
  );

  // A new resume starts a clean session: no stale targets or drafts.
  useEffect(() => {
    if (lastResumeId.current === selectedId) return;
    lastResumeId.current = selectedId;
    abortRef.current?.abort();
    requestSeq.current += 1;
    setGenerating(false);
    setMessages([]);
    setDraftRecord(null);
    setJd("");
    setInput("");
    setTargets(context ? allAssistantTargets(context) : EMPTY_TARGETS);
  }, [selectedId, context]);

  const pushMessage = useCallback(
    (role: ChatMessage["role"], content: string) => {
      setMessages((current) => [...current, { id: messageId(), role, content }]);
    },
    []
  );

  const changeTargets = useCallback(
    (next: AssistantTargets) => {
      setTargets(next);
      if (draftRecord) {
        setDraftRecord(null);
        pushMessage("info", "修改范围已变化，请重新生成草稿。");
      }
    },
    [draftRecord, pushMessage]
  );

  const toggleSelfEvaluation = () =>
    changeTargets({ ...targets, selfEvaluation: !targets.selfEvaluation });

  const toggleProject = (id: string) => {
    const on = targets.projectIds.includes(id);
    changeTargets({
      ...targets,
      projectIds: on
        ? targets.projectIds.filter((item) => item !== id)
        : [...targets.projectIds, id],
    });
  };

  const toggleExperience = (id: string) => {
    const on = targets.experienceIds.includes(id);
    changeTargets({
      ...targets,
      experienceIds: on
        ? targets.experienceIds.filter((item) => item !== id)
        : [...targets.experienceIds, id],
    });
  };

  const hasAnyTarget =
    targets.selfEvaluation ||
    targets.projectIds.length > 0 ||
    targets.experienceIds.length > 0;

  const send = useCallback(
    async (
      override?: {
        instruction?: string;
        targets?: AssistantTargets;
        clearDraft?: boolean;
      }
    ) => {
      if (!selected || !context) return;
      const instruction = (override?.instruction ?? input).trim();
      const jobDescription = jd.trim();
      if (!instruction && !jobDescription) {
        Alert.alert("请输入修改要求", "可以填写自然语言指令，或粘贴岗位 JD 后直接生成。");
        return;
      }
      const effectiveTargets = override?.targets ?? targets;
      const anyTarget =
        effectiveTargets.selfEvaluation ||
        effectiveTargets.projectIds.length > 0 ||
        effectiveTargets.experienceIds.length > 0;
      if (!anyTarget) {
        Alert.alert("请选择修改范围", "至少勾选个人优势、一个项目或一段工作经历。");
        return;
      }
      const settingsError = validateSettings(settings);
      if (settingsError) {
        Alert.alert("请先完成设置", settingsError, [
          { text: "去设置", onPress: () => router.navigate("/settings") },
          { text: "取消", style: "cancel" },
        ]);
        return;
      }

      const scoped = scopedAssistantContext(context, effectiveTargets);

      let previousDraft: AssistantDraft | null = null;
      if (draftRecord && !override?.clearDraft) {
        try {
          previousDraft = parseAssistantDraft(draftRecord.draft, scoped, effectiveTargets);
        } catch {
          previousDraft = null;
        }
      }

      pushMessage("user", instruction || "按这份 JD 优化简历");
      setInput("");
      setGenerating(true);

      const controller = new AbortController();
      abortRef.current?.abort();
      abortRef.current = controller;
      const seq = ++requestSeq.current;

      try {
        const { raw } = await callAssistant({
          settings,
          payload: buildAssistantRequest({
            settings,
            context: scoped,
            targets: effectiveTargets,
            instruction,
            jobDescription,
            previousDraft,
          }),
          signal: controller.signal,
        });
        if (seq !== requestSeq.current) return;

        let draft: AssistantDraft;
        try {
          draft = parseAssistantDraft(raw, scoped, effectiveTargets);
        } catch {
          pushMessage("error", "模型返回的内容无法通过校验，请重试或换一种说法。");
          return;
        }

        setDraftRecord({
          draft,
          createdAt: new Date().toISOString(),
          baseUpdatedAt: selected.updatedAt,
        });
        pushMessage(
          "assistant",
          draft.clarification
            ? draft.clarification.message
            : draft.summary || "已生成候选草稿，请检查后决定是否应用。"
        );
      } catch (error) {
        if (controller.signal.aborted || seq !== requestSeq.current) return;
        if (error instanceof ContractError) {
          pushMessage("error", assistantErrorMessage(error.code));
        } else {
          pushMessage(
            "error",
            error instanceof Error && error.name === "AbortError"
              ? "请求已取消。"
              : "网络请求失败，请检查设置中的 Web 服务地址。"
          );
        }
      } finally {
        if (seq === requestSeq.current) setGenerating(false);
      }
    },
    [selected, context, input, jd, hasAnyTarget, settings, targets, draftRecord, pushMessage, router]
  );

  const stop = () => {
    abortRef.current?.abort();
    requestSeq.current += 1;
    setGenerating(false);
    pushMessage("info", "已取消本次请求。");
  };

  const applyDraft = (mode: "current" | "copy") => {
    if (!selected || !draftRecord) return;
    const { draft, createdAt, baseUpdatedAt } = draftRecord;
    if (isDraftExpired(createdAt)) {
      setDraftRecord(null);
      Alert.alert("草稿已过期", "请重新生成。");
      return;
    }
    if (isDraftStale(baseUpdatedAt, selected.updatedAt)) {
      setDraftRecord(null);
      Alert.alert("简历已变化", "当前简历在草稿生成后被修改，请重新生成。");
      return;
    }
    const updated = resumeFromDraft(selected, draft);
    applyResult(updated, mode);
  };

  const applyResult = (updated: ResumeData, mode: "current" | "copy") => {
    const result = applyDraftResult(updated, mode);
    setDraftRecord(null);
    pushMessage(
      "info",
      mode === "copy"
        ? `已另存为副本「${result.title}」，可继续对话或预览导出。`
        : "已应用到当前简历。可用顶部“撤销”恢复本次应用。"
    );
  };

  const previewDraft = () => {
    if (!selected || !draftRecord) return;
    setPreviewTarget(resumeFromDraft(selected, draftRecord.draft));
    router.push("/preview");
  };

  const previewResume = () => {
    if (!selected) return;
    setPreviewTarget(selected);
    router.push("/preview");
  };

  const handleClarification = (optionId: string, label: string) => {
    const isProject = context?.projects.some((item) => item.id === optionId);
    const nextTargets: AssistantTargets = {
      selfEvaluation: false,
      projectIds: isProject ? [optionId] : [],
      experienceIds: isProject ? [] : [optionId],
    };
    changeTargets(nextTargets);
    // The draft only contained a question, so it is not revision material.
    void send({
      instruction: `请修改「${label}」。`,
      targets: nextTargets,
      clearDraft: true,
    });
  };

  if (!settingsReady) return null;

  if (!selected) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
        <View style={styles.emptyWrap}>
          <Text style={styles.emptyTitle}>先选择一份简历</Text>
          <Text style={styles.emptyText}>
            助手需要一份本地简历作为上下文。导入 JSON 或载入示例简历后即可开始。
          </Text>
          <Button label="去简历列表" onPress={() => router.navigate("/")} />
        </View>
      </SafeAreaView>
    );
  }

  const draftScope = draftRecord
    ? describeDraftScope(context ?? buildAssistantResumeContext(selected), draftRecord.draft)
    : [];

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={8}
      >
        <View style={styles.topBar}>
          <View style={styles.topText}>
            <Text style={styles.screenTitle} numberOfLines={1}>
              AI 简历助手
            </Text>
            <Text style={styles.resumeName} numberOfLines={1}>
              {selected.title}
              {selected.basic?.name ? ` · ${selected.basic.name}` : ""}
            </Text>
          </View>
          <View style={styles.topActions}>
            <Button
              label="切换"
              variant="ghost"
              onPress={() => router.navigate("/")}
              style={styles.topButton}
            />
            <Button
              label="预览"
              variant="ghost"
              onPress={previewResume}
              style={styles.topButton}
            />
            {undoLabel ? (
              <Button
                label="撤销"
                variant="danger"
                onPress={() => {
                  undo();
                  pushMessage("info", "已撤销上一次应用，简历已恢复。");
                }}
                style={styles.topButton}
              />
            ) : null}
          </View>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() =>
            scrollRef.current?.scrollToEnd({ animated: true })
          }
        >
          <Pressable onPress={() => setShowScope((value) => !value)}>
            <Card>
              <View style={styles.scopeHeader}>
                <SectionTitle
                  title="修改范围"
                  caption={
                    hasAnyTarget
                      ? "只有勾选的栏目会发送给模型，也只有这些栏目会被改动。"
                      : "尚未勾选任何栏目。"
                  }
                />
                <Text style={styles.chevron}>{showScope ? "收起" : "展开"}</Text>
              </View>
              {showScope ? (
                <View style={styles.scopeList}>
                  <ScopeRow
                    label="个人优势"
                    checked={targets.selfEvaluation}
                    onPress={toggleSelfEvaluation}
                  />
                  {(context?.projects ?? []).map((project) => (
                    <ScopeRow
                      key={project.id}
                      label={`项目 · ${project.name || "未命名项目"}`}
                      checked={targets.projectIds.includes(project.id)}
                      onPress={() => toggleProject(project.id)}
                      indent
                    />
                  ))}
                  {(context?.experiences ?? []).map((experience) => (
                    <ScopeRow
                      key={experience.id}
                      label={`工作 · ${[experience.company, experience.position]
                        .filter(Boolean)
                        .join(" · ") || "未命名经历"}`}
                      checked={targets.experienceIds.includes(experience.id)}
                      onPress={() => toggleExperience(experience.id)}
                      indent
                    />
                  ))}
                </View>
              ) : null}
            </Card>
          </Pressable>

          <Card>
            <Pressable onPress={() => setShowJd((value) => !value)}>
              <View style={styles.scopeHeader}>
                <SectionTitle
                  title={jd.trim() ? "岗位 JD（已填写）" : "岗位 JD（可选）"}
                  caption="粘贴目标岗位描述；留空则按自然语言指令修改。"
                />
                <Text style={styles.chevron}>{showJd ? "收起" : "展开"}</Text>
              </View>
            </Pressable>
            {showJd || jd.trim() ? (
              <TextInput
                value={jd}
                onChangeText={setJd}
                multiline
                placeholder="粘贴 Boss 直聘等平台的岗位 JD…"
                placeholderTextColor={colors.muted}
                style={styles.jdInput}
                maxLength={12000}
              />
            ) : null}
          </Card>

          {messages.length === 0 ? (
            <Card>
              <Text style={styles.guideTitle}>可以这样问</Text>
              {[
                "把个人优势改得更适合这个岗位",
                "把「示例协作平台」项目重写得更突出跨团队推进",
                "按这份 JD 完整优化个人优势、项目和经历",
              ].map((example) => (
                <Pressable
                  key={example}
                  onPress={() => setInput(example)}
                  style={({ pressed }) => [styles.example, pressed && styles.pressed]}
                >
                  <Text style={styles.exampleText}>{example}</Text>
                </Pressable>
              ))}
            </Card>
          ) : null}

          {messages.map((message) => (
            <View
              key={message.id}
              style={[
                styles.bubble,
                message.role === "user" && styles.bubbleUser,
                message.role === "error" && styles.bubbleError,
                message.role === "info" && styles.bubbleInfo,
              ]}
            >
              <Text
                style={[
                  styles.bubbleText,
                  message.role === "user" && styles.bubbleTextUser,
                  message.role === "error" && styles.bubbleTextError,
                ]}
              >
                {message.content}
              </Text>
            </View>
          ))}

          {draftRecord ? (
            <Card style={styles.draftCard}>
              <View style={styles.draftHeader}>
                <View style={styles.draftTitleWrap}>
                  <Text style={styles.draftTitle}>候选草稿</Text>
                  {draftRecord.draft.jobTitle ? (
                    <Badge label={draftRecord.draft.jobTitle} tone="primary" />
                  ) : null}
                </View>
                <Badge label={`${draftRecord.draft.operations.length} 处修改`} tone="success" />
              </View>
              {draftRecord.draft.summary ? (
                <Text style={styles.draftSummary}>{draftRecord.draft.summary}</Text>
              ) : null}

              {draftRecord.draft.operations.map((operation, index) => {
                const key = `${operation.target}:${operation.id ?? index}`;
                const label = draftScope[index] ?? "修改项";
                const original = currentTextForOperation(selected, operation);
                const expanded = expandedOriginal === key;
                return (
                  <View key={key} style={styles.operation}>
                    <Text style={styles.operationLabel}>{label}</Text>
                    <Text style={styles.operationContent}>{operation.content}</Text>
                    {original ? (
                      <Pressable
                        onPress={() => setExpandedOriginal(expanded ? null : key)}
                      >
                        <Text style={styles.link}>
                          {expanded ? "隐藏原文" : "对照原文"}
                        </Text>
                      </Pressable>
                    ) : null}
                    {expanded ? (
                      <View style={styles.originalBox}>
                        <Text style={styles.originalLabel}>原文</Text>
                        <Text style={styles.originalText}>{original}</Text>
                      </View>
                    ) : null}
                  </View>
                );
              })}

              {draftRecord.draft.questions.length ? (
                <View style={styles.questions}>
                  <Text style={styles.questionsTitle}>需要你补充</Text>
                  {draftRecord.draft.questions.map((question) => (
                    <Text key={question} style={styles.question}>
                      · {question}
                    </Text>
                  ))}
                </View>
              ) : null}

              {draftRecord.draft.clarification ? (
                <View style={styles.clarify}>
                  <Text style={styles.clarifyText}>
                    {draftRecord.draft.clarification.message}
                  </Text>
                  <View style={styles.clarifyOptions}>
                    {draftRecord.draft.clarification.options.map((option) => (
                      <Button
                        key={option.id}
                        label={option.label}
                        variant="secondary"
                        onPress={() => handleClarification(option.id, option.label)}
                        style={styles.clarifyButton}
                      />
                    ))}
                  </View>
                </View>
              ) : (
                <View style={styles.draftActions}>
                  <Button
                    label="应用并保存"
                    onPress={() => applyDraft("current")}
                    style={styles.flexButton}
                  />
                  <Button
                    label="另存副本"
                    variant="secondary"
                    onPress={() => applyDraft("copy")}
                    style={styles.flexButton}
                  />
                </View>
              )}
              <View style={styles.draftActions}>
                <Button
                  label="预览草稿"
                  variant="ghost"
                  onPress={previewDraft}
                  style={styles.flexButton}
                />
                <Button
                  label="丢弃草稿"
                  variant="ghost"
                  onPress={() => {
                    setDraftRecord(null);
                    pushMessage("info", "草稿已丢弃，原简历未改变。");
                  }}
                  style={styles.flexButton}
                />
              </View>
            </Card>
          ) : null}

          {selectedId && resumes.length > 1 ? (
            <View style={styles.switcher}>
              <Text style={styles.switcherLabel}>快速切换简历</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {resumes.map((resume) => (
                  <Pressable
                    key={resume.id}
                    onPress={() => select(resume.id)}
                    style={[
                      styles.switchChip,
                      resume.id === selectedId && styles.switchChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.switchChipText,
                        resume.id === selectedId && styles.switchChipTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {resume.title}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.composer}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder={
              draftRecord
                ? "继续提修改要求（基于当前草稿）…"
                : "告诉助手想怎么改这份简历…"
            }
            placeholderTextColor={colors.muted}
            style={styles.composerInput}
            multiline
            maxLength={4000}
          />
          {generating ? (
            <Button label="停止" variant="secondary" onPress={stop} style={styles.sendButton} />
          ) : (
            <Button
              label="发送"
              onPress={() => void send()}
              style={styles.sendButton}
            />
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ScopeRow({
  label,
  checked,
  onPress,
  indent,
}: {
  label: string;
  checked: boolean;
  onPress: () => void;
  indent?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.scopeRow,
        indent && styles.scopeRowIndent,
        pressed && styles.pressed,
      ]}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
    >
      <Text style={[styles.checkbox, checked && styles.checkboxOn]}>
        {checked ? "☑" : "☐"}
      </Text>
      <Text style={styles.scopeLabel} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  topText: { flex: 1, gap: 1 },
  screenTitle: { fontSize: 17, fontWeight: "800", color: colors.text },
  resumeName: { fontSize: 12, color: colors.muted },
  topActions: { flexDirection: "row", gap: 2 },
  topButton: { minHeight: 32, paddingHorizontal: 8 },
  scrollContent: { padding: 14, gap: 12, paddingBottom: 24 },
  scopeHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 8,
  },
  chevron: { fontSize: 12.5, color: colors.primary, fontWeight: "600" },
  scopeList: { gap: 2 },
  scopeRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    paddingVertical: 6,
  },
  scopeRowIndent: { paddingLeft: 12 },
  checkbox: { fontSize: 17, color: colors.muted, lineHeight: 21 },
  checkboxOn: { color: colors.primary },
  scopeLabel: { flex: 1, fontSize: 13.5, color: colors.text, lineHeight: 20 },
  jdInput: {
    minHeight: 110,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#FCFCFD",
    padding: 10,
    fontSize: 13.5,
    lineHeight: 20,
    textAlignVertical: "top",
    color: colors.text,
  },
  guideTitle: { fontSize: 13.5, fontWeight: "700", color: colors.text },
  example: {
    borderRadius: 9,
    backgroundColor: "#F3F5F8",
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  exampleText: { fontSize: 13, color: "#374151" },
  pressed: { opacity: 0.7 },
  bubble: {
    maxWidth: "92%",
    alignSelf: "flex-start",
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  bubbleUser: { alignSelf: "flex-end", backgroundColor: colors.primary, borderColor: colors.primary },
  bubbleError: { backgroundColor: "#FEF3F2", borderColor: "#FDA29B" },
  bubbleInfo: { backgroundColor: "#F2F4F7", borderColor: colors.border },
  bubbleText: { fontSize: 13.5, lineHeight: 20, color: colors.text },
  bubbleTextUser: { color: "#FFFFFF" },
  bubbleTextError: { color: colors.danger },
  draftCard: { borderColor: colors.primary, borderWidth: 1 },
  draftHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  draftTitleWrap: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  draftTitle: { fontSize: 16, fontWeight: "800", color: colors.text },
  draftSummary: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  operation: {
    gap: 5,
    borderRadius: 10,
    backgroundColor: "#F8FAFC",
    padding: 10,
  },
  operationLabel: { fontSize: 12, fontWeight: "700", color: colors.primary },
  operationContent: { fontSize: 13.5, lineHeight: 21, color: colors.text },
  link: { fontSize: 12.5, color: colors.primary, fontWeight: "600" },
  originalBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: 6,
    gap: 3,
  },
  originalLabel: { fontSize: 11.5, color: colors.muted, fontWeight: "700" },
  originalText: { fontSize: 12.5, lineHeight: 19, color: colors.muted },
  questions: { gap: 3, backgroundColor: "#FFFBEB", borderRadius: 10, padding: 10 },
  questionsTitle: { fontSize: 12.5, fontWeight: "700", color: colors.warning },
  question: { fontSize: 12.5, lineHeight: 19, color: "#7A4A06" },
  clarify: { gap: 8 },
  clarifyText: { fontSize: 13.5, lineHeight: 20, color: colors.text },
  clarifyOptions: { gap: 8 },
  clarifyButton: { alignSelf: "stretch" },
  draftActions: { flexDirection: "row", gap: 8 },
  flexButton: { flex: 1 },
  switcher: { gap: 6 },
  switcherLabel: { fontSize: 12, color: colors.muted },
  switchChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginRight: 8,
    maxWidth: 200,
  },
  switchChipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  switchChipText: { fontSize: 12.5, color: colors.text },
  switchChipTextActive: { color: colors.primary, fontWeight: "700" },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 10 : 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  composerInput: {
    flex: 1,
    maxHeight: 120,
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#FCFCFD",
    paddingHorizontal: 12,
    paddingTop: 11,
    paddingBottom: 10,
    fontSize: 14,
    color: colors.text,
    textAlignVertical: "top",
  },
  sendButton: { minWidth: 72 },
  emptyWrap: {
    flex: 1,
    justifyContent: "center",
    padding: 28,
    gap: 12,
  },
  emptyTitle: { fontSize: 22, fontWeight: "800", color: colors.text },
  emptyText: { fontSize: 14, lineHeight: 21, color: colors.muted },
});
