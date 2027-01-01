import {
  activeTotal,
  orderAmounts,
  type BuyerOrderGroupDetail,
} from "@agestyles/api-client/buyer-orders";

type Row = { text: string; strong?: boolean };
const acknowledgment = "No es factura ni comprobante de pago.";

function printable(value: unknown) {
  return String(value ?? "")
    .normalize("NFC")
    .replace(/\p{Cc}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// A PDF literal containing only ASCII bytes. Escape PDF syntax and encode the Latin-1
// accented characters supported by the WinAnsi standard font on every viewer.
function literal(value: string) {
  return [...value]
    .map((character) => {
      if (character === "(" || character === ")" || character === "\\") {
        return "\\" + character;
      }
      const byte = character.codePointAt(0)!;
      if (byte < 127) return character;
      if (byte <= 255) return "\\" + byte.toString(8).padStart(3, "0");
      return "?";
    })
    .join("");
}

function wrap(value: string) {
  const lines: string[] = [];
  let line = "";
  for (const word of printable(value).split(" ")) {
    const sections = word.match(/.{1,54}/gu) ?? [];
    for (const section of sections) {
      if (line && line.length + section.length + 1 > 54) {
        lines.push(line);
        line = "";
      }
      line = line ? line + " " + section : section;
    }
  }
  if (line || !lines.length) lines.push(line);
  return lines;
}

function amount(value: unknown, currency: unknown) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    typeof currency !== "string" ||
    !/^[a-z]{3}$/i.test(currency)
  ) {
    return "importe no disponible";
  }
  return (
    new Intl.NumberFormat("es-ES", {
      maximumFractionDigits: 2,
      minimumFractionDigits: 2,
    }).format(value) +
    " " +
    currency.toUpperCase()
  );
}

/** Accept only the fresh owned group returned by the existing authenticated API. */
export function createOrderReceiptPdf(group: BuyerOrderGroupDetail, expectedId: string) {
  if (!group || group.id !== expectedId || !group.orders?.length) {
    throw new Error("Compra no disponible.");
  }
  const rows: Row[] = [];
  function add(text: string, strong = false) {
    rows.push(...wrap(text).map((line) => ({ text: line, strong })));
  }
  const date = new Date(group.created_at);
  if (Number.isFinite(date.getTime())) {
    add(
      "Fecha: " +
        new Intl.DateTimeFormat("es-CU", {
          dateStyle: "long",
          timeZone: "America/Havana",
        }).format(date),
    );
  }
  add("");
  for (const order of group.orders) {
    add(printable(order.seller?.name) || "Tienda no disponible", true);
    add("Pedido #" + order.display_id);
    const { lines, shipping, discount, adjustment } = orderAmounts(order);
    for (const { item, amount: cost } of lines) {
      const quantity =
        typeof item.quantity === "number" && Number.isFinite(item.quantity)
          ? item.quantity + " x "
          : "";
      add(
        quantity +
          (printable(item.title) || "Producto") +
          " | " +
          amount(cost, order.currency_code),
      );
    }
    if (shipping) add("Entrega | " + amount(shipping, order.currency_code));
    if (discount) add("Descuento | " + amount(-discount, order.currency_code));
    if (adjustment) add("Ajuste | " + amount(adjustment, order.currency_code));
    add(
      order.status === "canceled"
        ? "Pedido cancelado: no se cobra"
        : "Total de la tienda: " + amount(order.total, order.currency_code),
      true,
    );
    add("");
  }
  const currency = group.orders[0]?.currency_code;
  if (currency && group.orders.every((order) => order.currency_code === currency)) {
    add("Total del pedido: " + amount(activeTotal(group), currency), true);
  }
  // The numbers the buyer and the stores know; the purchase's own one appears nowhere else.
  const numbers = group.orders.map(({ display_id }) => `#${display_id}`);
  const idLine =
    numbers.length === 1
      ? `Pedido ${numbers[0]}`
      : `Pedidos ${numbers.slice(0, -1).join(", ")} y ${numbers.at(-1)}`;
  const perPage = 36;
  const pages = Array.from({ length: Math.ceil(rows.length / perPage) }, (_, i) =>
    rows.slice(i * perPage, (i + 1) * perPage),
  );
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + 2 * i} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  function line(x: number, y: number, text: string, size: number, strong = false) {
    return `BT /${strong ? "B" : "R"} ${size} Tf ${x} ${y} Td (${literal(text)}) Tj ET\n`;
  }
  pages.forEach((page, i) => {
    const pageId = 5 + i * 2;
    const content =
      "0.07 0.16 0.28 rg\n" +
      line(48, 788, "AgeStyles", 15, true) +
      line(48, 753, "Constancia de pedido", 27, true) +
      line(48, 729, acknowledgment, 11) +
      line(48, 701, idLine, 9.5) +
      "0.76 0.81 0.87 RG 48 682 m 547 682 l S\n" +
      page.map(({ text, strong }, n) => line(48, 659 - n * 16, text, 10, strong)).join("") +
      line(48, 48, `Página ${i + 1} de ${pages.length}`, 9.5);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /R 3 0 R /B 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    );
  });
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += offset.toString().padStart(10, "0") + " 00000 n \n";
  }
  pdf += `trailer\n<< /Root 1 0 R /Size ${offsets.length} >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}
