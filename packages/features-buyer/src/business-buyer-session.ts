export const BUSINESS_BUYER_SESSION_PREFIX = "agestyles.business.buyer.actor.";

export interface BuyerSessionStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface BuyerActorClient {
  auth: {
    login(
      actor: "customer",
      provider: "emailpass",
      credentials: { email: string; password: string },
    ): Promise<unknown>;
    logout(): Promise<unknown>;
  };
  store: { customer: { retrieve(): Promise<{ customer: { id: string; email: string } }> } };
}

export interface BusinessActorClient {
  auth: {
    login(
      actor: "member",
      provider: "emailpass",
      credentials: { email: string; password: string },
    ): Promise<unknown>;
  };
}

/** Signs in the business (member) actor; throws when the credentials do not open a team. */
export async function loginBusinessActor(
  email: string,
  password: string,
  businessSdk: BusinessActorClient,
): Promise<void> {
  const businessToken = await businessSdk.auth.login("member", "emailpass", { email, password });
  if (typeof businessToken !== "string") {
    throw new Error("El acceso de negocio requiere un paso adicional que aún no está disponible.");
  }
}

/**
 * Pairs the buyer actor (the shared Tienda inside Negocio) with the same credentials. Never
 * throws: a member who has no customer account yet keeps a usable business session.
 */
export async function pairBuyerActor(
  email: string,
  password: string,
  buyerSdk: BuyerActorClient,
): Promise<boolean> {
  // Remove a previous customer's token before pairing this business identity with a buyer actor.
  await buyerSdk.auth.logout().catch(() => undefined);
  try {
    const buyerToken = await buyerSdk.auth.login("customer", "emailpass", { email, password });
    if (typeof buyerToken !== "string") return false;
    await buyerSdk.store.customer.retrieve();
    return true;
  } catch {
    return false;
  }
}

/** Authenticate both supported actors from one credential entry without sharing token storage. */
export async function loginBusinessAndBuyerActors(
  email: string,
  password: string,
  businessSdk: BusinessActorClient,
  buyerSdk: BuyerActorClient,
): Promise<{ businessAuthenticated: true; buyerAuthenticated: boolean }> {
  await loginBusinessActor(email, password, businessSdk);
  const buyerAuthenticated = await pairBuyerActor(email, password, buyerSdk);
  return { businessAuthenticated: true, buyerAuthenticated };
}

export function createBuyerActorStorage(storage: BuyerSessionStorage) {
  return {
    getItem: (key: string) => storage.getItem(`${BUSINESS_BUYER_SESSION_PREFIX}${key}`),
    setItem: (key: string, value: string) =>
      storage.setItem(`${BUSINESS_BUYER_SESSION_PREFIX}${key}`, value),
    removeItem: (key: string) => storage.removeItem(`${BUSINESS_BUYER_SESSION_PREFIX}${key}`),
  };
}

/** Customer actor actions bound to its independent token storage. */
export function createBusinessBuyerSession(sdk: BuyerActorClient) {
  return {
    async login(email: string, password: string) {
      const result = await sdk.auth.login("customer", "emailpass", { email, password });
      if (typeof result !== "string")
        throw new Error("El acceso requiere un paso adicional que aún no está disponible.");
      return sdk.store.customer.retrieve();
    },
    async getCustomer() {
      try {
        return (await sdk.store.customer.retrieve()).customer;
      } catch {
        return null;
      }
    },
    logout: () => sdk.auth.logout(),
  };
}

/** Apply local signed-out state only after the customer actor logout succeeds. */
export async function logoutBusinessBuyerActor(
  session: { logout(): Promise<unknown> },
  onLoggedOut: () => void,
) {
  await session.logout();
  onLoggedOut();
}
