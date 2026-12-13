import { BottomTabBarButtonProps } from "@react-navigation/bottom-tabs";
import { PlatformPressable } from "@react-navigation/elements";
import * as Haptics from "expo-haptics";

import { View } from "react-native";
import { Colors } from "../constants/theme";
import { useColorScheme } from "../hooks/use-color-scheme";

export function HapticTab(props: BottomTabBarButtonProps) {
  const colors = Colors[useColorScheme() ?? "light"];
  return (
    <PlatformPressable
      {...props}
      pressColor="transparent"
      pressOpacity={0.65}
      onPressIn={(ev) => {
        if (process.env.EXPO_OS === "ios") {
          // Add a soft haptic feedback when pressing down on the tabs.
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
        props.onPressIn?.(ev);
      }}
    >
      {props["aria-selected"] && (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            alignSelf: "center",
            top: -6,
            width: 28,
            height: 3,
            borderRadius: 2,
            backgroundColor: colors.tint,
          }}
        />
      )}
      {props.children}
    </PlatformPressable>
  );
}
