import { sdk } from "../config";
import type { HttpTypes } from "@medusajs/types";
import AsyncStorage from "@react-native-async-storage/async-storage";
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
import { useKeepTrying } from "../hooks/use-keep-trying";
import { chooseRegion, parseSavedRegions } from "../lib/region-choice";

interface RegionContextType {
  regions: HttpTypes.StoreRegion[];
  selectedRegion: HttpTypes.StoreRegion | null;
  selectedCountryCode: string | null;
  setSelectedRegion: (region: HttpTypes.StoreRegion, countryCode: string) => void;
  reloadRegions: () => Promise<void>;
  loading: boolean;
  error: string | null;
}

const RegionContext = createContext<RegionContextType | undefined>(undefined);

const REGION_STORAGE_KEY = "selected_region_id";
const COUNTRY_STORAGE_KEY = "selected_country_code";
/** The last list of regions, so the shop also opens without connection (AG-255). */
const REGIONS_STORAGE_KEY = "agestyles:regions";

export function RegionProvider({ children }: { children: ReactNode }) {
  const [regions, setRegions] = useState<HttpTypes.StoreRegion[]>([]);
  const [selectedRegion, setSelectedRegionState] = useState<HttpTypes.StoreRegion | null>(null);
  const [selectedCountryCode, setSelectedCountryCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [failed, setFailed] = useState(false);
  const usable = useRef(false);
  const shown = useRef("");

  const show = useCallback(async (list: HttpTypes.StoreRegion[]) => {
    // The same regions again: whoever depends on them must not load everything twice.
    const raw = JSON.stringify(list);
    if (raw === shown.current) return raw;
    const chosen = chooseRegion(
      list,
      await AsyncStorage.getItem(REGION_STORAGE_KEY).catch(() => null),
      await AsyncStorage.getItem(COUNTRY_STORAGE_KEY).catch(() => null),
    );
    shown.current = raw;
    setRegions(list);
    if (chosen) {
      usable.current = true;
      setSelectedRegionState(chosen.region);
      setSelectedCountryCode(chosen.countryCode);
    }
    return raw;
  }, []);

  /** True when the server answered. A failure only matters when there is no region to go on with. */
  const loadRegions = useCallback(async () => {
    try {
      if (!usable.current) setLoading(true);
      setError(null);
      const { regions: list } = await sdk.store.region.list();
      const raw = await show(list);
      setFailed(false);
      await AsyncStorage.setItem(REGIONS_STORAGE_KEY, raw).catch(() => undefined);
      return true;
    } catch (err) {
      console.error("No se pudieron cargar las regiones:", err);
      setFailed(true);
      if (!usable.current) setError("No se pudieron cargar las regiones. Inténtalo de nuevo.");
      return false;
    } finally {
      setLoading(false);
    }
  }, [show]);

  // Load regions on mount: first those of the last visit, then today's.
  useEffect(() => {
    void AsyncStorage.getItem(REGIONS_STORAGE_KEY)
      .catch(() => null)
      .then(async (raw) => {
        const saved = parseSavedRegions<HttpTypes.StoreRegion>(raw);
        if (saved.length) {
          await show(saved);
          setLoading(false);
        }
        await loadRegions();
      });
  }, [loadRegions, show]);
  useKeepTrying(failed, loadRegions);

  const setSelectedRegion = useCallback(
    async (region: HttpTypes.StoreRegion, countryCode: string) => {
      setSelectedRegionState(region);
      setSelectedCountryCode(countryCode);
      await AsyncStorage.setItem(REGION_STORAGE_KEY, region.id);
      await AsyncStorage.setItem(COUNTRY_STORAGE_KEY, countryCode);
    },
    [],
  );
  const reloadRegions = useCallback(async () => void (await loadRegions()), [loadRegions]);
  // Navigation and unrelated parent state must not invalidate every region consumer.
  const value = useMemo<RegionContextType>(
    () => ({
      regions,
      selectedRegion,
      selectedCountryCode,
      setSelectedRegion,
      reloadRegions,
      loading,
      error,
    }),
    [
      regions,
      selectedRegion,
      selectedCountryCode,
      setSelectedRegion,
      reloadRegions,
      loading,
      error,
    ],
  );

  return <RegionContext.Provider value={value}>{children}</RegionContext.Provider>;
}

export function useRegion() {
  const context = useContext(RegionContext);
  if (!context) {
    throw new Error("useRegion must be used within a RegionProvider");
  }
  return context;
}

/** True when buyers can choose between more than one country; hides the selector otherwise. */
export function useHasCountryChoice() {
  const { regions } = useRegion();
  return regions.reduce((count, region) => count + (region.countries?.length ?? 0), 0) > 1;
}
