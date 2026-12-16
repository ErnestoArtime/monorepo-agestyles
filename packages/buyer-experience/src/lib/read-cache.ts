import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * The last copy of what the buyer read (AG-126), so that with no signal the catalog and the store
 * directory still show something, with the date it is from. Reads only: nothing is ever sold or
 * ordered from a copy. It keeps the latest few lists, not a mirror of the catalog.
 */
const PREFIX = "agestyles:read-copy:";
const INDEX = `${PREFIX}index`;
const MAX_COPIES = 24;

export type ReadCopy<T> = { at: number; data: T };

export async function saveReadCopy<T>(key: string, data: T): Promise<void> {
  try {
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), data }));
    const raw = await AsyncStorage.getItem(INDEX);
    const known: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    const keys = [key, ...known.filter((entry) => entry !== key)];
    const dropped = keys.slice(MAX_COPIES);
    await AsyncStorage.setItem(INDEX, JSON.stringify(keys.slice(0, MAX_COPIES)));
    if (dropped.length) await AsyncStorage.multiRemove(dropped.map((entry) => PREFIX + entry));
  } catch {
    // Storage full or blocked: the app works the same, only without the copy.
  }
}

export async function loadReadCopy<T>(key: string): Promise<ReadCopy<T> | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const copy = JSON.parse(raw) as ReadCopy<T>;
    return typeof copy?.at === "number" && "data" in copy ? copy : null;
  } catch {
    return null;
  }
}
