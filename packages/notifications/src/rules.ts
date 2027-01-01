/**
 * Pure rules for AgeStyles notifications (AG-19): event catalog with Spanish
 * texts, recipient audiences, channel preferences, retry backoff, quiet hours
 * and input validation. No Medusa imports, so it is testable with `node`.
 */

/** `user`: the marketplace administration (Medusa admin users), AG-40. */
export const RECIPIENT_TYPES = ["customer", "member", "user"] as const;
export type RecipientType = (typeof RECIPIENT_TYPES)[number];

/** In-app inbox is implicit and always on; these are the external channels. */
export const CHANNELS = ["push", "email"] as const;
export type DeliveryChannel = (typeof CHANNELS)[number];

export const GROUPS = [
  "orders",
  "payments",
  "inventory",
  "commissions",
  "catalog",
  "account",
  "marketplace",
  /** Alerts from stores a customer follows (AG-70). */
  "following",
] as const;
export type NotificationGroup = (typeof GROUPS)[number];

export const APPS = ["buyer", "business"] as const;
export type AppName = (typeof APPS)[number];

export const PLATFORMS = ["android", "ios", "web"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const DELIVERY_STATUSES = ["pending", "sending", "sent", "failed", "skipped"] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export class NotificationValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotificationValidationError";
  }
}

export type Target = { screen: string; params?: Record<string, string> };
export type Params = Record<string, string | number | null | undefined>;
export type Rendered = { title: string; body: string; target: Target | null };

/** Which store members receive a business notification. */
export type MemberAudience = "orders" | "payments" | "inventory" | "managers" | "member";

export type EventDefinition = {
  recipient: RecipientType;
  group: NotificationGroup;
  /** External channels offered for this event; the inbox is always written. */
  channels: DeliveryChannel[];
  /** Account/security events: external channels cannot be turned off. */
  mandatory?: boolean;
  audience?: MemberAudience;
  render(params: Params): Rendered;
};

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const quoted = (value: unknown): string => {
  const name = text(value);
  return name ? `«${name}»` : "El producto";
};

function orderTarget(params: Params): Target {
  const id = text(params.order_id);
  return id ? { screen: "order", params: { id } } : { screen: "orders" };
}

/** The store's orders, open on the one the notice is about. */
const sellerOrder = (params: Params): Target => ({
  screen: "orders",
  ...(text(params.order_id) ? { params: { id: text(params.order_id) } } : {}),
});
/** «El pedido #23», or «Un pedido» in notices written before they had its number (AG-251). */
const orderName = (params: Params) => (params.number ? `El pedido #${params.number}` : "Un pedido");
const CORRECTED: Record<string, string> = {
  pending: "todavía no se ha empezado a preparar",
  preparing: "sigue en preparación",
  ready: "está preparado, pero aún no ha salido",
  dispatched: "todavía no se ha entregado",
};
const amount = (params: Params) =>
  params.total != null && Number.isFinite(Number(params.total)) && text(params.currency)
    ? `${Number(params.total).toLocaleString("es-ES", {
        // As everywhere else: «23,00 USD» and, for whole pesos, «9.700 CUP» (AG-304).
        minimumFractionDigits:
          Number.isInteger(Number(params.total)) && /^cup$/i.test(text(params.currency)) ? 0 : 2,
        maximumFractionDigits: 2,
        useGrouping: true,
      })} ${text(params.currency).toUpperCase()}`
    : "";
/** «Pedido #23 · Yane · 83 USD»: enough to tell one notice from the next (AG-251). */
const orderLine = (params: Params) =>
  [params.number ? `Pedido #${params.number}` : "Un pedido", text(params.buyer), amount(params)]
    .filter(Boolean)
    .join(" · ");
/** « #23», to tell a buyer's notices apart; nothing when the number is not known (AG-304). */
const hash = (params: Params) => (params.number ? ` #${params.number}` : "");
const because = (params: Params) => (text(params.reason) ? ` Motivo: ${text(params.reason)}` : "");

/** The store the notice is about, open in the list of the administration. */
const adminStore = (params: Params): Target => ({
  screen: "admin-stores",
  ...(text(params.seller_id) ? { params: { id: text(params.seller_id) } } : {}),
});
const store = (params: Params) => text(params.store) || "La tienda";
const storeLower = (params: Params) => text(params.store) || "la tienda";

export const EVENTS = {
  order_placed: {
    recipient: "customer",
    group: "orders",
    channels: ["push", "email"],
    render: (p) => ({
      title: "Pedido recibido",
      // One checkout is an order for each store: `numbers` has them all («#23 y #24»).
      body: `Hemos recibido ${
        text(p.numbers).includes(" ") ? "tus pedidos" : "tu pedido"
      }${text(p.numbers) ? ` ${text(p.numbers)}` : ""}. Te avisaremos de cada novedad.`,
      target: orderTarget(p),
    }),
  },
  order_preparing: {
    recipient: "customer",
    group: "orders",
    channels: ["push"],
    render: (p) => ({
      title: "Pedido en preparación",
      body: `${store(p)} está preparando tu pedido${hash(p)}.`,
      target: orderTarget(p),
    }),
  },
  order_ready: {
    recipient: "customer",
    group: "orders",
    channels: ["push"],
    render: (p) => ({
      title: "Pedido listo",
      body: `Tu pedido${hash(p)} de ${storeLower(p)} está listo.`,
      target: orderTarget(p),
    }),
  },
  order_dispatched: {
    recipient: "customer",
    group: "orders",
    channels: ["push"],
    render: (p) => ({
      title: p.pickup ? "Pedido listo para recoger" : "Pedido enviado",
      body: p.pickup
        ? `Ya puedes recoger tu pedido${hash(p)} en ${storeLower(p)}.`
        : `Tu pedido${hash(p)} de ${storeLower(p)} va en camino.`,
      target: orderTarget(p),
    }),
  },
  order_delivered: {
    recipient: "customer",
    group: "orders",
    channels: ["push"],
    render: (p) => ({
      title: "Pedido entregado",
      // The whole order arrived: the same notice invites to review it (AG-224).
      body: `Tu pedido${hash(p)} de ${storeLower(p)} se ha entregado.${p.review ? " ¿Qué te ha parecido? Deja tu opinión." : ""}`,
      target: orderTarget(p),
    }),
  },
  order_stage_corrected: {
    recipient: "customer",
    group: "orders",
    channels: ["push"],
    render: (p) => ({
      title: "Corrección en tu pedido",
      body: `${store(p)} ha corregido el estado de tu pedido${hash(p)}: ${CORRECTED[text(p.stage)] ?? "consulta cómo va"}.`,
      target: orderTarget(p),
    }),
  },
  order_changed: {
    recipient: "customer",
    group: "orders",
    channels: ["push"],
    render: (p) => ({
      title: "Cambio en tu pedido",
      body: `${store(p)} ha cambiado tu pedido${hash(p)}. ${text(p.summary) || "Revisa los detalles."}${p.with_total && amount(p) ? ` Nuevo total: ${amount(p)}.` : ""}`,
      target: orderTarget(p),
    }),
  },
  review_replied: {
    recipient: "customer",
    group: "orders",
    channels: ["push"],
    render: (p) => ({
      title: "Respuesta a tu opinión",
      body: `${store(p)} ha respondido a tu opinión.`,
      target: orderTarget(p),
    }),
  },
  order_canceled: {
    recipient: "customer",
    group: "orders",
    channels: ["push", "email"],
    render: (p) => ({
      title: "Pedido cancelado",
      body: `Se ha cancelado tu pedido${hash(p)} de ${storeLower(p)}. Consulta los detalles en Mis pedidos.${because(p)}`,
      target: orderTarget(p),
    }),
  },
  payment_verified: {
    recipient: "customer",
    group: "payments",
    channels: ["push"],
    render: (p) => ({
      title: text(p.by_store) ? "Pago registrado" : "Pago verificado",
      body: text(p.by_store)
        ? `${store(p)} ha registrado que ya pagaste tu pedido${hash(p)}.`
        : `${store(p)} ha verificado el comprobante de tu pedido${hash(p)}.`,
      target: orderTarget(p),
    }),
  },
  payment_voided: {
    recipient: "customer",
    group: "payments",
    channels: ["push"],
    render: (p) => ({
      title: "Cobro anulado",
      body: `El pago de tu pedido${hash(p)} de ${storeLower(p)} ya no consta como cobrado.${because(p)}`,
      target: orderTarget(p),
    }),
  },
  payment_rejected: {
    recipient: "customer",
    group: "payments",
    channels: ["push", "email"],
    render: (p) => ({
      title: "Pago rechazado",
      body: `No se ha podido verificar el comprobante de tu pedido${hash(p)}. Revísalo y vuelve a enviarlo.${because(p)}`,
      target: orderTarget(p),
    }),
  },
  seller_order_placed: {
    recipient: "member",
    group: "orders",
    audience: "orders",
    channels: ["push"],
    render: (p) => ({
      title: "Pedido nuevo",
      body: p.number
        ? `${orderLine(p)}. Ha entrado en ${storeLower(p)}.`
        : `Ha entrado un pedido nuevo en ${storeLower(p)}.`,
      target: sellerOrder(p),
    }),
  },
  seller_review_received: {
    recipient: "member",
    group: "orders",
    audience: "orders",
    channels: ["push"],
    render: (p) => ({
      title: "Opinión nueva",
      body: `Un cliente ha valorado ${text(p.product) ? quoted(p.product) : "tu tienda"} con ${Number(p.rating)} de 5.`,
      target: { screen: "reviews" },
    }),
  },
  seller_payment_proof: {
    recipient: "member",
    group: "payments",
    audience: "payments",
    channels: ["push"],
    render: (p) => ({
      title: "Comprobante de pago",
      body: `${p.number ? `${orderLine(p)}. ` : ""}Un cliente dice que ya pagó. Compruébalo en tu cuenta.`,
      target: sellerOrder(p),
    }),
  },
  seller_low_stock: {
    recipient: "member",
    group: "inventory",
    audience: "inventory",
    channels: ["push"],
    render: (p) => {
      const available = Number(p.available);
      if (available === 0)
        return {
          title: "Producto agotado",
          body: `${quoted(p.product)} se ha quedado sin unidades.`,
          target: { screen: "inventory" },
        };
      const units = Number.isFinite(available)
        ? ` (${available} ${available === 1 ? "unidad" : "unidades"})`
        : "";
      return {
        title: "Stock bajo",
        body: `${quoted(p.product)} tiene pocas unidades${units}.`,
        target: { screen: "inventory" },
      };
    },
  },
  seller_product_approved: {
    recipient: "member",
    group: "catalog",
    audience: "managers",
    channels: ["push"],
    render: (p) => ({
      title: "Ficha publicada",
      body: `${quoted(p.product)} ya está publicado.`,
      target: { screen: "products" },
    }),
  },
  seller_product_rejected: {
    recipient: "member",
    group: "catalog",
    audience: "managers",
    channels: ["push"],
    render: (p) => ({
      title: "Producto rechazado",
      body: `${quoted(p.product)} no se ha publicado. Revisa los comentarios y corrígelo.`,
      target: { screen: "products" },
    }),
  },
  seller_product_changes_requested: {
    recipient: "member",
    group: "catalog",
    audience: "managers",
    channels: ["push"],
    render: (p) => ({
      title: "Cambios solicitados",
      body: `${quoted(p.product)} necesita cambios antes de publicarse.`,
      target: { screen: "products" },
    }),
  },
  /** AG-201: the verdict on a change the store sent for review, with the reason when it is no. */
  seller_product_change_resolved: {
    recipient: "member",
    group: "catalog",
    audience: "managers",
    channels: ["push"],
    render: (p) =>
      text(p.outcome) === "approved"
        ? {
            title: "Cambios aprobados",
            body: `Los cambios de ${quoted(p.product)} ya se ven en la Tienda.`,
            target: { screen: "products" },
          }
        : {
            title: "Cambios no aprobados",
            body: `Los cambios de ${quoted(p.product)} no se han aplicado.${text(p.reason) ? ` Motivo: ${text(p.reason)}` : ""}`,
            target: { screen: "products" },
          },
  },
  /** The administration took one of its products off sale, or put it back (AG-254). */
  seller_product_withdrawn: {
    recipient: "member",
    group: "catalog",
    audience: "managers",
    channels: ["push"],
    render: (p) => ({
      title: "Producto retirado de la venta",
      body: `AgeStyles ha retirado ${quoted(p.product)}.${text(p.reason) ? ` Motivo: ${text(p.reason)}` : ""}`,
      target: { screen: "products" },
    }),
  },
  seller_product_restored: {
    recipient: "member",
    group: "catalog",
    audience: "managers",
    channels: ["push"],
    render: (p) => ({
      title: text(p.published) === "published" ? "Producto a la venta" : "Ya puedes publicarlo",
      body:
        text(p.published) === "published"
          ? `AgeStyles ha vuelto a publicar ${quoted(p.product)}.`
          : `AgeStyles ya no retiene ${quoted(p.product)}: puedes publicarlo cuando quieras.`,
      target: { screen: "products" },
    }),
  },
  seller_subdomain_resolved: {
    recipient: "member",
    group: "catalog",
    audience: "managers",
    channels: ["push"],
    render: (p) =>
      text(p.outcome) === "approved"
        ? {
            title: "Dirección web aprobada",
            body: `Tu tienda ya tiene su dirección: ${text(p.name)}.`,
            target: { screen: "store-subdomain" },
          }
        : {
            title: "Dirección web no aprobada",
            body: `«${text(p.name)}» no se ha aceptado.${text(p.reason) ? ` Motivo: ${text(p.reason)}` : ""} Puedes pedir otra.`,
            target: { screen: "store-subdomain" },
          },
  },
  commission_withdrawal_requested: {
    recipient: "member",
    group: "commissions",
    audience: "managers",
    channels: ["push"],
    render: () => ({
      title: "Retiro solicitado",
      body: "Un gestor ha solicitado un retiro de comisiones.",
      target: { screen: "commissions" },
    }),
  },
  commission_withdrawal_paid: {
    recipient: "member",
    group: "commissions",
    audience: "member",
    channels: ["push"],
    render: () => ({
      title: "Retiro entregado",
      body: "Tu retiro de comisiones se ha marcado como entregado.",
      target: { screen: "commissions" },
    }),
  },
  commission_withdrawal_rejected: {
    recipient: "member",
    group: "commissions",
    audience: "member",
    channels: ["push"],
    render: () => ({
      title: "Retiro rechazado",
      body: "Tu solicitud de retiro de comisiones se ha rechazado.",
      target: { screen: "commissions" },
    }),
  },
  seller_order_canceled: {
    recipient: "member",
    group: "orders",
    audience: "orders",
    channels: ["push"],
    render: (p) => ({
      title: "Pedido cancelado",
      body: `${orderName(p)} de ${storeLower(p)} se ha cancelado. No lo prepares.${because(p)}`,
      target: sellerOrder(p),
    }),
  },
  seller_payment_verified: {
    recipient: "member",
    group: "payments",
    audience: "payments",
    channels: ["push"],
    render: (p) => ({
      title: text(p.by_store) ? "Cobro registrado" : "Pago verificado",
      body: text(p.by_store)
        ? `Una persona de tu equipo ha confirmado el cobro. ${orderLine(p)}.`
        : `AgeStyles ha verificado el pago. ${orderLine(p)}. Ya puedes prepararlo.`,
      target: sellerOrder(p),
    }),
  },
  seller_payment_voided: {
    recipient: "member",
    group: "payments",
    audience: "payments",
    channels: ["push"],
    render: (p) => ({
      title: "Cobro anulado",
      body: `${orderName(p)} vuelve a estar por cobrar.${because(p)}`,
      target: sellerOrder(p),
    }),
  },
  seller_payment_rejected: {
    recipient: "member",
    group: "payments",
    audience: "payments",
    channels: ["push"],
    render: (p) => ({
      title: "Pago rechazado",
      body: `${text(p.by_store) ? "Una persona de tu equipo" : "AgeStyles"} ha rechazado el comprobante. ${orderLine(p)}. Espera a que el cliente lo corrija.${because(p)}`,
      target: sellerOrder(p),
    }),
  },
  /** Whoever signed up on the web has no phone to tell: approval and rejection also go by email. */
  seller_store_approved: {
    recipient: "member",
    group: "account",
    audience: "managers",
    channels: ["push", "email"],
    mandatory: true,
    render: (p) => ({
      title: "Tienda aprobada",
      body: `${store(p)} ya está aprobada y puede vender en AgeStyles. Añade tus productos y comparte el enlace de tu tienda.`,
      target: { screen: "home" },
    }),
  },
  seller_store_rejected: {
    recipient: "member",
    group: "account",
    audience: "managers",
    channels: ["push", "email"],
    mandatory: true,
    render: (p) => ({
      title: "Tu solicitud necesita cambios",
      body: `AgeStyles ha revisado ${storeLower(p)} y todavía no puede aprobarla. Motivo: ${text(p.reason) || "revisa los datos"}. Corrige los datos en «Crea tu tienda» y vuelve a enviarla.`,
      target: { screen: "store-application" },
    }),
  },
  seller_store_reactivated: {
    recipient: "member",
    group: "account",
    audience: "managers",
    channels: ["push", "email"],
    mandatory: true,
    render: (p) => ({
      title: "Tienda reactivada",
      body: `${store(p)} vuelve a vender en AgeStyles con normalidad.`,
      target: { screen: "home" },
    }),
  },
  /** Written by the administration for one store, the open ones or all of them (AG-253). */
  seller_announcement: {
    recipient: "member",
    group: "account",
    audience: "managers",
    channels: ["push"],
    render: (p) => ({
      title: text(p.title) || "Aviso de AgeStyles",
      body: text(p.body) || "Entra en Negocio para leerlo.",
      target: null,
    }),
  },
  seller_owner_changed: {
    recipient: "member",
    group: "account",
    audience: "managers",
    channels: ["push", "email"],
    mandatory: true,
    render: (p) => ({
      title: "Ha cambiado el propietario de la tienda",
      body: `${text(p.owner) || "Otra persona"} es ahora propietario de ${storeLower(p)}. Lo ha cambiado AgeStyles. Si no lo esperabas, escríbenos.`,
      target: { screen: "home" },
    }),
  },
  /** Whoever changes the accounts moves the buyers' money: always told, also by email (AG-257). */
  seller_payment_details_changed: {
    recipient: "member",
    group: "account",
    audience: "member",
    channels: ["push", "email"],
    mandatory: true,
    render: (p) => ({
      title: "Ha cambiado cómo te pagan",
      body: `${text(p.by) || "Alguien"} cambió las formas de cobro de ${storeLower(p)}. Si no lo esperabas, revísalas ahora y cambia tu contraseña.`,
      target: { screen: "store-payment" },
    }),
  },
  seller_store_suspended: {
    recipient: "member",
    group: "account",
    audience: "managers",
    channels: ["push", "email"],
    mandatory: true,
    render: (p) => ({
      title: "Tienda suspendida",
      body: `${store(p)} está suspendida y sus productos no se muestran.${because(p)} Puedes terminar los pedidos que ya tenías. Contacta con AgeStyles.`,
      target: { screen: "home" },
    }),
  },
  // Plans (AG-82): the store's plan is about to end, ended, or is hiding products.
  seller_plan_expires_soon: {
    recipient: "member",
    group: "account",
    audience: "managers",
    channels: ["push"],
    render: (p) => ({
      title: "Tu plan vence pronto",
      body: `Tu plan${text(p.plan) ? ` ${text(p.plan)}` : ""} vence ${text(p.date) ? `el ${text(p.date)}` : "pronto"}. Paga para no perder funciones.`,
      target: { screen: "plan" },
    }),
  },
  seller_plan_expired: {
    recipient: "member",
    group: "account",
    audience: "managers",
    channels: ["push"],
    render: (p) => ({
      title: "Tu plan venció",
      body: `Tu tienda pasó al plan ${text(p.fallback) || "Gratis"}. Si no pagas, el próximo mes se ocultará parte de tus productos.`,
      target: { screen: "plan" },
    }),
  },
  seller_plan_hiding: {
    recipient: "member",
    group: "account",
    audience: "managers",
    channels: ["push"],
    render: (p) => ({
      title: "Productos ocultos",
      body: `Se ocultaron ${Number(p.count) > 0 ? Number(p.count) : "algunos"} productos por tu plan. Al pagar vuelven a verse.`,
      target: { screen: "plan" },
    }),
  },
  seller_plan_payment_decided: {
    recipient: "member",
    group: "account",
    audience: "managers",
    channels: ["push"],
    render: (p) =>
      text(p.decision) === "approved"
        ? {
            title: "Pago de tu plan aprobado",
            body: `Tu plan${text(p.plan) ? ` ${text(p.plan)}` : ""} está activo${text(p.date) ? ` hasta el ${text(p.date)}` : ""}.`,
            target: { screen: "plan" },
          }
        : {
            title: "Pago de tu plan rechazado",
            body: `No pudimos confirmar tu pago${text(p.reason) ? `: ${text(p.reason)}` : "."}`,
            target: { screen: "plan" },
          },
  },
  seller_plan_reward: {
    recipient: "member",
    group: "account",
    audience: "managers",
    channels: ["push"],
    render: (p) => ({
      title: "Ganaste un mes gratis",
      body: `${store(p)} se unió por tu invitación y pagó su plan. Te regalamos un mes.`,
      target: { screen: "plan" },
    }),
  },
  seller_category_request_resolved: {
    recipient: "member",
    group: "catalog",
    audience: "managers",
    channels: ["push"],
    render: (p) => {
      const name = text(p.category) || text(p.request) || "la categoría";
      const outcome = text(p.outcome);
      return {
        title:
          outcome === "approved"
            ? "Categoría creada"
            : outcome === "merged"
              ? "Usa una categoría existente"
              : "Solicitud de categoría no aceptada",
        body:
          outcome === "approved"
            ? `Ya puedes usar «${name}» en tus productos.`
            : outcome === "merged"
              ? `Para «${text(p.request) || "tu solicitud"}», usa la categoría «${name}».`
              : `«${text(p.request) || "Tu solicitud"}» no se ha aceptado.${text(p.note) ? ` Motivo: ${text(p.note)}` : ""}`,
        target: { screen: "category-requests" },
      };
    },
  },
  /** AG-223: news about the catalogue AgeStyles is preparing for the store. */
  seller_catalog_request_updated: {
    recipient: "member",
    group: "catalog",
    audience: "managers",
    channels: ["push"],
    render: (p) => {
      const [title, body] = (
        {
          preparing: ["Estamos preparando tu catálogo", "Te avisaremos cuando esté listo."],
          needs_info: ["Falta información de tu catálogo", "Mira qué necesitamos y respóndenos."],
          ready: ["Tu catálogo está listo", "Revisa los borradores en Productos y publícalos."],
          rejected: ["No podemos preparar tu catálogo", "Mira el motivo en la solicitud."],
        } as Record<string, [string, string]>
      )[text(p.status)] ?? ["Mensaje sobre tu catálogo", "AgeStyles te ha escrito."];
      const message = text(p.message);
      return {
        title,
        body: message ? (message.length > 160 ? `${message.slice(0, 159)}…` : message) : body,
        target: { screen: "catalog-request" },
      };
    },
  },
  agent_commission_earned: {
    recipient: "member",
    group: "commissions",
    audience: "member",
    channels: ["push"],
    render: (p) => ({
      title: "Comisión generada",
      body: `Una compra online con tu código de gestor te genera ${text(p.amount) ? `${text(p.amount)} de comisión` : "comisión"}.`,
      target: { screen: "commissions" },
    }),
  },
  /** AG-70: a followed store published a product; only for followers who turned the alert on. */
  followed_store_new_product: {
    recipient: "customer",
    group: "following",
    channels: ["push"],
    render: (p) => {
      const productId = text(p.product_id);
      const name = text(p.store);
      return {
        title: name ? `Producto nuevo de ${name}` : "Producto nuevo de una tienda que sigues",
        body: text(p.product)
          ? `${quoted(p.product)} ya está disponible.`
          : "Ya hay un producto nuevo.",
        target: productId ? { screen: "product", params: { id: productId } } : { screen: "stores" },
      };
    },
  },
  /** AG-164: something the customer asked to be told about can be bought again. */
  product_back_in_stock: {
    recipient: "customer",
    group: "following",
    channels: ["push"],
    render: (p) => {
      const productId = text(p.product_id);
      const option = text(p.option);
      return {
        title: "¡Ya está de vuelta!",
        // The option goes first: a long name is cut before it.
        body: `${option ? `${option} de ` : ""}${quoted(p.product)} vuelve a estar disponible.`,
        target: productId
          ? {
              screen: "product",
              params: {
                id: productId,
                ...(text(p.variant_id) ? { variant: text(p.variant_id) } : {}),
              },
            }
          : { screen: "stores" },
      };
    },
  },
  admin_store_registered: {
    recipient: "user",
    group: "marketplace",
    channels: [],
    render: (p) => ({
      title: "Tienda nueva por aprobar",
      body: `${store(p)} se ha registrado y espera aprobación.`,
      target: adminStore(p),
    }),
  },
  admin_store_resubmitted: {
    recipient: "user",
    group: "marketplace",
    channels: [],
    render: (p) => ({
      title: "Solicitud corregida",
      body: `${store(p)} ha corregido sus datos y espera otra vez la aprobación.`,
      target: adminStore(p),
    }),
  },
  admin_subdomain_request: {
    recipient: "user",
    group: "marketplace",
    channels: [],
    render: (p) => ({
      title: "Dirección web por revisar",
      body: `${store(p)} ha pedido la dirección «${text(p.name)}».`,
      target: { screen: "admin-subdomains" },
    }),
  },
  /** It was approved with another name (AG-257). */
  admin_store_renamed: {
    recipient: "user",
    group: "marketplace",
    channels: [],
    render: (p) => ({
      title: "Una tienda ha cambiado de nombre",
      body: `«${text(p.before)}» ahora se llama «${text(p.store)}».`,
      target: { screen: "admin-stores" },
    }),
  },
  admin_product_review: {
    recipient: "user",
    group: "marketplace",
    channels: [],
    render: (p) => ({
      title: "Producto por revisar",
      body: `${store(p)} ha enviado ${text(p.product) ? `«${text(p.product)}»` : "un producto"} para revisar.`,
      target: { screen: "admin-review" },
    }),
  },
  admin_payment_proof: {
    recipient: "user",
    group: "marketplace",
    channels: [],
    render: (p) => ({
      title: "Comprobante por verificar",
      body: `${p.number ? `${orderLine(p)}${text(p.store) ? ` · ${text(p.store)}` : ""}. ` : ""}Un cliente ha enviado un comprobante de pago. Verifícalo o recházalo.`,
      target: {
        screen: "admin-orders",
        ...(text(p.order_id) ? { params: { id: text(p.order_id) } } : {}),
      },
    }),
  },
  admin_plan_payment: {
    recipient: "user",
    group: "marketplace",
    channels: [],
    render: (p) => ({
      title: "Pago de plan por revisar",
      body: `${store(p)} dice que pagó su plan. Compruébalo y apruébalo o recházalo.`,
      target: { screen: "admin-plans" },
    }),
  },
  admin_category_request: {
    recipient: "user",
    group: "marketplace",
    channels: [],
    render: (p) => ({
      title: "Solicitud de categoría",
      body: `${store(p)} pide la categoría «${text(p.request) || "nueva"}».`,
      target: { screen: "admin-categories" },
    }),
  },
  admin_review_reported: {
    recipient: "user",
    group: "marketplace",
    channels: [],
    render: (p) => ({
      title: "Opinión denunciada",
      body: `${store(p)} pide que revises una opinión.`,
      target: { screen: "admin-reviews" },
    }),
  },
  admin_catalog_request: {
    recipient: "user",
    group: "marketplace",
    channels: [],
    render: (p) => ({
      title: "Catálogo por preparar",
      body: `${store(p)} ha enviado su catálogo para que se lo prepares.`,
      target: { screen: "admin-catalogs", params: { id: text(p.request_id) } },
    }),
  },
  admin_catalog_reply: {
    recipient: "user",
    group: "marketplace",
    channels: [],
    render: (p) => ({
      title: "Respuesta sobre un catálogo",
      body: `${store(p)} ha respondido en su solicitud.`,
      target: { screen: "admin-catalogs", params: { id: text(p.request_id) } },
    }),
  },
} satisfies Record<string, EventDefinition>;

export type EventCode = keyof typeof EVENTS;
export const EVENT_CODES = Object.keys(EVENTS) as EventCode[];

export function isEventCode(value: unknown): value is EventCode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(EVENTS, value);
}

/** The delivery worker must enforce today's policy on rows queued under older rules. */
export function eventAllowsEmail(code: string): boolean {
  if (!isEventCode(code)) return false;
  const definition: EventDefinition = EVENTS[code];
  return definition.channels.includes("email");
}

/** What the apps show when they meet a code they do not know: never the raw code. */
export const GENERIC_NOTIFICATION: Rendered = {
  title: "Tienes una novedad",
  body: "Abre la app para ver los detalles.",
  target: null,
};

export function renderNotification(code: string, params: Params = {}): Rendered {
  if (!isEventCode(code)) return GENERIC_NOTIFICATION;
  const definition: EventDefinition = EVENTS[code];
  return definition.render(params);
}

export function dedupeKey(...parts: (string | null | undefined)[]): string {
  const clean = parts.map((part) => (part ?? "").trim());
  if (clean.length === 0 || clean.some((part) => !part)) {
    throw new NotificationValidationError("A dedupe key needs non-empty parts.");
  }
  return clean.join(":");
}

// Audiences ------------------------------------------------------------------

export const SELLER_ROLES = {
  administration: "role_seller_administration",
  inventory: "role_seller_inventory_management",
  orders: "role_seller_order_management",
  accounting: "role_seller_accounting",
  support: "role_seller_support",
} as const;

export type Membership = { member_id: string; role_id: string | null; is_owner: boolean };

/**
 * Mirrors what `seller-permissions` grants: owner and administration manage
 * everything, order management attends the orders, support reads them, accounting reads what
 * was paid and inventory management edits stock (AG-251).
 */
export function memberReceives(
  audience: MemberAudience,
  membership: Membership,
  targetMemberId?: string | null,
): boolean {
  const manager = membership.is_owner || membership.role_id === SELLER_ROLES.administration;
  const orders =
    manager ||
    membership.role_id === SELLER_ROLES.orders ||
    membership.role_id === SELLER_ROLES.support;
  switch (audience) {
    case "managers":
      return manager;
    case "orders":
      return orders;
    case "payments":
      return orders || membership.role_id === SELLER_ROLES.accounting;
    case "inventory":
      return manager || membership.role_id === SELLER_ROLES.inventory;
    case "member":
      return !!targetMemberId && membership.member_id === targetMemberId;
  }
}

// Preferences ----------------------------------------------------------------

export const DEFAULT_CHANNEL_ENABLED: Record<DeliveryChannel, boolean> = {
  push: true,
  email: false,
};

export type PreferenceRow = {
  group: NotificationGroup;
  channel: DeliveryChannel;
  enabled: boolean;
};

export function channelEnabled(
  definition: EventDefinition,
  channel: DeliveryChannel,
  preferences: PreferenceRow[],
): boolean {
  if (!definition.channels.includes(channel)) return false;
  if (definition.mandatory) return true;
  const stored = preferences.find(
    (row) => row.group === definition.group && row.channel === channel,
  );
  return stored ? stored.enabled : DEFAULT_CHANNEL_ENABLED[channel];
}

export function resolveDeliveryChannels(
  definition: EventDefinition,
  preferences: PreferenceRow[],
): DeliveryChannel[] {
  return CHANNELS.filter((channel) => channelEnabled(definition, channel, preferences));
}

/**
 * Channels the settings screen offers for a group: the ones some event of that group can use,
 * so a push-only group (AG-70) shows no useless email switch. A group whose events use no
 * external channel (the administration's `marketplace`) keeps the legacy full list.
 */
function offeredChannels(
  recipientType: RecipientType,
  group: NotificationGroup,
): DeliveryChannel[] {
  const offered = CHANNELS.filter((channel) =>
    Object.values(EVENTS).some(
      (definition: EventDefinition) =>
        definition.recipient === recipientType &&
        definition.group === group &&
        definition.channels.includes(channel),
    ),
  );
  return offered.length > 0 ? offered : [...CHANNELS];
}

/** The settings screen: every group the recipient can receive, with each channel resolved. */
export function preferencesMatrix(
  recipientType: RecipientType,
  stored: PreferenceRow[],
): PreferenceRow[] {
  const groups = GROUPS.filter(
    (group) =>
      group !== "account" &&
      Object.values(EVENTS).some(
        (definition: EventDefinition) =>
          definition.recipient === recipientType && definition.group === group,
      ),
  );
  return groups.flatMap((group) =>
    offeredChannels(recipientType, group).map((channel) => {
      const row = stored.find((item) => item.group === group && item.channel === channel);
      return { group, channel, enabled: row ? row.enabled : DEFAULT_CHANNEL_ENABLED[channel] };
    }),
  );
}

export function parsePreferencesInput(body: unknown): PreferenceRow[] {
  const items = (body as { preferences?: unknown } | null)?.preferences;
  if (!Array.isArray(items) || items.length === 0 || items.length > 32) {
    throw new NotificationValidationError("Indica las preferencias que quieres cambiar.");
  }
  return items.map((raw) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    if (!GROUPS.includes(item.group as NotificationGroup)) {
      throw new NotificationValidationError("Grupo de avisos no válido.");
    }
    if (item.group === "account") {
      throw new NotificationValidationError("Los avisos de cuenta no se pueden desactivar.");
    }
    if (!CHANNELS.includes(item.channel as DeliveryChannel)) {
      throw new NotificationValidationError("Canal de avisos no válido.");
    }
    if (typeof item.enabled !== "boolean") {
      throw new NotificationValidationError("Indica si el aviso está activado.");
    }
    return {
      group: item.group as NotificationGroup,
      channel: item.channel as DeliveryChannel,
      enabled: item.enabled,
    };
  });
}

// Devices --------------------------------------------------------------------

const EXPO_TOKEN = /^(?:Expo|Exponent)PushToken\[[A-Za-z0-9_-]{8,}\]$/;

/** Marks a browser subscription (installed web app) among the device tokens. */
export const WEB_PUSH_PREFIX = "webpush:";

export type WebPushSubscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

// The server posts to the endpoint, so only the browsers' own push services are accepted.
const WEB_PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9.-]+\.push\.apple\.com$/,
  /^[a-z0-9.-]+\.notify\.windows\.com$/,
];
const BASE64URL = /^[A-Za-z0-9_-]{8,200}=*$/;

/** The subscription inside a `webpush:` token, or `null` when it is not a valid one. */
export function parseWebPushToken(token: unknown): WebPushSubscription | null {
  if (typeof token !== "string" || !token.startsWith(WEB_PUSH_PREFIX) || token.length > 2048) {
    return null;
  }
  try {
    const value = JSON.parse(token.slice(WEB_PUSH_PREFIX.length)) as WebPushSubscription;
    const url = new URL(value.endpoint);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    if (!WEB_PUSH_HOSTS.some((host) => host.test(url.hostname))) return null;
    if (!BASE64URL.test(value.keys?.p256dh ?? "") || !BASE64URL.test(value.keys?.auth ?? "")) {
      return null;
    }
    return { endpoint: value.endpoint, keys: { p256dh: value.keys.p256dh, auth: value.keys.auth } };
  } catch {
    return null;
  }
}

export type DeviceInput = {
  token: string;
  app: AppName;
  platform: Platform;
  app_version: string | null;
};

export function parseDeviceInput(body: unknown): DeviceInput {
  const item = (body ?? {}) as Record<string, unknown>;
  const web = item.platform === "web";
  if (
    typeof item.token !== "string" ||
    (web ? !parseWebPushToken(item.token) : !EXPO_TOKEN.test(item.token))
  ) {
    throw new NotificationValidationError("El token del dispositivo no es válido.");
  }
  if (!APPS.includes(item.app as AppName)) {
    throw new NotificationValidationError("Aplicación no válida.");
  }
  if (!PLATFORMS.includes(item.platform as Platform)) {
    throw new NotificationValidationError("Plataforma no válida.");
  }
  const version = typeof item.app_version === "string" ? item.app_version.trim() : "";
  if (version.length > 32) {
    throw new NotificationValidationError("La versión de la app es demasiado larga.");
  }
  return {
    token: item.token,
    app: item.app as AppName,
    platform: item.platform as Platform,
    app_version: version || null,
  };
}

// Retries --------------------------------------------------------------------

export const MAX_ATTEMPTS = 5;
export const RETRY_DELAYS_MS = [60_000, 300_000, 1_800_000, 7_200_000, 43_200_000] as const;

/** Delay before the next attempt after `attempts` failures, or null when exhausted. */
export function retryDelayMs(attempts: number): number | null {
  if (!Number.isInteger(attempts) || attempts < 1) return RETRY_DELAYS_MS[0];
  if (attempts >= MAX_ATTEMPTS) return null;
  return RETRY_DELAYS_MS[attempts - 1];
}

// Quiet hours ----------------------------------------------------------------

export type QuietHours = { timeZone: string; startHour: number; endHour: number };
export const DEFAULT_QUIET_HOURS: QuietHours = {
  timeZone: "America/Havana",
  startHour: 22,
  endHour: 7,
};

/** `AGESTYLES_NOTIFICATIONS_QUIET_HOURS=off` disables the pause (used by disposable test data). */
export function quietHoursFromEnv(value: string | undefined): QuietHours | null {
  return value?.trim().toLowerCase() === "off" ? null : DEFAULT_QUIET_HOURS;
}

function localHour(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return Number(parts);
}

export function isQuietHour(date: Date, quiet: QuietHours = DEFAULT_QUIET_HOURS): boolean {
  const hour = localHour(date, quiet.timeZone);
  return quiet.startHour > quiet.endHour
    ? hour >= quiet.startHour || hour < quiet.endHour
    : hour >= quiet.startHour && hour < quiet.endHour;
}

/** First moment outside quiet hours (15-minute grid); `date` itself when not quiet. */
export function nextAllowedPushTime(date: Date, quiet: QuietHours = DEFAULT_QUIET_HOURS): Date {
  let cursor = date;
  for (let step = 0; step < 24 * 4 && isQuietHour(cursor, quiet); step += 1) {
    cursor = new Date(cursor.getTime() + 15 * 60_000);
  }
  return cursor;
}

// Email ----------------------------------------------------------------------

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export type EmailContent = { subject: string; html: string };

export function renderEmail(input: {
  subject: string;
  heading: string;
  paragraphs: string[];
  button?: { label: string; url: string };
}): EmailContent {
  const button =
    input.button && /^https:\/\//.test(input.button.url)
      ? `<tr><td style="padding:24px 0 0"><a href="${escapeHtml(input.button.url)}" style="display:inline-block;background:#111;color:#fff;padding:12px 24px;border-radius:6px;font-size:14px;font-weight:600;text-decoration:none">${escapeHtml(input.button.label)}</a></td></tr>`
      : "";
  const paragraphs = input.paragraphs
    .map(
      (paragraph) =>
        `<tr><td style="padding:8px 0 0;font-size:14px;line-height:1.6;color:#3f3f46">${escapeHtml(paragraph)}</td></tr>`,
    )
    .join("");
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"><table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:32px"><tr><td style="font-size:20px;font-weight:600;color:#18181b">${escapeHtml(input.heading)}</td></tr>${paragraphs}${button}<tr><td style="padding-top:32px;font-size:12px;color:#71717a">AgeStyles · Si no esperabas este mensaje, puedes ignorarlo.</td></tr></table></body></html>`;
  return { subject: input.subject, html };
}

export function renderEventEmail(
  code: string,
  params: Params,
  webUrl: string | null,
): EmailContent {
  const rendered = renderNotification(code, params);
  return renderEmail({
    subject: rendered.title,
    heading: rendered.title,
    paragraphs: [rendered.body],
    button: webUrl ? { label: "Abrir AgeStyles", url: webUrl } : undefined,
  });
}

export function renderPasswordResetEmail(resetUrl: string): EmailContent {
  return renderEmail({
    subject: "Restablece tu contraseña de AgeStyles",
    heading: "Restablece tu contraseña",
    paragraphs: [
      "Hemos recibido una solicitud para restablecer la contraseña de tu cuenta.",
      "El enlace caduca pronto. Si no la hiciste tú, ignora este mensaje: tu contraseña no cambiará.",
    ],
    button: { label: "Elegir una contraseña nueva", url: resetUrl },
  });
}

/** Invitation to join a store's team in Negocio (the link opens `/aceptar-invitacion`). */
export function renderMemberInviteEmail(input: {
  storeName: string | null;
  acceptUrl: string;
}): EmailContent {
  const store = input.storeName?.trim() || "una tienda";
  return renderEmail({
    subject: `Te han invitado a ${store} en AgeStyles`,
    heading: `Te han invitado a ${store}`,
    paragraphs: [
      `Te han invitado a formar parte del equipo de ${store} en AgeStyles. Acepta la invitación con este mismo correo para empezar a gestionar la tienda.`,
      "La invitación caduca pronto. Si no la esperabas, ignora este mensaje: no se creará ninguna cuenta.",
    ],
    button: { label: "Aceptar la invitación", url: input.acceptUrl },
  });
}
