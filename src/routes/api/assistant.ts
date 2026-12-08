import { createFileRoute } from "@tanstack/react-router";
import { handleAssistantRequest } from "@/lib/server/assistant";

export const Route = createFileRoute("/api/assistant")({
  server: {
    handlers: {
      POST: ({ request }) => handleAssistantRequest(request),
    },
  },
});
