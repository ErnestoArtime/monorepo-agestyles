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
  try {
    const parsed: unknown = JSON.parse((await AsyncStorage.getItem(keyOf(owner))) ?? "[]");
    return Array.isArray(parsed)
      ? [...new Set(parsed.filter((id): id is string => typeof id === "string"))]
      : [];
  } catch {
    return [];
  }
}

/** The favourites of an account that has been deleted. */
export const forgetFavorites = (owner: string) => AsyncStorage.removeItem(keyOf(owner));

interface FavoritesContextValue {
  favoriteIds: string[];
  isFavorite: (productId: string) => boolean;
  toggleFavorite: (productId: string) => Promise<void>;
  ready: boolean;
  /** Whose favourites are shown; null, the ones of a phone without a session (AG-203). */
  setOwner: (customerId: string | null) => void;
}

const FavoritesContext = createContext<FavoritesContextValue | undefined>(undefined);

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const favoriteIdsRef = useRef<string[]>([]);
  const [ready, setReady] = useState(false);

  const owner = useRef<string | null>(null);
  const show = useCallback((ids: string[]) => {
    favoriteIdsRef.current = ids;
    setFavoriteIds(ids);
  }, []);

  useEffect(() => {
    void (async () => {
      owner.current = await AsyncStorage.getItem(OWNER_KEY).catch(() => null);
      show(await read(owner.current));
      setReady(true);
    })();
  }, [show]);

  const setOwner = useCallback(
    (next: string | null) => {
      if (owner.current === next) return;
      owner.current = next;
      void (async () => {
        // What was marked before signing in belongs to who signs in, and leaves nothing behind.
        const [own, guest] = await Promise.all([read(next), next ? read(null) : []]);
        if (owner.current !== next) return;
        const ids = [...new Set([...own, ...guest])];
        show(ids);
        if (next) {
          await AsyncStorage.setItem(OWNER_KEY, next);
          await AsyncStorage.setItem(keyOf(next), JSON.stringify(ids));
          await AsyncStorage.removeItem(keyOf(null));
        } else await AsyncStorage.removeItem(OWNER_KEY);
      })().catch(() => undefined);
    },
    [show],
  );

  const favorites = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const isFavorite = useCallback((productId: string) => favorites.has(productId), [favorites]);

  const toggleFavorite = useCallback(
    async (productId: string) => {
      const current = favoriteIdsRef.current;
      const next = current.includes(productId)
        ? current.filter((id) => id !== productId)
        : [...current, productId];
      favoriteIdsRef.current = next;
      setFavoriteIds(next);
      try {
        await AsyncStorage.setItem(keyOf(owner.current), JSON.stringify(next));
        toast.show(current.includes(productId) ? "Quitado de favoritos" : "Añadido a favoritos");
      } catch (error) {
        toast.show("No se pudo guardar el cambio en favoritos", "error");
        if (favoriteIdsRef.current === next) {
          favoriteIdsRef.current = current;
          setFavoriteIds(current);
        }
        throw error;
      }
    },
    [toast],
  );

  const value = useMemo<FavoritesContextValue>(
    () => ({ favoriteIds, isFavorite, toggleFavorite, ready, setOwner }),
    [favoriteIds, isFavorite, toggleFavorite, ready, setOwner],
  );
  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export function useFavorites() {
  const context = useContext(FavoritesContext);
  if (!context) throw new Error("useFavorites debe usarse dentro de FavoritesProvider");
  return context;
}
