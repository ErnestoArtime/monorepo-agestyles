import { buildSocialPost } from "@agestyles/domain/product-copy";
import { Icon } from "@agestyles/icons";
import { useState } from "react";
import { Platform, Pressable, Share, Text } from "react-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import type { OfferPrice } from "../lib/offer-skus";
import { AnnounceText } from "./announce-text";

const CATALOG = "https://catalogo.eav-labs.com";

/**
 * «Compartir en redes» (AG-127): a ready text for WhatsApp, Facebook or Instagram with the
 * name, description, characteristics, price and the public link of a published product.
 * On phones it opens the share sheet; on the web it copies the text.
 */
export function ProductShare({
  product,
  price,
  onNotice,
}: {
  product: { id: string; title: string; description?: string | null; handle?: string | null };
  price?: OfferPrice | null;
  onNotice: (message: string) => void;
}) {
  const { request, seller } = useBusiness();
  const theme = useBusinessTheme();
  const [busy, setBusy] = useState(false);
  if (!product.handle) return null;

  async function share() {
    setBusy(true);
    try {
      // Characteristics are optional: the post works without them.
      const specs = await request<{ specifications?: Record<string, string> }>(
        `/vendor/agestyles/products/${product.id}/specifications`,
      ).catch(() => null);
      const text = buildSocialPost({
        title: product.title,
        description: product.description,
        specifications: specs?.specifications,
        price,
        store: seller?.name,
        link: `${CATALOG}/productos/${encodeURIComponent(product.handle ?? "")}`,
      });
      if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        onNotice("Texto copiado. Pégalo en WhatsApp, Facebook o Instagram.");
      } else {
        await Share.share({ message: text });
      }
    } catch {
      onNotice("No se pudo preparar el texto para compartir.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Pressable
        onPress={() => void share()}
        disabled={busy}
        accessibilityRole="button"
        accessibilityState={{ disabled: busy, busy }}
        style={{
          minHeight: 44,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          opacity: busy ? 0.5 : 1,
        }}
      >
        <Icon name="send" size={18} color={theme.action} />
        <Text style={{ color: theme.action, fontSize: 14, fontWeight: "600" }}>
          {Platform.OS === "web" ? "Copiar texto para redes" : "Compartir en redes"}
        </Text>
      </Pressable>
      <AnnounceText productIds={[product.id]} />
    </>
  );
}
