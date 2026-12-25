import { Icon } from "@agestyles/icons";
import { useFocusEffect, useNavigation } from "expo-router";
import { useCallback, useLayoutEffect } from "react";
import { BackHandler, Pressable } from "react-native";
import { useUiTheme } from "@agestyles/ui-native";
import { BrandLockup } from "./brand-lockup";
import { MenuButton } from "./menu-button";
import { useResponsive } from "../hooks/use-responsive";

// In-page sections use URL parameters, so the stack cannot infer a back button.
export function useSectionHeader(
  title: string | null,
  parent: "Inicio" | "Mi cuenta",
  back: () => void,
  /** What the arrow says when it does not lead to `parent`. */
  backLabel = `Volver a ${parent}`,
) {
  const navigation = useNavigation();
  const { isWideWeb } = useResponsive();
  const { color } = useUiTheme();
  useLayoutEffect(() => {
    if (isWideWeb) return;
    navigation.setOptions({
      headerTitle: title ?? (parent === "Inicio" ? () => <BrandLockup /> : parent),
      headerLeft: () =>
        title ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={backLabel}
            onPress={back}
            style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
          >
            <Icon name="arrowLeft" size={23} color={color.text} />
          </Pressable>
        ) : (
          <MenuButton />
        ),
    });
  }, [navigation, title, parent, back, backLabel, isWideWeb, color.text]);
  useFocusEffect(
    useCallback(() => {
      if (!title) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        back();
        return true;
      });
      return () => subscription.remove();
    }, [title, back]),
  );
}
