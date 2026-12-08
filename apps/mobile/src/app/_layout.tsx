import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ResumeProvider } from "@/state/resume-store";
import { SettingsProvider } from "@/state/settings-store";

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <ResumeProvider>
          <StatusBar style="dark" />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen
              name="preview"
              options={{
                headerShown: true,
                title: "简历预览与导出",
                presentation: "card",
              }}
            />
          </Stack>
        </ResumeProvider>
      </SettingsProvider>
    </SafeAreaProvider>
  );
}
