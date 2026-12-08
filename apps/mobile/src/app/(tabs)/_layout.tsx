import { Tabs } from "expo-router";
import React from "react";
import { Text } from "react-native";
import { colors } from "@/components/ui";

const iconStyle = { fontSize: 18 } as const;

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
        tabBarLabelStyle: { fontSize: 11.5, fontWeight: "600" },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "简历",
          tabBarIcon: ({ color }) => (
            <Text style={[iconStyle, { color }]}>📄</Text>
          ),
        }}
      />
      <Tabs.Screen
        name="assistant"
        options={{
          title: "助手",
          tabBarIcon: ({ color }) => (
            <Text style={[iconStyle, { color }]}>💬</Text>
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: "设置",
          tabBarIcon: ({ color }) => (
            <Text style={[iconStyle, { color }]}>⚙️</Text>
          ),
        }}
      />
    </Tabs>
  );
}
