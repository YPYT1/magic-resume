import { combineAbortSignals } from "../abort-signal";
import {
  parseAssistantDraft,
  validateAssistantContext,
  validateAssistantTargets,
} from "../assistant/contract";
import { buildAssistantPrompt } from "../assistant/prompt";
import { ASSISTANT_LIMITS, type AssistantDraft } from "../assistant/types";
import { asRecord, fetchAI, readAIOutput, validateAIConnection } from "./ai-provider";
import { readLimitedJson } from "./ai-request";
import { ResumeImportError, parseJsonPayload } from "../resume-import-schema";
import { upstreamErrorResponse } from "./upstream-error";

const readText = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/**
 * POST /api/assistant
 *
 * Structured resume-tailoring generation. The model only proposes operations;
 * this route never writes a resume. Every operation is validated against the
 * supplied resume context and the user's edit scope before it is returned.
 */
export async function handleAssistantRequest(
  request: Request,
  fetcher: typeof fetch = fetch
) {
  try {
    const body = asRecord(
      await readLimitedJson(request, ASSISTANT_LIMITS.maxRequestBytes)
    );
    const connection = validateAIConnection(body.connection);
    const context = validateAssistantContext(body.context);
    const targets = validateAssistantTargets(body.targets, context);

    const instruction = readText(body.instruction);
    const jobDescription = readText(body.jobDescription);
    if (instruction.length > ASSISTANT_LIMITS.maxInstructionChars)
      throw new ResumeImportError("invalidRequest", 413);
    if (jobDescription.length > ASSISTANT_LIMITS.maxJobDescriptionChars)
      throw new ResumeImportError("invalidRequest", 413);
    if (!instruction && !jobDescription)
      throw new ResumeImportError("invalidRequest");

    let previousDraft: AssistantDraft | null = null;
    if (body.previousDraft !== undefined && body.previousDraft !== null) {
      try {
        previousDraft = parseAssistantDraft(body.previousDraft, context, targets);
      } catch {
        // A restored draft that no longer fits the current resume is a client
        // state problem, not a model failure.
        throw new ResumeImportError("invalidRequest");
      }
    }

    const { system, text } = buildAssistantPrompt({
      context,
      targets,
      instruction,
      jobDescription,
      previousDraft,
    });

    const abort = new AbortController();
    const signal = combineAbortSignals([
      request.signal,
      abort.signal,
      AbortSignal.timeout(120_000),
    ]);

    const response = await fetchAI(
      connection,
      { system, text, json: true, disableThinking: true },
      signal,
      fetcher
    );

    let output: string;
    try {
      output = readAIOutput(connection.protocol, await response.json());
    } catch (error) {
      if (error instanceof ResumeImportError) throw error;
      throw new ResumeImportError("invalidOutput", 502);
    }

    const draft = parseAssistantDraft(parseJsonPayload(output), context, targets);
    return Response.json({ draft });
  } catch (error) {
    if (error instanceof ResumeImportError && error.upstream)
      return upstreamErrorResponse(error);
    const known = error instanceof ResumeImportError;
    const timeout =
      error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name);
    const code = known ? error.code : timeout ? "timeout" : "networkError";
    return Response.json(
      { code, error: { code, message: `AI request failed (${code})` } },
      { status: known ? error.status : timeout ? 504 : 502 }
    );
  }
}
