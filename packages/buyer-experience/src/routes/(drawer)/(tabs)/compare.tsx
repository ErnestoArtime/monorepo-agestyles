import { Redirect } from "expo-router";
import React from "react";
import { buyerHref } from "../../../config";

/** «Comparar» is withdrawn: an old link opens the catalog. */
export default function CompareProductsScreen() {
  return (
    <Redirect
      href={buyerHref({ pathname: "/(drawer)/(tabs)/(home)", params: { filtro: "todos" } })}
    />
  );
}
