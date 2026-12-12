// Configures the shared buyer experience (client, mount path) before any screen renders.
import "../lib/sdk";

// Shared with the buyer mode of Negocio (AG-31): the screen lives in @agestyles/buyer-experience.
import { UpdateNotice } from "@agestyles/app-updates";
import BuyerLayout from "@agestyles/buyer-experience/routes/_layout";
import { useFontScaleReload } from "../lib/use-font-scale-reload";

import * as SecureStore from "expo-secure-store";
import { configurePushStorage } from "@agestyles/features-notifications";

configurePushStorage(SecureStore);

export default function RootLayout() {
  useFontScaleReload();
  return (
    <>
      <BuyerLayout />
      <UpdateNotice app="buyer" />
    </>
  );
}
