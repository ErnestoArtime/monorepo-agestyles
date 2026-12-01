import type {
  CalculatedShippingOptionPrice,
  CreateFulfillmentResult,
} from "@medusajs/framework/types";
import { AbstractFulfillmentProviderService } from "@medusajs/framework/utils";
import {
  quoteFromLocation,
  type CartDelivery,
  type DeliveryAddress,
} from "../../lib/delivery-quote";

/**
 * Home delivery priced by the AgeStyles rules (fixed, by municipality or by distance, AG-77).
 * A supported Medusa fulfillment provider: the store still prepares and ships by hand, as with
 * the manual provider; only the price is calculated. The amounts arrive in the pricing context
 * (`setCalculatedShippingPricingContext` hook), because a provider cannot read other modules.
 */
export class AgeStylesDeliveryService extends AbstractFulfillmentProviderService {
  static identifier = "agestyles";

  async getFulfillmentOptions() {
    return [{ id: "agestyles-delivery" }];
  }

  async canCalculate() {
    return true;
  }

  async validateOption() {
    return true;
  }

  async validateFulfillmentData(
    _optionData: Record<string, unknown>,
    data: Record<string, unknown>,
  ) {
    return data;
  }

  async calculatePrice(
    optionData: Record<string, unknown>,
    _data: Record<string, unknown>,
    context: unknown,
  ): Promise<CalculatedShippingOptionPrice> {
    const value = context as {
      agestyles_delivery?: CartDelivery;
      from_location?: { id?: string } | null;
      shipping_address?: DeliveryAddress;
    };
    const quote = await quoteFromLocation({
      delivery: value.agestyles_delivery,
      locationId: value.from_location?.id,
      optionData,
      address: value.shipping_address,
    });
    return {
      // Without an amount Medusa treats the option as unavailable: it cannot be added to the
      // cart and an already chosen one is removed when the address changes.
      calculated_amount: (quote.ok ? quote.amount : undefined) as number,
      is_calculated_price_tax_inclusive: false,
    };
  }

  async createFulfillment(): Promise<CreateFulfillmentResult> {
    return { data: {}, labels: [] };
  }

  async cancelFulfillment() {
    return {};
  }

  async createReturnFulfillment(): Promise<CreateFulfillmentResult> {
    return { data: {}, labels: [] };
  }
}
