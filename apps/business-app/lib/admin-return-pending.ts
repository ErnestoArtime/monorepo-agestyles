import AsyncStorage from "@react-native-async-storage/async-storage";

const key = (scope: string) => "agestyles:admin-return-pending:" + scope;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Persist only an opaque reference scoped to the signed-in admin and order.
// Never store the reason, customer information, or payment information here.
export async function loadPendingReturn(scope: string) {
  const value = await AsyncStorage.getItem(key(scope));
  if (value && !uuid.test(value)) throw new Error("Referencia local de devolución inválida.");
  return value ?? undefined;
}

export async function savePendingReturn(scope: string, reference: string) {
  if (!uuid.test(reference)) throw new Error("No se pudo reservar una referencia de devolución.");
  await AsyncStorage.setItem(key(scope), reference);
}

export async function clearPendingReturn(scope: string, reference: string) {
  if ((await loadPendingReturn(scope)) === reference) await AsyncStorage.removeItem(key(scope));
}
