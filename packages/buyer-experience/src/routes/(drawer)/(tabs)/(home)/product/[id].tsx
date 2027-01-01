import { ProductDetail } from "../../../../../components/product-detail";
import { useLocalSearchParams, useNavigation } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { Platform } from "react-native";
import { usePageTitle } from "../../../../../lib/page-title";

/** Product page for shared links; the catalog opens the same detail in a bottom sheet. */
export default function ProductDetailsScreen() {
  const { id, title, variant } = useLocalSearchParams<{
    id: string;
    title?: string;
    variant?: string;
  }>();
  const navigation = useNavigation();

  useEffect(() => {
    if (Platform.OS !== "android" && title) navigation.setOptions({ title });
  }, [navigation, title]);

  const [name, setName] = useState(title);
  const onTitle = useCallback(
    (productTitle: string) => {
      setName(productTitle);
      navigation.setOptions({ title: productTitle });
    },
    [navigation],
  );
  usePageTitle(name ?? null);

  return (
    <ProductDetail
      productId={id}
      layout="screen"
      initialVariantId={variant}
      onTitle={Platform.OS === "android" ? undefined : onTitle}
    />
  );
}
