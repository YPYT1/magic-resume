import { createFileRoute } from "@tanstack/react-router";
import AssistantPage from "@/app/app/dashboard/assistant/page";

export const Route = createFileRoute("/app/dashboard/assistant")({
  component: AssistantPage,
});
