import AsyncStorage from "@react-native-async-storage/async-storage";
import { createDeliveryDrafts } from "./delivery-draft";

export const deliveryDrafts = createDeliveryDrafts(AsyncStorage);
