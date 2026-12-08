import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { richTextToPlainText } from "@/core/text";
import type { ResumeData } from "@/core/types";
import { colors } from "./ui";

/** A readable native preview of the resume (not a pixel copy of web themes). */
export function ResumePreview({ resume }: { resume: ResumeData }) {
  const basic = resume.basic ?? {};
  const contact = [basic.phone, basic.email, basic.location]
    .filter((value): value is string => typeof value === "string" && !!value.trim())
    .join(" · ");

  return (
    <View style={styles.page} testID="resume-preview">
      <Text style={styles.name}>{basic.name || resume.title || "未命名简历"}</Text>
      {basic.title ? <Text style={styles.title}>{basic.title}</Text> : null}
      {contact ? <Text style={styles.contact}>{contact}</Text> : null}

      <Section title="工作经历">
        {(resume.experience ?? []).map((item) => (
          <Entry
            key={item.id}
            heading={[item.company, item.position].filter(Boolean).join(" · ")}
            meta={item.date}
            body={richTextToPlainText(item.details)}
          />
        ))}
      </Section>

      <Section title="项目经历">
        {(resume.projects ?? []).map((item) => (
          <Entry
            key={item.id}
            heading={[item.name, item.role].filter(Boolean).join(" · ")}
            meta={item.date}
            body={richTextToPlainText(item.description)}
          />
        ))}
      </Section>

      <Section title="教育经历">
        {(resume.education ?? []).map((item) => (
          <Entry
            key={item.id}
            heading={[item.school, item.major, item.degree].filter(Boolean).join(" · ")}
            meta={[item.startDate, item.endDate].filter(Boolean).join(" - ")}
            body={richTextToPlainText(item.description)}
          />
        ))}
      </Section>

      <Section title="技能">
        <Text style={styles.body}>{richTextToPlainText(resume.skillContent)}</Text>
      </Section>

      <Section title="个人优势">
        <Text style={styles.body}>
          {richTextToPlainText(resume.selfEvaluationContent)}
        </Text>
      </Section>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Entry({ heading, meta, body }: { heading: string; meta?: string; body: string }) {
  if (!heading && !body) return null;
  return (
    <View style={styles.entry}>
      <View style={styles.entryHead}>
        <Text style={styles.entryHeading}>{heading}</Text>
        {meta ? <Text style={styles.entryMeta}>{meta}</Text> : null}
      </View>
      {body ? <Text style={styles.body}>{body}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: 14,
  },
  name: { fontSize: 24, fontWeight: "700", color: colors.text },
  title: { fontSize: 14, color: "#374151", marginTop: -8 },
  contact: { fontSize: 12.5, color: colors.muted, marginTop: -6 },
  section: { gap: 8 },
  sectionTitle: {
    fontSize: 14.5,
    fontWeight: "700",
    color: colors.text,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: 4,
  },
  entry: { gap: 3 },
  entryHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    alignItems: "baseline",
  },
  entryHeading: { fontSize: 13.5, fontWeight: "600", color: colors.text, flexShrink: 1 },
  entryMeta: { fontSize: 11.5, color: colors.muted },
  body: { fontSize: 13, lineHeight: 20, color: "#374151" },
});
