import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  fixedCupFor,
  getCurrencyRates,
  priceLines,
  type CurrencyRates,
  type DisplayCurrency,
} from "@agestyles/api-client/currency-rates";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { sdk } from "../config";

/**
 * Two currencies on screen (AG-78). The buyer picks USD or CUP once (kept on the device); the
 * rates come from one public call. A store with its own rate uses it; the rest use the platform's.
 * One tiny shared store keeps every price in step without a provider.
 */
const KEY = "agestyles.display-currency";
const FRESH_MS = 5 * 60_000;
type State = { display: DisplayCurrency; rates: CurrencyRates | null };
let state: State = { display: "usd", rates: null };
const listeners = new Set<() => void>();
let started = false;

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((fn) => fn());
}

function start() {
  if (started) return;
  started = true;
  AsyncStorage.getItem(KEY)
    .then((saved) => {
      if (saved === "usd" || saved === "cup") set({ display: saved });
    })
    .catch(() => undefined);
  void refreshRates();
  // The rate changes during the day and phones keep the app open for days: the price in CUP has to
  // be the one charged (AG-203).
  setInterval(() => void refreshRates(), FRESH_MS);
  AppState.addEventListener("change", (state) => {
    if (state === "active") void refreshRates();
  });
}

let askedAt = 0;
async function refreshRates() {
  if (Date.now() - askedAt < FRESH_MS - 1000) return;
  askedAt = Date.now();
  const rates = await getCurrencyRates(sdk.client);
  // Without an answer the last rates stay, and the next occasion asks again.
  if (rates) set({ rates });
  else askedAt = 0;
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export type Currency = {
  display: DisplayCurrency;
  setDisplay: (next: DisplayCurrency) => void;
  /** Whether CUP can be shown at all (there is a platform rate). */
  available: boolean;
  rates: CurrencyRates | null;
  /** The rate to use for a store (its own, or the platform's). */
  rateFor: (sellerId?: string | null) => { rate: number; rounding: number } | null;
  /** Two lines for a USD amount, or null. Amounts in other currencies are left to the caller. */
  lines: (
    usd: number | null | undefined,
    sellerId?: string | null,
    offerId?: string | null,
    /** The amount is a sale or quantity price (AG-225), not the offer's normal one. */
    reduced?: boolean,
  ) => { primary: string; secondary: string | null; appliedRate: number | null } | null;
};

export function useCurrency(): Currency {
  useEffect(start, []);
  const snapshot = useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
  const setDisplay = useCallback((next: DisplayCurrency) => {
    set({ display: next });
    AsyncStorage.setItem(KEY, next).catch(() => undefined);
  }, []);
  const { rates, display } = snapshot;
  const rateFor = useCallback<Currency["rateFor"]>(
    (sellerId) => {
      if (!rates?.platform) return null;
      const own = sellerId ? rates.stores[sellerId] : undefined;
      return own
        ? { rate: own.rate, rounding: own.rounding }
        : { rate: rates.platform.rate, rounding: 1 };
    },
    [rates],
  );
  const lines = useCallback<Currency["lines"]>(
    (usd, sellerId, offerId, reduced = false) => {
      const found = rateFor(sellerId);
      const fixed = fixedCupFor(
        offerId ? rates?.offer_prices?.[offerId] : undefined,
        usd ?? 0,
        found?.rate,
        found?.rounding ?? 1,
        reduced,
      );
      const result = priceLines(usd, display, found?.rate, found?.rounding ?? 1, fixed);
      return result && { ...result, appliedRate: fixed ? null : (found?.rate ?? null) };
    },
    [rateFor, rates, display],
  );
  return { display, setDisplay, available: Boolean(rates?.platform), rates, rateFor, lines };
}
