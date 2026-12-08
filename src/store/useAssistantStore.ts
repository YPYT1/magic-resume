import { create } from "zustand";
import { persist } from "zustand/middleware";
import { generateUUID } from "@/utils/uuid";
import { ASSISTANT_LIMITS, type AssistantDraft } from "@/lib/assistant/types";

const MAX_MESSAGES = 60;
const MAX_MESSAGE_CHARS = 4_000;
const MAX_PREVIOUS_DRAFTS = 5;

export interface AssistantChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  at: string;
  /** A failed request is rendered differently from a successful reply. */
  tone?: "error" | "info";
}

export interface AssistantDraftRecord {
  draft: AssistantDraft;
  /** When the draft was generated; used to expire restored drafts. */
  createdAt: string;
  /** Resume `updatedAt` when the draft was generated; guards stale applies. */
  baseUpdatedAt: string;
}

interface AssistantSessionState {
  resumeId: string | null;
  jobDescription: string;
  messages: AssistantChatMessage[];
  draft: AssistantDraftRecord | null;
  previousDrafts: AssistantDraftRecord[];
  setResume: (resumeId: string | null) => void;
  setJobDescription: (value: string) => void;
  addMessage: (
    message: Omit<AssistantChatMessage, "id" | "at"> & { at?: string }
  ) => void;
  setDraft: (record: AssistantDraftRecord) => void;
  restorePreviousDraft: () => void;
  clearDraft: () => void;
  clearSession: () => void;
}

const clip = (value: string) =>
  value.length > MAX_MESSAGE_CHARS ? `${value.slice(0, MAX_MESSAGE_CHARS)}…` : value;

export const useAssistantStore = create<AssistantSessionState>()(
  persist(
    (set) => ({
      resumeId: null,
      jobDescription: "",
      messages: [],
      draft: null,
      previousDrafts: [],

      setResume: (resumeId) =>
        set((state) => {
          if (state.resumeId === resumeId) return state;
          // Choosing the first resume for an empty session keeps anything the
          // user already typed (for example a pasted JD). Switching to another
          // resume clears the conversation so context never leaks across.
          const firstSelection = state.resumeId === null;
          return {
            resumeId,
            draft: null,
            previousDrafts: [],
            messages: firstSelection ? state.messages : [],
            jobDescription: firstSelection ? state.jobDescription : "",
          };
        }),
      setJobDescription: (value) =>
        set({ jobDescription: clip(value).slice(0, ASSISTANT_LIMITS.maxJobDescriptionChars) }),
      addMessage: (message) =>
        set((state) => ({
          messages: [
            ...state.messages,
            {
              id: generateUUID(),
              at: message.at ?? new Date().toISOString(),
              role: message.role,
              content: clip(message.content),
              tone: message.tone,
            },
          ].slice(-MAX_MESSAGES),
        })),
      setDraft: (record) =>
        set((state) => ({
          draft: record,
          previousDrafts: state.draft
            ? [state.draft, ...state.previousDrafts].slice(0, MAX_PREVIOUS_DRAFTS)
            : state.previousDrafts,
        })),
      restorePreviousDraft: () =>
        set((state) => {
          const [previous, ...rest] = state.previousDrafts;
          if (!previous) return state;
          return {
            draft: previous,
            previousDrafts: state.draft
              ? [state.draft, ...rest].slice(0, MAX_PREVIOUS_DRAFTS)
              : rest,
          };
        }),
      clearDraft: () => set({ draft: null }),
      clearSession: () =>
        set({
          resumeId: null,
          jobDescription: "",
          messages: [],
          draft: null,
          previousDrafts: [],
        }),
    }),
    {
      name: "assistant-session-v1",
      version: 1,
      partialize: ({ resumeId, jobDescription, messages, draft, previousDrafts }) => ({
        resumeId,
        jobDescription,
        messages,
        draft,
        previousDrafts,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state?.draft) return;
        const createdAt = Date.parse(state.draft.createdAt);
        const expired =
          !Number.isFinite(createdAt) ||
          Date.now() - createdAt > ASSISTANT_LIMITS.draftTtlMs;
        if (expired) {
          state.draft = null;
          state.previousDrafts = [];
        }
      },
    }
  )
);
