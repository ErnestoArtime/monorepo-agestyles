import { buildSocialPost } from "@agestyles/domain/product-copy";
import { Button } from "@agestyles/ui-native";
import { useState } from "react";
import { Platform, Share } from "react-native";
import { useBusiness } from "../context/business-context";
import type { OfferPrice } from "../lib/offer-skus";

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
    <Button
      title={Platform.OS === "web" ? "Copiar texto para redes" : "Compartir en redes"}
      variant="secondary"
      loading={busy}
      onPress={() => void share()}
    />
  );
}
