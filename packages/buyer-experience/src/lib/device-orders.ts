/**
 * Purchases made without an account (AG-255): what this device keeps so whoever bought can speak
 * to the stores. It never asks the server for them: an order number proves nothing.
 */
export type DeviceOrder = {
  groupId: string;
  at: string;
  email: string | null;
  total: number | null;
  currency: string | null;
  stores: {
    id: string;
    name: string | null;
    number: number | null;
    whatsapp: string | null;
    pickup: boolean;
  }[];
};

type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};
const KEY = "agestyles:device-orders";
const MAX = 20;

export function createDeviceOrders(storage: Storage) {
  const list = async (): Promise<DeviceOrder[]> => {
    try {
      const saved = JSON.parse((await storage.getItem(KEY)) ?? "[]") as DeviceOrder[];
      return Array.isArray(saved)
        ? saved.filter((order) => order?.groupId && Array.isArray(order.stores))
        : [];
    } catch {
      return [];
    }
  };
  const write = (orders: DeviceOrder[]) =>
    storage.setItem(KEY, JSON.stringify(orders.slice(0, MAX))).catch(() => undefined);
  return {
    list,
    add: async (order: DeviceOrder) =>
      write([order, ...(await list()).filter(({ groupId }) => groupId !== order.groupId)]),
    /** Already in an account, or taken out by the person. */
    remove: async (groupIds: readonly string[]) =>
      write((await list()).filter(({ groupId }) => !groupIds.includes(groupId))),
  };
}
