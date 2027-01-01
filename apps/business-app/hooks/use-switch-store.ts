import type { StoreAccess } from "@agestyles/api-client/plans";
import { useToast } from "@agestyles/ui-native";
import { usePathname, useRouter, type Href } from "expo-router";
import { useBusiness, type Seller } from "../context/business-context";
import { useSalesQueue } from "../context/sales-queue";
import { storeSections } from "../lib/sections";
import { isTab, sameSection, sectionOf } from "../lib/store-switch";
import { useLeavePage } from "./use-leave-guard";

/**
 * Opens another store on the section that was on screen, or on its «Resumen» when that section does
 * not exist there for this person (AG-304). The page is closed before the change and opened again
 * after it, so nothing of one store is left to be saved in the other.
 */
export function useSwitchStore() {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const mayLeave = useLeavePage();
  const { member, selectSeller, requestFor } = useBusiness();
  const { confirmLeaving } = useSalesQueue();
  const home = "/(tabs)" as Href;

  return async (store: Seller) => {
    if (!(await mayLeave()) || !(await confirmLeaving("store"))) return;
    const section = sectionOf(pathname, storeSections(member, true));
    const tab = isTab(pathname);
    if (!tab) router.dismissTo(home);
    try {
      const opened = await selectSeller(store);
      if (!opened || !section) return;
      const there = sameSection(section, storeSections(opened, true));
      if (there?.module) {
        const { module } = there;
        // Each store has its own plan. Without an answer the page itself says what it finds.
        const included = await requestFor<{ access: StoreAccess }>(
          store.id,
          "/vendor/agestyles/plan",
        ).then(
          ({ access }) => access.modules.includes(module),
          () => true,
        );
        if (!included) return;
      }
      if (!there) router.navigate(home);
      else if (!tab) router.push(there.href as Href);
    } catch {
      toast.show("No se pudo cambiar de tienda. Vuelve a intentarlo.", "error");
    }
  };
}
