import AsyncStorage from "@react-native-async-storage/async-storage";
import { createPendingReturnStore } from "./admin-return-pending-store";

export const { loadPendingReturns, savePendingReturn, clearPendingReturn } =
  createPendingReturnStore(AsyncStorage);
