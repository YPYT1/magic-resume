import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type AssistantMobileView = "chat" | "preview";

export interface AssistantMobileLayoutProps {
  /** Controlled active view on phones. Desktop always shows both panes. */
  view: AssistantMobileView;
  onViewChange: (view: AssistantMobileView) => void;
  chat: ReactNode;
  preview: ReactNode;
  labels: { chat: string; preview: string };
}

/**
 * Visual viewport insets below this are address-bar/URL-chrome churn rather
 * than an open software keyboard.
 */
const KEYBOARD_MIN_INSET = 120;

/**
 * Mobile shell for the assistant page.
 *
 * - Renders `chat` and `preview` exactly once each. Nothing is unmounted when
 *   switching views, so draft text, component state and the single resume
 *   preview DOM (and its id) are preserved across switches.
 * - Below `md` only the controlled `view` is displayed; the switcher is a
 *   WAI-ARIA tablist with roving tabindex and arrow/Home/End keys.
 * - From `md` up the wrappers become `display: contents`, so the existing
 *   desktop side-by-side sections passed by the page keep their own widths.
 * - Bottom safe-area padding and the software-keyboard inset are applied by
 *   this component; it performs no model requests and no persistence.
 */
export default function AssistantMobileLayout({
  view,
  onViewChange,
  chat,
  preview,
  labels,
}: AssistantMobileLayoutProps) {
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const chatTabId = `${baseId}-chat-tab`;
  const previewTabId = `${baseId}-preview-tab`;
  const chatPanelId = `${baseId}-chat-panel`;
  const previewPanelId = `${baseId}-preview-panel`;

  const chatTabRef = useRef<HTMLButtonElement>(null);
  const previewTabRef = useRef<HTMLButtonElement>(null);
  const chatPanelRef = useRef<HTMLDivElement>(null);
  const previewPanelRef = useRef<HTMLDivElement>(null);

  // Height of the area covered by the on-screen keyboard. `100dvh` does not
  // shrink for the software keyboard on iOS, so the composer would otherwise
  // stay hidden behind it.
  const [keyboardInset, setKeyboardInset] = useState(0);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;

    let frame = 0;
    const measure = () => {
      frame = 0;
      // Intentional: `offsetTop` is not subtracted. When iOS pans the visual
      // viewport, padding the full keyboard height only over-reserves space,
      // while subtracting would under-reserve and hide the composer.
      const inset = Math.round(window.innerHeight - viewport.height);
      setKeyboardInset(inset >= KEYBOARD_MIN_INSET ? inset : 0);
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(measure);
    };

    measure();
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
    };
  }, []);

  const selectView = useCallback(
    (next: AssistantMobileView) => {
      if (next === view) return;
      // Leaving a pane hides it with `display: none`; blur its active control
      // first so the mobile keyboard closes instead of covering the new pane.
      const leaving = next === "chat" ? previewPanelRef.current : chatPanelRef.current;
      const active = document.activeElement;
      if (leaving && active instanceof HTMLElement && leaving.contains(active)) {
        active.blur();
      }
      onViewChange(next);
    },
    [onViewChange, view]
  );

  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: AssistantMobileView | null = null;
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowRight":
        // Two tabs: either horizontal arrow moves to the other tab.
        next = view === "chat" ? "preview" : "chat";
        break;
      case "Home":
        next = "chat";
        break;
      case "End":
        next = "preview";
        break;
      default:
        return;
    }
    event.preventDefault();
    selectView(next);
    (next === "chat" ? chatTabRef : previewTabRef).current?.focus();
  };

  const tabs = [
    {
      value: "chat" as const,
      label: labels.chat,
      tabId: chatTabId,
      panelId: chatPanelId,
      ref: chatTabRef,
    },
    {
      value: "preview" as const,
      label: labels.preview,
      tabId: previewTabId,
      panelId: previewPanelId,
      ref: previewTabRef,
    },
  ];

  return (
    <div
      data-assistant-mobile-layout=""
      data-assistant-view={view}
      className="flex min-h-0 min-w-0 flex-1 flex-col pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:flex-row"
      style={{
        // The keyboard covers the home-indicator inset, so only fall back to
        // the safe area while it is closed.
        paddingBottom:
          keyboardInset > 0 ? `${keyboardInset}px` : "env(safe-area-inset-bottom)",
      }}
    >
      <div
        role="tablist"
        aria-label={`${labels.chat} / ${labels.preview}`}
        aria-orientation="horizontal"
        onKeyDown={handleTabKeyDown}
        className="flex shrink-0 items-center gap-1 border-b border-border/60 px-3 py-1.5 md:hidden"
      >
        {tabs.map((tab) => {
          const selected = view === tab.value;
          return (
            <Button
              key={tab.value}
              ref={tab.ref}
              id={tab.tabId}
              type="button"
              role="tab"
              size="sm"
              variant={selected ? "default" : "outline"}
              aria-selected={selected}
              aria-controls={tab.panelId}
              tabIndex={selected ? 0 : -1}
              className="h-9 flex-1"
              onClick={() => selectView(tab.value)}
            >
              {tab.label}
            </Button>
          );
        })}
      </div>

      <div
        ref={chatPanelRef}
        id={chatPanelId}
        role="tabpanel"
        aria-labelledby={chatTabId}
        className={cn(
          "min-h-0 min-w-0 flex-1 flex-col overflow-hidden overscroll-contain",
          view === "chat" ? "flex" : "hidden",
          "md:contents"
        )}
      >
        {chat}
      </div>

      <div
        ref={previewPanelRef}
        id={previewPanelId}
        role="tabpanel"
        aria-labelledby={previewTabId}
        className={cn(
          "min-h-0 min-w-0 flex-1 flex-col overflow-hidden overscroll-contain",
          view === "preview" ? "flex" : "hidden",
          "md:contents"
        )}
      >
        {preview}
      </div>
    </div>
  );
}
