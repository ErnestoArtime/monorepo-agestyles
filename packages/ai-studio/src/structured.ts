import {
  AiStudioError,
  READS_IMAGES,
  replyText,
  requestFor,
  type FetchLike,
  type ProviderConfig,
  type ProviderName,
} from "./draft";

export type AiFile = { mimeType: string; base64: string };
export type StructuredResult<T> = { value: T; provider: ProviderName; model: string };

/** Providers able to read these files: photos only by the ones with vision, PDF only by Gemini. */
export function providersFor(providers: ProviderConfig[], files: Pick<AiFile, "mimeType">[]) {
  if (files.some((file) => file.mimeType === "application/pdf"))
    return providers.filter((provider) => provider.name === "gemini");
  return files.length ? providers.filter((provider) => READS_IMAGES[provider.name]) : providers;
}

/**
 * Asks the chain for JSON and returns the first reply that `parse` accepts. Unlike
 * `describeProduct` there is no second pass without the files: with nothing to read, any answer
 * would be made up. `totalMs` bounds the whole chain, because the gateways cut long requests.
 */
export async function completeStructured<T>(
  chain: ProviderConfig[],
  prompt: string,
  parse: (reply: Record<string, unknown>) => T | null,
  fetchImpl: FetchLike,
  options: { files?: AiFile[]; attemptMs?: number; totalMs?: number; temperature?: number } = {},
): Promise<StructuredResult<T>> {
  const { files = [], attemptMs = 12_000, totalMs = 23_000, temperature } = options;
  const providers = providersFor(chain, files);
  if (!providers.length) {
    throw new AiStudioError("No AI provider can read this.", "not_configured");
  }
  const attempts: string[] = [];
  const deadline = Date.now() + totalMs;
  for (const provider of providers) {
    const left = deadline - Date.now();
    if (left < 1_000) break;
    const request = requestFor(provider, prompt, files, temperature);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(attemptMs, left));
    const failed = (reason: string) => attempts.push(`${provider.name}:${reason}`);
    try {
      const response = await fetchImpl(request.url, {
        method: "POST",
        headers: request.headers,
        body: JSON.stringify(request.body),
        signal: controller.signal,
      });
      if (!response.ok) {
        failed(`http_${response.status}`);
        continue;
      }
      const reply = jsonObject(replyText(provider.name, await response.json()));
      const value = reply && parse(reply);
      if (value) return { value, provider: provider.name, model: provider.model };
      failed("unparsable");
    } catch (error) {
      failed((error as Error)?.name === "AbortError" ? "timeout" : "network");
    } finally {
      clearTimeout(timer);
    }
  }
  throw new AiStudioError("Every AI provider failed.", "providers_failed", attempts);
}

/** The JSON object of a reply (tolerates code fences and extra text). */
function jsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}
