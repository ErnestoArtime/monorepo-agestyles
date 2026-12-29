import { UpdatePreferences } from "@agestyles/app-updates";
import { NotificationPreferences } from "@agestyles/features-notifications";
import { Redirect, type Href } from "expo-router";
import { ScrollView, View } from "react-native";
import { StockAlertSetting } from "../components/stock-alert-setting";
import { ScreenFrame } from "../components/screen-frame";
import { useBusiness } from "../context/business-context";

export default function NotificationPreferencesScreen() {
  const { seller, ready } = useBusiness();
  // Wait for the stored session to be read: a page reload must not bounce to the start screen.
  if (!ready) return null;
  if (!seller) return <Redirect href={"/entrada" as Href} />;
  return (
    <ScreenFrame title="Preferencias de avisos">
      <ScrollView keyboardShouldPersistTaps="handled">
        <NotificationPreferences app="business" />
        <View style={{ paddingHorizontal: 16 }}>
          <StockAlertSetting />
        </View>
        <UpdatePreferences />
      </ScrollView>
    </ScreenFrame>
  );
}
