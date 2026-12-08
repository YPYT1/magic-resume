import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  AI_PROVIDER_PRESETS,
  type AIProviderKey,
} from "@/core/types";
import {
  DEFAULT_PROVIDER,
  defaultSettings,
  normalizeBaseUrl,
  type AssistantSettings,
} from "@/core/api";
import {
  STORAGE_KEYS,
  readApiKey,
  readJson,
  writeApiKey,
  writeJson,
} from "./storage";

interface SettingsContextValue {
  settings: AssistantSettings;
  ready: boolean;
  save: (next: AssistantSettings) => Promise<void>;
  update: (patch: Partial<AssistantSettings>) => void;
  selectProvider: (provider: AIProviderKey) => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

type StoredSettings = Omit<AssistantSettings, "apiKey">;

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<AssistantSettings>(defaultSettings());
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [stored, apiKey] = await Promise.all([
        readJson<StoredSettings>(STORAGE_KEYS.settings, defaultSettings()),
        readApiKey(),
      ]);
      if (!active) return;
      setSettings({
        ...defaultSettings(),
        ...stored,
        provider:
          stored.provider && stored.provider in AI_PROVIDER_PRESETS
            ? stored.provider
            : DEFAULT_PROVIDER,
        apiKey,
      });
      setReady(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  const save = useCallback(async (next: AssistantSettings) => {
    const normalized: AssistantSettings = {
      ...next,
      webBaseUrl: normalizeBaseUrl(next.webBaseUrl),
      model: next.model.trim(),
      providerBaseUrl: normalizeBaseUrl(next.providerBaseUrl),
    };
    setSettings(normalized);
    const { apiKey, ...stored } = normalized;
    await Promise.all([writeJson(STORAGE_KEYS.settings, stored), writeApiKey(apiKey)]);
  }, []);

  const update = useCallback((patch: Partial<AssistantSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  const selectProvider = useCallback((provider: AIProviderKey) => {
    const preset = AI_PROVIDER_PRESETS[provider];
    setSettings((current) => ({
      ...current,
      provider,
      protocol: preset.protocol,
      providerBaseUrl: "",
    }));
  }, []);

  const value = useMemo(
    () => ({ settings, ready, save, update, selectProvider }),
    [settings, ready, save, update, selectProvider]
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const value = useContext(SettingsContext);
  if (!value) throw new Error("useSettings must be used inside SettingsProvider");
  return value;
}
