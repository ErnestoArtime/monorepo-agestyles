import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { deviceSession, type Actor, type Grant, type LoginMode } from "../lib/device-session";
export type { LoginMode };

export const native = Platform.OS === "android" || Platform.OS === "ios";
const prefix = "agestyles.business.access.";
const actors = ["member", "user"] as const;
const legacy = { member: "agestyles.business.actor.", user: "agestyles.business.admin.actor." };
const memberUrl = process.env.EXPO_PUBLIC_MEDUSA_URL || "http://127.0.0.1:19081";
export function adminBaseUrl() {
  if (process.env.EXPO_PUBLIC_ADMIN_MEDUSA_URL) return process.env.EXPO_PUBLIC_ADMIN_MEDUSA_URL;
  try {
    return new URL(memberUrl).origin + "/admin-app";
  } catch {
    return memberUrl;
  }
}
async function exchange(
  actor: Actor,
  action: "start" | "renew" | "end",
  grant?: Grant,
  token?: string,
) {
  const url = (actor === "user" ? adminBaseUrl() : memberUrl).replace(/\/+$/, "");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), action === "end" ? 3500 : 20000);
  try {
    const response = await fetch(url + "/business-session/" + actor + "/" + action, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(grant ?? {}),
      signal: controller.signal,
      credentials: "omit",
      redirect: "error",
    });
    if (response.status === 401) return null;
    if (!response.ok) throw Error("No se pudo contactar con el servicio de acceso.");
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}
function proofKey(actor: Actor) {
  return prefix + "proof." + actor;
}
function session(actor: Actor) {
  return deviceSession(
    async (grant) => {
      const result = await exchange(actor, "renew", grant);
      if (result !== null && (!result?.token || !result?.proof))
        throw Error("Respuesta de acceso incompleta");
      return result;
    },
    (proof) =>
      proof
        ? SecureStore.setItemAsync(proofKey(actor), proof)
        : SecureStore.deleteItemAsync(proofKey(actor)),
  );
}
const sessions = { member: session("member"), user: session("user") };
export function actorStorage(actor: Actor) {
  if (native) return sessions[actor];
  return {
    getItem: (key: string) => AsyncStorage.getItem(legacy[actor] + key),
    setItem: (key: string, value: string) => AsyncStorage.setItem(legacy[actor] + key, value),
    removeItem: (key: string) => AsyncStorage.removeItem(legacy[actor] + key),
  };
}
export function biometricAvailable() {
  try {
    return native && SecureStore.canUseBiometricAuthentication();
  } catch {
    return false;
  }
}
const protectedOptions = {
  requireAuthentication: true,
  keychainService: "agestyles.business.biometric",
  authenticationPrompt: "Desbloquea AgeStyles Negocio",
};
let biometric = false;
export const needsUnlock = () =>
  biometric && actors.some((actor) => sessions[actor].grant() !== null);

async function readDevices(locked: boolean) {
  const value = await SecureStore.getItemAsync(
    prefix + "devices",
    locked ? protectedOptions : undefined,
  );
  if (!value) throw Error("Acceso no disponible");
  return JSON.parse(value) as Partial<Record<Actor, string>>;
}
export async function unlockAccess() {
  const devices = await readDevices(true);
  if (!actors.some((actor) => devices[actor] && devices[actor] === sessions[actor].grant()?.device))
    throw Error("Acceso no disponible");
}
export async function restoreAccess() {
  if (!native) return;
  const mode = await SecureStore.getItemAsync(prefix + "mode");
  biometric = mode === "biometric";
  if (!mode) {
    // Retain already-issued sessions from older versions until normal expiry.
    for (const actor of actors) {
      const key = legacy[actor] + "medusa_auth_token";
      const old = await SecureStore.getItemAsync(key);
      if (old) sessions[actor].attach(null, old);
    }
    return;
  }
  const proofs = await Promise.all(
    actors.map((actor) => SecureStore.getItemAsync(proofKey(actor))),
  );
  if (!proofs.some(Boolean)) {
    await forgetAccess();
    return;
  }
  const devices = await readDevices(biometric);
  for (const actor of actors) {
    const device = devices[actor];
    const proof = proofs[actors.indexOf(actor)];
    sessions[actor].attach(device && proof ? { device, proof } : null, null);
  }
}

export async function forgetAccess() {
  if (!native) return;
  biometric = false;
  const revoke = actors.map((actor) => {
    const grant = sessions[actor].grant();
    sessions[actor].attach(null, null);
    return grant ? exchange(actor, "end", grant).catch(() => null) : null;
  });
  await Promise.all([
    SecureStore.deleteItemAsync(prefix + "mode"),
    SecureStore.deleteItemAsync(prefix + "devices"),
    SecureStore.deleteItemAsync(prefix + "devices", protectedOptions),
    ...actors.flatMap((actor) => [
      SecureStore.deleteItemAsync(proofKey(actor)),
      SecureStore.deleteItemAsync(legacy[actor] + "medusa_auth_token"),
    ]),
    ...revoke,
  ]);
}

/**
 * New tokens for this device after closing the others (AG-257): what it remembered was closed too,
 * so it is remembered again as it was. False when that failed: the session goes on until the app
 * is closed.
 */
export async function renewAccess(tokens: Partial<Record<Actor, string>>): Promise<boolean> {
  for (const actor of actors) {
    const token = tokens[actor];
    const storage = actorStorage(actor);
    const key = "medusa_auth_token";
    // Only the parts already open here: the rest stays as closed as it was.
    if (token && (native ? sessions[actor].open() : await storage.getItem(key)))
      await storage.setItem(key, token);
  }
  const mode = native ? await SecureStore.getItemAsync(prefix + "mode").catch(() => null) : null;
  if (mode !== "remember" && mode !== "biometric") return true;
  try {
    await rememberAccess(mode);
    return true;
  } catch {
    return false;
  }
}

/**
 * An administrator who starts to manage a store gets its team session without signing in again
 * (AG-253). On a phone that remembers the access, this one is remembered too; if that fails it
 * lasts until the app is closed.
 */
export async function openStoreAccess(token: string) {
  const storage = actorStorage("member");
  if (!native) return storage.setItem("medusa_auth_token", token);
  // A remembered session renews itself.
  if (sessions.member.grant()) return;
  await sessions.member.setItem("medusa_auth_token", token);
  try {
    const mode = await SecureStore.getItemAsync(prefix + "mode");
    if (mode !== "remember" && mode !== "biometric") return;
    const devices = await readDevices(biometric);
    const grant: Grant | null = await exchange("member", "start", undefined, token);
    if (!grant?.device || !grant.proof) return;
    await SecureStore.setItemAsync(
      prefix + "devices",
      JSON.stringify({ ...devices, member: grant.device }),
      biometric ? protectedOptions : undefined,
    );
    await SecureStore.setItemAsync(proofKey("member"), grant.proof);
    sessions.member.attach(grant, token);
  } catch {
    // Still signed in for now.
  }
}

export async function rememberAccess(mode: LoginMode) {
  if (!native || mode === "once") return;
  const devices: Partial<Record<Actor, string>> = {};
  const entries = await Promise.all(
    actors.map(async (actor) => {
      const access = await sessions[actor].getItem();
      if (!access) return;
      const grant: Grant | null = await exchange(actor, "start", undefined, access);
      if (!grant?.device || !grant.proof) throw Error("Acceso no disponible");
      return { actor, grant, access };
    }),
  );
  for (const entry of entries) {
    if (!entry) continue;
    const { actor, grant, access } = entry;
    devices[actor] = grant.device;
    await SecureStore.setItemAsync(proofKey(actor), grant.proof);
    sessions[actor].attach(grant, access);
  }
  if (!Object.keys(devices).length) throw Error("Sin acceso");
  // Only the stable part needs the biometric prompt. The rotating proof alone is unusable.
  await SecureStore.setItemAsync(
    prefix + "devices",
    JSON.stringify(devices),
    mode === "biometric" ? protectedOptions : undefined,
  );
  await SecureStore.setItemAsync(prefix + "mode", mode);
  biometric = mode === "biometric";
}
