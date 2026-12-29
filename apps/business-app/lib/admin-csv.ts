import { deliverCsv } from "./inventory-movements";

/** Downloads a CSV of the administration; the server says in Spanish why it could not. */
export async function downloadAdminCsv(
  file: { url: string; headers: Record<string, string> },
  name: string,
) {
  const response = await fetch(file.url, { headers: file.headers });
  const text = await response.text();
  if (!response.ok) {
    let message = "";
    try {
      message = (JSON.parse(text) as { message?: string }).message ?? "";
    } catch {
      // Not from our API: the caller's own words.
    }
    throw Object.assign(new Error(message), { status: response.status });
  }
  await deliverCsv(text, name);
}
