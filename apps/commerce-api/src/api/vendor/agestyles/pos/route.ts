import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { CreateCartAddressDTO } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import {
  addToCartWorkflow,
  capturePaymentWorkflow,
  completeOrderWorkflow,
  createCartWorkflow,
  createOrderShipmentWorkflow,
  createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow,
  markOrderFulfillmentAsDeliveredWorkflow,
  refreshCartItemsWorkflow,
} from "@medusajs/medusa/core-flows";
import {
  addSellerShippingMethodToCartWorkflow,
  completeCartWithSplitOrdersWorkflow,
} from "@mercurjs/core/workflows";
import { splitCapturedCartPaymentWorkflow } from "@mercurjs/core/workflows/payment/workflows/split-order-payments";
import { createOrderFulfillmentWorkflow } from "@mercurjs/core/workflows/order/workflows/create-order-fulfillment";
import { z } from "zod";
import { openPosTicket, sealPosTicket } from "../../../../lib/pos-ticket";

type Request = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions_enforced?: boolean;
  permissions?: Record<string, string>;
};

const configSchema = z.object({
  seller_id: z.string().startsWith("sel_"),
  region_id: z.string().startsWith("reg_"),
  pickup_options: z.record(z.string().startsWith("sloc_"), z.string().startsWith("so_")),
});

const prepareSchema = z.object({
  location_id: z.string().startsWith("sloc_").max(90),
  payment_method: z.enum(["cash", "transfer"]),
  lines: z
    .array(
      z.object({
        offer_id: z.string().min(1).max(90),
        quantity: z.number().int().min(1).max(99),
      }),
    )
    .min(1)
    .max(30),
});
const confirmSchema = z.object({ ticket: z.string().min(1).max(2048) });

type Cart = {
  id: string;
  total: number;
  currency_code: string;
  shipping_total: number;
  completed_at?: string | null;
  payment_collection?: {
    id: string;
    payment_sessions?: { id: string }[];
    payments?: { id: string; captured_at?: string | null }[];
  };
};
type Offer = {
  id: string;
  variant_id: string;
  manage_inventory: boolean;
  allow_backorder: boolean;
  inventory_item_link?: {
    required_quantity: number;
    inventory_item: { id: string; location_levels?: { location_id: string }[] };
  }[];
};
type Order = {
  id: string;
  display_id: number;
  status?: string;
  currency_code: string;
  total: number;
  metadata: { pos_payment_method: "cash" | "transfer" };
  items: { id: string; title: string; quantity: number; unit_price: number }[];
  fulfillments?: {
    id: string;
    shipped_at?: string | null;
    delivered_at?: string | null;
    canceled_at?: string | null;
  }[];
};

function invalid(message: string): never {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
}

function context(req: Request) {
  const actor = req.auth_context?.actor_id;
  const seller = req.seller_context?.seller_id;
  if (
    !actor ||
    !seller ||
    req.permissions_enforced !== true ||
    !["edit", "manage"].includes(req.permissions?.orders ?? "")
  ) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite registrar ventas.");
  }
  const config = configSchema.safeParse(JSON.parse(process.env.AGESTYLES_POS_PILOT || "null"));
  if (!config.success || config.data.seller_id !== seller) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "El punto de venta no está habilitado para esta tienda.",
    );
  }
  return {
    actor,
    seller,
    config: config.data,
    query: req.scope.resolve(ContainerRegistrationKeys.QUERY),
  };
}

async function loadCart(req: Request, id: string): Promise<Cart> {
  const {
    data: [cart],
  } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: [
      "id",
      "total",
      "currency_code",
      "shipping_total",
      "completed_at",
      "payment_collection.id",
      "payment_collection.payment_sessions.id",
      "payment_collection.payments.id",
      "payment_collection.payments.captured_at",
    ],
    filters: { id },
  });
  if (!cart) invalid("La venta ya no está disponible.");
  return cart as unknown as Cart;
}

export async function GET(req: Request, res: MedusaResponse) {
  const { seller, config, query } = context(req);
  const { data: links } = await query.graph({
    entity: "stock_location_seller",
    fields: ["stock_location_id"],
    filters: { seller_id: seller },
  });
  const ids = links
    .map((link) => String(link.stock_location_id))
    .filter((id) => config.pickup_options[id]);
  const { data: locations } = ids.length
    ? await query.graph({
        entity: "stock_location",
        fields: ["id", "name"],
        filters: { id: ids },
      })
    : { data: [] };
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ region_id: config.region_id, locations });
}

async function prepare(req: Request) {
  const { actor, seller, config, query } = context(req);
  const parsed = prepareSchema.safeParse(req.body);
  if (!parsed.success) invalid("Selecciona el almacén, la forma de pago y los productos.");
  const { location_id, payment_method, lines } = parsed.data;
  const option = config.pickup_options[location_id];
  if (!option || new Set(lines.map((line) => line.offer_id)).size !== lines.length) {
    invalid("El almacén o los productos de la venta no son válidos.");
  }
  const [{ data: links }, { data: locations }, { data: offers }, { data: shipping }] =
    await Promise.all([
      query.graph({
        entity: "stock_location_seller",
        fields: ["stock_location_id"],
        filters: { seller_id: seller, stock_location_id: location_id },
      }),
      query.graph({
        entity: "stock_location",
        fields: [
          "id",
          "address.address_1",
          "address.city",
          "address.country_code",
          "address.postal_code",
          "address.province",
        ],
        filters: { id: location_id },
      }),
      query.graph({
        entity: "offer",
        fields: [
          "id",
          "variant_id",
          "manage_inventory",
          "allow_backorder",
          "inventory_item_link.required_quantity",
          "inventory_item_link.inventory_item.id",
          "inventory_item_link.inventory_item.location_levels.location_id",
        ],
        filters: { id: lines.map((line) => line.offer_id), seller_id: seller },
      }),
      query.graph({
        entity: "shipping_option",
        fields: ["id", "seller.id", "type.code", "service_zone.fulfillment_set.location.id"],
        filters: { id: option },
      }),
    ]);
  const pickup = shipping[0] as unknown as {
    seller?: { id: string };
    type?: { code: string };
    service_zone?: { fulfillment_set?: { location?: { id: string } } };
  };
  const address = locations[0]?.address as CreateCartAddressDTO | undefined;
  if (
    !links.length ||
    pickup?.seller?.id !== seller ||
    pickup.type?.code !== "pickup" ||
    pickup.service_zone?.fulfillment_set?.location?.id !== location_id ||
    !address?.country_code
  ) {
    invalid("La recogida de este almacén debe configurarse antes de vender.");
  }

  const inventory = new Set<string>();
  const items = lines.map((line) => {
    const offer = (offers as unknown as Offer[]).find(({ id }) => id === line.offer_id);
    const link = offer?.inventory_item_link?.[0];
    const stockItem = link?.inventory_item;
    // The pilot pins stock to one warehouse and handles single-unit inventory mappings.
    if (
      !offer?.manage_inventory ||
      offer.allow_backorder ||
      offer.inventory_item_link?.length !== 1 ||
      Number(link?.required_quantity) !== 1 ||
      stockItem?.location_levels?.length !== 1 ||
      stockItem.location_levels[0]?.location_id !== location_id ||
      inventory.has(stockItem.id)
    ) {
      invalid("Uno de los productos no está habilitado para venderse desde este almacén.");
    }
    inventory.add(stockItem.id);
    return {
      variant_id: offer.variant_id,
      offer_id: offer.id,
      quantity: line.quantity,
      requires_shipping: true,
      metadata: { offer_id: offer.id },
    };
  });

  const { result } = await createCartWorkflow(req.scope).run({
    input: {
      region_id: config.region_id,
      shipping_address: { ...address, country_code: address.country_code.toLowerCase() },
      metadata: {
        channel: "pos",
        pos_payment_method: payment_method,
        pos_seller_id: seller,
        pos_location_id: location_id,
        pos_actor_id: actor,
      },
    },
  });
  await addToCartWorkflow(req.scope).run({ input: { cart_id: result.id, items } });
  await addSellerShippingMethodToCartWorkflow(req.scope).run({
    input: { cart_id: result.id, options: [{ id: option }] },
  });
  const cart = await loadCart(req, result.id);
  const total = Number(cart.total);
  if (!Number.isFinite(total) || total <= 0 || Number(cart.shipping_total) !== 0) {
    invalid("El presupuesto del POS requiere un importe positivo y recogida gratuita.");
  }
  return {
    total,
    currency_code: cart.currency_code,
    ticket: sealPosTicket({
      cart: cart.id,
      total,
      seller,
      member: actor,
      location: location_id,
      expires: Date.now() + 15 * 60_000,
    }),
  };
}

async function confirm(req: Request) {
  const { actor, seller, config, query } = context(req);
  const parsed = confirmSchema.safeParse(req.body);
  const ticket = parsed.success ? openPosTicket(parsed.data.ticket) : null;
  if (
    !ticket ||
    ticket.seller !== seller ||
    ticket.member !== actor ||
    !config.pickup_options[ticket.location]
  ) {
    invalid("La referencia de esta venta no es válida.");
  }

  return req.scope.resolve(Modules.LOCKING).execute("agestyles-pos:" + ticket.cart, async () => {
    let cart = await loadCart(req, ticket.cart);
    let group: { order_group_id?: string };
    try {
      if (!cart.completed_at) {
        if (Date.now() > ticket.expires) return { reprepare: "quote_changed" as const };
        if (!cart.payment_collection?.payment_sessions?.length) {
          await refreshCartItemsWorkflow(req.scope).run({ input: { cart_id: cart.id } });
          cart = await loadCart(req, cart.id);
          if (Number(cart.total) !== ticket.total || Number(cart.shipping_total) !== 0) {
            return { reprepare: "quote_changed" as const };
          }
          const collectionId =
            cart.payment_collection?.id ??
            (
              await createPaymentCollectionForCartWorkflow(req.scope).run({
                input: { cart_id: cart.id },
              })
            ).result.id;
          await createPaymentSessionsWorkflow(req.scope).run({
            input: { payment_collection_id: collectionId, provider_id: "pp_system_default" },
          });
        }
      }
      ({ result: group } = await completeCartWithSplitOrdersWorkflow(req.scope).run({
        input: { cart_id: cart.id },
      }));
    } catch (error) {
      // A compensated reservation failure can safely return the cashier to the basket.
      const message =
        error && typeof error === "object" && "message" in error ? String(error.message) : "";
      if (
        /^(Not enough stock available for item|Insufficient inventory for item)/i.test(message) &&
        !(await loadCart(req, cart.id)).completed_at
      ) {
        return { reprepare: "stock_changed" as const };
      }
      throw error;
    }
    const {
      data: [row],
    } = await query.graph({
      entity: "order_group",
      fields: ["orders.id", "orders.seller.id"],
      filters: { id: group.order_group_id },
    });
    const orders = row?.orders as { id: string; seller?: { id: string } }[] | undefined;
    if (orders?.length !== 1 || orders[0].seller?.id !== seller) {
      throw new Error("POS order group could not be reconciled");
    }
    cart = await loadCart(req, cart.id);
    const payment = cart.payment_collection?.payments?.[0];
    if (!payment) throw new Error("POS payment could not be reconciled");
    if (!payment.captured_at) {
      await capturePaymentWorkflow(req.scope).run({ input: { payment_id: payment.id } });
    }
    await splitCapturedCartPaymentWorkflow(req.scope).run({ input: { cart_id: cart.id } });
    const {
      data: [record],
    } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "display_id",
        "status",
        "total",
        "currency_code",
        "metadata",
        "items.id",
        "items.title",
        "items.quantity",
        "items.unit_price",
        "fulfillments.id",
        "fulfillments.shipped_at",
        "fulfillments.delivered_at",
        "fulfillments.canceled_at",
      ],
      filters: { id: orders[0].id },
    });
    const order = record as unknown as Order | undefined;
    if (!order || order.status === "canceled") {
      invalid("Este pedido ya no admite cambios.");
    }
    const items = order.items.map((item) => ({ id: item.id, quantity: Number(item.quantity) }));
    // Reconcile each durable step independently after a timeout.
    const fulfillment =
      order.fulfillments?.find((item) => !item.canceled_at) ??
      (
        await createOrderFulfillmentWorkflow(req.scope).run({
          input: {
            order_id: order.id,
            location_id: ticket.location,
            items,
            requires_shipping: true,
            no_notification: true,
          },
        })
      ).result;
    if (!fulfillment.shipped_at && !fulfillment.delivered_at) {
      await createOrderShipmentWorkflow(req.scope).run({
        input: {
          order_id: order.id,
          fulfillment_id: fulfillment.id,
          items,
          labels: [],
          no_notification: true,
        },
      });
    }
    if (!fulfillment.delivered_at) {
      await markOrderFulfillmentAsDeliveredWorkflow(req.scope).run({
        input: { orderId: order.id, fulfillmentId: fulfillment.id, no_notification: true },
      });
    }
    if (order.status !== "completed") {
      await completeOrderWorkflow(req.scope).run({ input: { orderIds: [order.id] } });
    }
    return {
      id: order.id,
      display_id: order.display_id,
      total: Number(order.total),
      currency_code: order.currency_code,
      payment_method: order.metadata.pos_payment_method,
      items: order.items.map(({ title, quantity, unit_price }) => ({
        title,
        quantity: Number(quantity),
        unit_price: Number(unit_price),
      })),
    };
  });
}

export async function POST(req: Request, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  const body = req.body as { ticket?: unknown } | undefined;
  if (body && "ticket" in Object(body)) {
    const result = await confirm(req);
    return res.json("reprepare" in result ? result : { receipt: result });
  }
  return res.status(201).json({ quote: await prepare(req) });
}
