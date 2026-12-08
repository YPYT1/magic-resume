import React, { useEffect, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Field, SectionTitle, colors } from "@/components/ui";
import {
  normalizeBaseUrl,
  validateSettings,
} from "@/core/api";
import {
  AI_PROVIDER_PRESETS,
  type AIProviderKey,
} from "@/core/types";
import { useSettings } from "@/state/settings-store";

export default function SettingsScreen() {
  const { settings, ready, save, update, selectProvider } = useSettings();
  const [draft, setDraft] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (ready) setDraft(settings);
  }, [ready, settings]);

  const preset = AI_PROVIDER_PRESETS[draft.provider];

  const handleSave = async () => {
    const error = validateSettings(draft);
    if (error) {
      Alert.alert("配置不完整", error);
      return;
    }
    setSaving(true);
    try {
      await save(draft);
      Alert.alert("已保存", "配置已保存。API Key 存放在设备安全存储中。");
    } catch (error) {
      console.error("save settings failed", error);
      Alert.alert(
        "保存失败",
        error instanceof Error ? error.message : "请检查设备存储权限后重试。"
      );
    } finally {
      setSaving(false);
    }
  };

  const checkService = async () => {
    if (!normalizeBaseUrl(draft.webBaseUrl)) {
      Alert.alert("请先填写 Web 服务地址");
      return;
    }
    setChecking(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(
        `${normalizeBaseUrl(draft.webBaseUrl)}/api/assistant`,
        { method: "GET", signal: controller.signal }
      );
      // Any HTTP answer means the service is reachable; GET is not supported
      // by design, so 404/405 are healthy results here.
      Alert.alert(
        "服务可达",
        `服务器返回 HTTP ${response.status}。可以继续配置模型并开始对话。`
      );
    } catch (error) {
      Alert.alert(
        "无法连接",
        error instanceof Error && error.name === "AbortError"
          ? "连接超时，请检查地址、网络或服务是否启动。"
          : "请求失败。Android 模拟器访问电脑本机请用 http://10.0.2.2:端口。"
      );
    } finally {
      clearTimeout(timer);
      setChecking(false);
    }
  };

  if (!ready) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.loading}>
          <Text style={styles.muted}>正在读取配置…</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.title}>设置</Text>
          <Text style={styles.subtitle}>
            手机端只负责把请求转发给自建的 Magic Resume Web 服务；模型 API Key
            不会写入安装包。
          </Text>
        </View>

        <Card>
          <SectionTitle
            title="Web 服务"
            caption="填写已部署的 Magic Resume 站点地址，不要带结尾斜杠。"
          />
          <Field
            label="Base URL"
            value={draft.webBaseUrl}
            onChangeText={(value) => setDraft({ ...draft, webBaseUrl: value })}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="https://resume.example.com"
          />
          <Text style={styles.hint}>
            本机开发：Android 模拟器访问电脑上的服务用 http://10.0.2.2:5173；真机用电脑局域网 IP。
            手机端不会自动使用 localhost。
          </Text>
          <Button
            label="检查服务是否可达"
            variant="secondary"
            onPress={() => void checkService()}
            busy={checking}
          />
        </Card>

        <Card>
          <SectionTitle
            title="模型服务"
            caption="与网页端一致：由 Web 服务转发到所选模型提供商。"
          />
          <Text style={styles.label}>服务商</Text>
          <View style={styles.providerRow}>
            {(Object.keys(AI_PROVIDER_PRESETS) as AIProviderKey[]).map((key) => {
              const active = draft.provider === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => {
                    selectProvider(key);
                    const next = AI_PROVIDER_PRESETS[key];
                    setDraft((current) => ({
                      ...current,
                      provider: key,
                      protocol: next.protocol,
                      providerBaseUrl: "",
                    }));
                  }}
                  style={[styles.chip, active && styles.chipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {AI_PROVIDER_PRESETS[key].label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Field
            label="模型名称"
            value={draft.model}
            onChangeText={(value) => setDraft({ ...draft, model: value })}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={preset.modelHint || "例如 deepseek-chat"}
          />
          <Field
            label="API Key"
            value={draft.apiKey}
            onChangeText={(value) => setDraft({ ...draft, apiKey: value })}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            placeholder="粘贴模型服务商 API Key"
            hint="保存后写入 Expo SecureStore；不会提交到仓库或打进 APK。"
          />
          <Field
            label="模型 Base URL（可选）"
            value={draft.providerBaseUrl}
            onChangeText={(value) => setDraft({ ...draft, providerBaseUrl: value })}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={preset.baseUrl}
            hint={`留空使用 ${preset.label} 默认地址；协议：${draft.protocol}`}
          />
        </Card>

        <Button label="保存设置" onPress={() => void handleSave()} busy={saving} />

        <Text style={styles.footer}>
          隐私：对话只发送当前选中的简历栏目（个人优势、勾选的项目与工作经历）以及
          JD/指令；不会发送照片、身份资料或未勾选的栏目。
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  muted: { color: colors.muted },
  header: { gap: 5 },
  title: { fontSize: 26, fontWeight: "800", color: colors.text },
  subtitle: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  label: { fontSize: 13, fontWeight: "600", color: colors.text },
  hint: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  footer: { fontSize: 12, color: colors.muted, lineHeight: 18 },
  providerRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#FCFCFD",
  },
  chipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  chipText: { fontSize: 13, color: colors.text, fontWeight: "600" },
  chipTextActive: { color: colors.primary },
});
