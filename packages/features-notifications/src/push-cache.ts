type SecureStorage = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
};

let storage: SecureStorage | undefined;
export function configurePushStorage(store: SecureStorage) {
  storage = store;
}

// A token belongs to this installation, not an account. Always register with
// the authenticated API again. Never cache the activation result.
export async function resolveExpoToken(
  projectId: string,
  nativeToken: string,
  request: () => Promise<string>,
) {
  const key = "agestyles.push.android." + projectId;
  try {
    const raw = await storage?.getItemAsync(key);
    if (raw) {
      const record = JSON.parse(raw);
      const age = Date.now() - record.at;
      if (
        record.nativeToken === nativeToken &&
        typeof record.token === "string" &&
        record.token &&
        age >= 0 &&
        age < 7 * 86400000
      )
        return record.token as string;
    }
  } catch {
    // A missing or unreadable cache must not prevent registration.
  }
  const token = await request();
  await storage
    ?.setItemAsync(key, JSON.stringify({ nativeToken, token, at: Date.now() }))
    .catch(() => undefined);
  return token;
}
