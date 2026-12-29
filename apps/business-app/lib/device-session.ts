export type Actor = "member" | "user";
export type Grant = { device: string; proof: string };
export type LoginMode = "once" | "remember" | "biometric";
type Renew = (grant: Grant) => Promise<{ token: string; proof: string } | null>;

/** A single renewal per actor even when several screens request data at startup. */
export function deviceSession(renew: Renew, saveProof: (proof: string | null) => Promise<void>) {
  let token: string | null = null;
  let grant: Grant | null = null;
  let refreshAt = 0;
  let version = 0;
  let pending: Promise<string | null> | undefined;
  function attach(next: Grant | null, access: string | null) {
    version++;
    grant = next;
    pending = undefined;
    token = access;
    refreshAt = Date.now() + 20 * 3600_000;
  }
  async function getItem() {
    if (!grant || (token && Date.now() < refreshAt)) return token;
    if (pending) return pending;
    const generation = version;
    const current = grant;
    pending = renew(current)
      .then(async (result) => {
        if (generation !== version) return null;
        if (!result) {
          attach(null, null);
          await saveProof(null);
          return null;
        }
        await saveProof(result.proof);
        if (generation !== version) return null;
        attach({ ...current, proof: result.proof }, result.token);
        return token;
      })
      .finally(() => {
        if (generation === version) pending = undefined;
      });
    return pending;
  }
  return {
    attach,
    getItem,
    grant: () => grant,
    /** Whether this part of the app is signed in, without renewing anything. */
    open: () => Boolean(token || grant),
    setItem: async (_key: string, value: string) => attach(null, value),
    removeItem: async () => {
      attach(null, null);
      await saveProof(null);
    },
  };
}
