import { mediaVariant } from "@agestyles/api-client/media";
import { useEffect, useState } from "react";
import { Image, Text, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { storeInitials } from "../lib/store-initials";

/** The store's logo, small, to tell stores apart at a glance; its initials when it has none. */
export function StoreAvatar({
  name,
  logo,
  size = 40,
}: {
  name: string;
  logo?: string | null;
  size?: number;
}) {
  const theme = useBusinessTheme();
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [logo]);
  return (
    // The name is always written next to it.
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: theme.quietSurface,
      }}
    >
      {logo && !failed ? (
        <Image
          source={{ uri: mediaVariant(logo, 400) }}
          onError={() => setFailed(true)}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          style={{ width: "100%", height: "100%" }}
        />
      ) : (
        <Text
          allowFontScaling={false}
          style={{ color: theme.action, fontSize: Math.round(size * 0.38), fontWeight: "700" }}
        >
          {storeInitials(name)}
        </Text>
      )}
    </View>
  );
}
