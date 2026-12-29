import { listSellerContacts } from "@agestyles/api-client/seller-contacts";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { sdk } from "../config";
import { createDeviceOrders, type DeviceOrder } from "./device-orders";

export const deviceOrders = createDeviceOrders(AsyncStorage);

type Placed = {
  id: string;
  orders: { display_id?: number | null; seller?: { id: string } | null }[];
};

/** Keeps a purchase without account; a store whose contact cannot be read is kept without it. */
export async function keepDeviceOrder(
  group: Placed,
  bought: { email: string | null; total: number; currency: string; pickups: string[] } | null,
) {
  const sellers = group.orders.flatMap(({ display_id, seller }) =>
    seller?.id ? [{ id: seller.id, number: display_id ?? null }] : [],
  );
  const order = (contacts: Awaited<ReturnType<typeof listSellerContacts>>): DeviceOrder => ({
    groupId: group.id,
    at: new Date().toISOString(),
    email: bought?.email ?? null,
    total: bought?.total ?? null,
    currency: bought?.currency ?? null,
    stores: sellers.map(({ id, number }) => ({
      id,
      number,
      name: contacts[id]?.name ?? null,
      whatsapp: contacts[id]?.whatsappPhone ?? null,
      pickup: bought?.pickups.includes(id) ?? false,
    })),
  });
  // Written before asking for the contacts: the app may be closed meanwhile.
  await deviceOrders.add(order({}));
  const contacts = await listSellerContacts(
    sdk.client,
    sellers.map(({ id }) => id),
  ).catch(() => null);
  if (contacts) await deviceOrders.add(order(contacts));
}
