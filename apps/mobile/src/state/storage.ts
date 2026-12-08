import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

export const STORAGE_KEYS = {
  resumes: "magic-resume/resumes/v1",
  selectedResume: "magic-resume/selected/v1",
  settings: "magic-resume/settings/v1",
} as const;

// SecureStore only accepts alphanumerics plus ".", "-", "_" in keys.
const API_KEY_NAME = "magic-resume.ai-api-key";

export const readJson = async <T>(key: string, fallback: T): Promise<T> => {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

export const writeJson = async (key: string, value: unknown) => {
  await AsyncStorage.setItem(key, JSON.stringify(value));
};

export const readApiKey = async (): Promise<string> => {
  try {
    return (await SecureStore.getItemAsync(API_KEY_NAME)) ?? "";
  } catch {
    return "";
  }
};

export const writeApiKey = async (value: string) => {
  if (!value) {
    await SecureStore.deleteItemAsync(API_KEY_NAME);
    return;
  }
  await SecureStore.setItemAsync(API_KEY_NAME, value);
};
