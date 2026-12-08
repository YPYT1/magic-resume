import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from "react-native";

export const colors = {
  bg: "#F6F7F9",
  surface: "#FFFFFF",
  border: "#E2E5EA",
  text: "#1A1D21",
  muted: "#6B7280",
  primary: "#2563EB",
  primarySoft: "#E8EFFD",
  danger: "#B42318",
  success: "#067647",
  warning: "#B54708",
};

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({
  title,
  caption,
}: {
  title: string;
  caption?: string;
}) {
  return (
    <View style={styles.sectionTitle}>
      <Text style={styles.h2}>{title}</Text>
      {caption ? <Text style={styles.caption}>{caption}</Text> : null}
    </View>
  );
}

export function Button({
  label,
  onPress,
  disabled,
  busy,
  variant = "primary",
  style,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  style?: ViewStyle;
}) {
  const isDisabled = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!isDisabled }}
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.button,
        variant === "primary" && styles.buttonPrimary,
        variant === "secondary" && styles.buttonSecondary,
        variant === "ghost" && styles.buttonGhost,
        variant === "danger" && styles.buttonDanger,
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator
          size="small"
          color={variant === "primary" ? "#FFFFFF" : colors.primary}
        />
      ) : (
        <Text
          style={[
            styles.buttonLabel,
            variant === "primary" && styles.buttonLabelPrimary,
            variant === "danger" && styles.buttonLabelDanger,
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  ...props
}: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        {...props}
        style={[styles.input, props.multiline && styles.inputMultiline, props.style]}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Badge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "primary" | "success" | "warning";
}) {
  return (
    <View
      style={[
        styles.badge,
        tone === "primary" && { backgroundColor: colors.primarySoft },
        tone === "success" && { backgroundColor: "#E7F6EC" },
        tone === "warning" && { backgroundColor: "#FEF3E7" },
      ]}
    >
      <Text
        style={[
          styles.badgeText,
          tone === "primary" && { color: colors.primary },
          tone === "success" && { color: colors.success },
          tone === "warning" && { color: colors.warning },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 14,
    gap: 10,
  },
  sectionTitle: { gap: 2 },
  h2: { fontSize: 17, fontWeight: "700", color: colors.text },
  caption: { fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  button: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
  },
  buttonPrimary: { backgroundColor: colors.primary },
  buttonSecondary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  buttonGhost: { backgroundColor: "transparent" },
  buttonDanger: { backgroundColor: "#FEE4E2" },
  buttonLabel: { fontSize: 14.5, fontWeight: "600", color: colors.text },
  buttonLabelPrimary: { color: "#FFFFFF" },
  buttonLabelDanger: { color: colors.danger },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.45 },
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: "600", color: colors.text },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    backgroundColor: "#FCFCFD",
  },
  inputMultiline: { minHeight: 96, textAlignVertical: "top" },
  hint: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "#EEF0F3",
    alignSelf: "flex-start",
  },
  badgeText: { fontSize: 11.5, fontWeight: "600", color: colors.muted },
});
