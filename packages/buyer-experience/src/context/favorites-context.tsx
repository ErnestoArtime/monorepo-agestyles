import AsyncStorage from "@react-native-async-storage/async-storage";
import { useToast } from "@agestyles/ui-native";
import React, {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const FAVORITES_STORAGE_KEY = "agestyles_favorite_product_ids";
/** Last person signed in, so their favourites are there from the start and without connection. */
const OWNER_KEY = "agestyles_favorites_owner";
const keyOf = (owner: string | null) =>
  owner ? `${FAVORITES_STORAGE_KEY}:${owner}` : FAVORITES_STORAGE_KEY;

async function read(owner: string | null): Promise<string[]> {
  const parsed: unknown = JSON.parse((await AsyncStorage.getItem(keyOf(owner))) ?? "[]");
  if (!Array.isArray(parsed)) throw new Error("Lista de favoritos no válida");
  return [...new Set(parsed.filter((id): id is string => typeof id === "string"))];
}

// The same storage namespace is used by the standalone buyer and by Tienda inside Negocio.
// Finish earlier writes before reading/transferring another owner's list.
let storageTail = Promise.resolve();
function inStorageOrder<T>(task: () => Promise<T>): Promise<T> {
  const result = storageTail.then(task);
  storageTail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

/** The favourites of an account that has been deleted. */
export const forgetFavorites = (owner: string) =>
  inStorageOrder(() => AsyncStorage.removeItem(keyOf(owner)));

interface FavoritesContextValue {
  favoriteIds: string[];
  isFavorite: (productId: string) => boolean;
  toggleFavorite: (productId: string) => Promise<void>;
  /** Visible list belongs to the requested owner and can be edited. */
  ready: boolean;
  /** Monotonic identity for the visible owner, used to scope dependent views. */
  ownerScope: number;
  /** Initial device restoration completed; the auth observer must still notify during switches. */
  restored: boolean;
  /** A failed storage read is unknown rather than an empty list. */
  error: string | null;
  retryOwner: () => void;
  /** Whose favourites are shown; null, the ones of a phone without a session (AG-203). */
  setOwner: (customerId: string | null) => void;
}

const FavoritesContext = createContext<FavoritesContextValue | undefined>(undefined);

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const favoriteIdsRef = useRef<string[]>([]);
  const [ready, setReady] = useState(false);
  const [restored, setRestored] = useState(false);
  const [ownerError, setOwnerError] = useState<string | null>(null);
  const [visibleGeneration, setVisibleGeneration] = useState(0);
  const readyRef = useRef(false);
  const generation = useRef(0);
  const loadingOwner = useRef(true);
  const owner = useRef<string | null>(null);
  const requestedOwnerKnown = useRef(false);
  const markReady = useCallback((next: boolean) => {
    readyRef.current = next;
    if (next) setVisibleGeneration(generation.current);
    setReady(next);
  }, []);
  const show = useCallback((ids: string[]) => {
    favoriteIdsRef.current = ids;
    setFavoriteIds(ids);
  }, []);

  const restoreDevice = useCallback(() => {
    const ticket = ++generation.current;
    loadingOwner.current = true;
    markReady(false);
    setOwnerError(null);
    void inStorageOrder(async () => {
      try {
        const saved = await AsyncStorage.getItem(OWNER_KEY);
        const ids = await read(saved);
        if (ticket !== generation.current) return;
        owner.current = saved;
        show(ids);
        markReady(true);
      } catch {
        if (ticket !== generation.current) return;
        show([]);
        setOwnerError("No se pudieron leer tus favoritos guardados.");
      } finally {
        if (ticket === generation.current) {
          loadingOwner.current = false;
          setRestored(true);
        }
      }
    });
  }, [markReady, show]);
  useEffect(() => {
    restoreDevice();
    return () => {
      ++generation.current;
      readyRef.current = false;
    };
  }, [restoreDevice]);

  const setOwner = useCallback(
    (next: string | null) => {
      const wasRequested = requestedOwnerKnown.current;
      requestedOwnerKnown.current = true;
      if (owner.current === next && (readyRef.current || (wasRequested && loadingOwner.current)))
        return;
      const ticket = ++generation.current;
      owner.current = next;
      loadingOwner.current = true;
      // Invalidate synchronously so even an old handler cannot write the previous list.
      markReady(false);
      setOwnerError(null);
      show([]);
      void inStorageOrder(async () => {
        if (ticket !== generation.current) return;
        try {
          // What was marked before signing in belongs to who signs in, and leaves nothing behind.
          // A failed read is unknown, not empty: neither write nor cleanup is safe then.
          const [own, guest] = await Promise.all([read(next), next ? read(null) : []]);
          if (ticket !== generation.current) return;
          const ids = [...new Set([...own, ...guest])];
          // Once the transfer starts, finish it within the queue. A later owner will only read
          // their own list (and any genuinely unclaimed guest list) after these writes settle.
          if (next) {
            await AsyncStorage.setItem(OWNER_KEY, next);
            await AsyncStorage.setItem(keyOf(next), JSON.stringify(ids));
            await AsyncStorage.removeItem(keyOf(null));
          } else {
            await AsyncStorage.removeItem(OWNER_KEY);
          }
          if (ticket !== generation.current) return;
          show(ids);
          markReady(true);
        } catch {
          if (ticket !== generation.current) return;
          // A failed read or persistence requires a new authoritative read before editing.
          // Do not allow a blank/partial list to overwrite the owner's saved data.
          show([]);
          setOwnerError("No se pudo recuperar la lista completa de favoritos.");
          toast.show("No se pudieron cargar tus favoritos. Reintenta en Favoritos.", "error");
        } finally {
          if (ticket === generation.current) {
            loadingOwner.current = false;
            setRestored(true);
          }
        }
      });
    },
    [markReady, show, toast],
  );

  const retryOwner = useCallback(() => {
    if (loadingOwner.current || readyRef.current) return;
    if (requestedOwnerKnown.current) setOwner(owner.current);
    else restoreDevice();
  }, [restoreDevice, setOwner]);

  const favorites = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const isFavorite = useCallback((productId: string) => favorites.has(productId), [favorites]);

  const toggleFavorite = useCallback(
    async (productId: string) => {
      if (!readyRef.current || visibleGeneration !== generation.current) return;
      const ticket = visibleGeneration;
      const target = owner.current;
      const current = favoriteIdsRef.current;
      const wasFavorite = current.includes(productId);
      const next = wasFavorite ? current.filter((id) => id !== productId) : [...current, productId];
      show(next);
      try {
        await inStorageOrder(() => AsyncStorage.setItem(keyOf(target), JSON.stringify(next)));
        if (ticket === generation.current)
          toast.show(wasFavorite ? "Quitado de favoritos" : "Añadido a favoritos");
      } catch (error) {
        if (ticket === generation.current) {
          toast.show("No se pudo guardar el cambio en favoritos", "error");
          if (favoriteIdsRef.current === next) show(current);
        }
        throw error;
      }
    },
    [show, toast, visibleGeneration],
  );

  const value = useMemo<FavoritesContextValue>(
    () => ({
      favoriteIds,
      isFavorite,
      toggleFavorite,
      ready,
      ownerScope: visibleGeneration,
      restored,
      error: ownerError,
      retryOwner,
      setOwner,
    }),
    [
      favoriteIds,
      isFavorite,
      toggleFavorite,
      ready,
      visibleGeneration,
      restored,
      ownerError,
      retryOwner,
      setOwner,
    ],
  );
  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export function useFavorites() {
  const context = useContext(FavoritesContext);
  if (!context) throw new Error("useFavorites debe usarse dentro de FavoritesProvider");
  return context;
}
