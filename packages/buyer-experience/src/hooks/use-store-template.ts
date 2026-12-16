import { getPublicStorePage } from "@agestyles/api-client/store-info";
import {
  accentPairsFor,
  DEFAULT_TEMPLATE,
  effectiveCard,
  type StoreTemplate,
} from "@agestyles/api-client/store-template";
import { useEffect, useMemo, useState } from "react";
import { sdk } from "../config";

const cache = new Map<string, StoreTemplate>();

/**
 * The look a store chose for its page (AG-80, AG-125), by seller id. Until it loads, when the
 * store chose nothing or it cannot be read, the page keeps the default look: the Tienda app's own.
 */
export function useStoreTemplate(sellerId: string | null) {
  const [template, setTemplate] = useState<StoreTemplate | null>(
    sellerId ? (cache.get(sellerId) ?? null) : null,
  );
  useEffect(() => {
    if (!sellerId) {
      setTemplate(null);
      return;
    }
    setTemplate(cache.get(sellerId) ?? null);
    let active = true;
    void getPublicStorePage(sdk.client, { sellerId }).then((page) => {
      if (!page.template) return;
      cache.set(sellerId, page.template);
      if (active) setTemplate(page.template);
    });
    return () => {
      active = false;
    };
  }, [sellerId]);

  return useMemo(() => {
    const current = template ?? DEFAULT_TEMPLATE;
    const pairs = accentPairsFor(current);
    return {
      template: current,
      header: current.header,
      horizontal: effectiveCard(current) === "horizontal",
      accent: pairs ? { light: pairs.light, dark: pairs.dark } : null,
    };
  }, [template]);
}
