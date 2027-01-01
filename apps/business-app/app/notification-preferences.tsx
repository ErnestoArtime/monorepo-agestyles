import { NotificationPreferences } from "@agestyles/features-notifications";
import { Redirect, type Href } from "expo-router";
import { ScrollView, View } from "react-native";
import { StockAlertSetting } from "../components/stock-alert-setting";
import { ScreenFrame } from "../components/screen-frame";
import { useBusiness } from "../context/business-context";
import { useResponsive } from "../hooks/use-responsive";

export default function NotificationPreferencesScreen() {
  const { seller, ready } = useBusiness();
  const { isWideWeb } = useResponsive();
  // Wait for the stored session to be read: a page reload must not bounce to the start screen.
  if (!ready) return null;
  if (!seller) return <Redirect href={"/entrada" as Href} />;
  return (
    <ScreenFrame title="Preferencias de avisos">
      <ScrollView keyboardShouldPersistTaps="handled">
        {/* Its content brings side margins that the wide page already has. */}
        <View style={isWideWeb && { maxWidth: 752, marginHorizontal: -16 }}>
          <NotificationPreferences app="business" />
          <View style={{ paddingHorizontal: 16 }}>
            <StockAlertSetting />
          </View>
        </View>
      </ScrollView>
    </ScreenFrame>
  );
}
