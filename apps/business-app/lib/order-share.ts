import { createOrderReceiptPdf } from "@agestyles/buyer-experience/lib/order-receipt-pdf";
import { Platform, Share } from "react-native";
import { buyerName, orderTitle, type BusinessOrder } from "./order-details";

/** Opens the phone's share sheet; on the web the text is copied. Says what happened, if anything. */
export async function shareText(text: string) {
  if (Platform.OS === "web") {
    await navigator.clipboard.writeText(text);
    return "Texto copiado. Pégalo donde quieras enviarlo.";
  }
  await Share.share({ message: text });
  return "";
}

/** The same PDF the buyer gets from Tienda, for one order of the store. */
export async function shareReceipt(order: BusinessOrder, store?: string) {
  const items = [
    ...(order.items ?? []).map((item) => ({
      id: item.id,
      title: [item.title, /^default/i.test(item.variant_title ?? "") ? "" : item.variant_title]
        .filter(Boolean)
        .join(" "),
      quantity: Number(item.quantity),
      total: Number(item.total),
    })),
    ...(Number(order.shipping_total) > 0
      ? [{ id: "shipping", title: "Envío", total: Number(order.shipping_total) }]
      : []),
  ];
  const pdf = createOrderReceiptPdf(
    {
      id: order.id,
      display_id: order.display_id,
      created_at: order.created_at,
      orders: [
        {
          id: order.id,
          display_id: order.display_id,
          status: order.status,
          currency_code: order.currency_code,
          total: Number(order.total),
          seller: { name: [store, buyerName(order)].filter(Boolean).join(" para ") },
          items,
        },
      ],
    } as never,
    order.id,
  );
  const name = `${orderTitle(order).replace(/[^\w]+/g, "-")}.pdf`;
  if (Platform.OS === "web") {
    const url = URL.createObjectURL(new Blob([pdf], { type: "application/pdf" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return "Constancia descargada.";
  }
  const [fs, sharing] = await Promise.all([
    import("expo-file-system/legacy"),
    import("expo-sharing"),
  ]);
  const path = `${fs.cacheDirectory}${Date.now()}-${name}`;
  try {
    // The PDF is written with ASCII characters only.
    await fs.writeAsStringAsync(path, pdf);
    await sharing.shareAsync(path, { mimeType: "application/pdf", UTI: "com.adobe.pdf" });
  } finally {
    await fs.deleteAsync(path, { idempotent: true }).catch(() => undefined);
  }
  return "";
}
