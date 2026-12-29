import { Icon } from "@agestyles/icons";
import {
  completeCart,
  retrieveCart,
  listShippingOptions,
  type ShippingOptions,
} from "@agestyles/api-client/store";
import { explainError } from "@agestyles/api-client/error-cause";
import { isNetworkError } from "@agestyles/api-client/network";
import { validPoint } from "@agestyles/api-client/delivery";
import {
  findMunicipality,
  HAVANA_COUNTRY_CODE,
  HAVANA_PROVINCE,
} from "@agestyles/api-client/havana";
import { Button, useToast } from "@agestyles/ui-native";
import { checkoutAmounts, checkoutSnapshot } from "../lib/checkout-summary";
import {
  onlyChoices,
  optionsFor,
  PICKUP_ADDRESS,
  receiveChoices,
  type Receive,
} from "../lib/pickup";
import { shippingPlan, shippingMatches } from "../lib/shipping-plan";
import { CheckoutSummary } from "../components/checkout/checkout-summary";
import { DeliveryStep } from "../components/checkout/delivery-step";
import { PaymentStep } from "../components/checkout/payment-step";
import { ShippingStep } from "../components/checkout/shipping-step";
import { Colors } from "../constants/theme";
import { useCart } from "../context/cart-context";
import { useCustomer } from "../context/customer-context";
import { readCartOffers } from "../hooks/use-cart-offers";
import { useColorScheme } from "../hooks/use-color-scheme";
import { useResponsive } from "../hooks/use-responsive";
import { buyerHref, buyerPath, sdk } from "../config";
import { deliveryErrors, sameContactAddress } from "../lib/delivery-validation";
import { forgetAgentCode } from "../lib/agent-code";
import { fieldsFromSaved, isSaved, useSavedAddresses, type AddressFields } from "../lib/addresses";
import { orderErrorMessage } from "../lib/cart-error";
import { cartProblems, problemMessage } from "../lib/cart-stock";
import { placeOrder, UnconfirmedOrderError } from "../lib/place-order";
import { pendingOrders } from "../lib/pending-order-store";
import { rememberPurchaseCart } from "../components/store-payment-details";
import { rememberPurchase } from "../lib/purchase-confirmation";
import { rememberOrderWhatsAppLinks, snapshotCartBySeller } from "../lib/order-whatsapp";
import type { HttpTypes } from "@medusajs/types";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, StyleSheet, Text, View } from "react-native";

type CheckoutStep = "delivery" | "shipping" | "payment";

const STEP_ORDER: CheckoutStep[] = ["delivery", "shipping", "payment"];

const STEP_LABELS: Record<CheckoutStep, string> = {
  delivery: "Entrega",
  shipping: "Envío",
  payment: "Pago",
};

export default function CheckoutScreen() {
  const router = useRouter();
  const toast = useToast();
  const { isWideWeb } = useResponsive();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const { cart, refreshCart, clearCart, loading: loadingCart } = useCart();
  const { customer } = useCustomer();

  const [currentStep, setCurrentStep] = useState<CheckoutStep>("delivery");
  // Android's back goes to the previous step, like «Atrás» on the page, not out of the purchase.
  useFocusEffect(
    useCallback(() => {
      if (currentStep === "delivery") return;
      const back = BackHandler.addEventListener("hardwareBackPress", () => {
        setCurrentStep(currentStep === "payment" ? "shipping" : "delivery");
        return true;
      });
      return () => back.remove();
    }, [currentStep]),
  );
  const [loading, setLoading] = useState(false);
  // How the order is received is asked first: picking it up needs no address (AG-210).
  const [choices, setChoices] = useState<Receive[]>(["delivery"]);
  const [wanted, setWanted] = useState<Receive>("delivery");
  const receive = choices.includes(wanted) ? wanted : choices[0];
  const pickup = receive === "pickup";

  // Contact & Address state
  const [email, setEmail] = useState("");
  const [deliveryValidationAttempt, setDeliveryValidationAttempt] = useState(0);
  const [shippingAddress, setShippingAddress] = useState<AddressFields>({
    firstName: "",
    lastName: "",
    address: "",
    city: "",
    postalCode: "",
    countryCode: "",
    phone: "",
    location: null,
  });
  const [useSameForBilling, setUseSameForBilling] = useState(true);
  const [billingAddress, setBillingAddress] = useState({
    firstName: "",
    lastName: "",
    address: "",
    city: "",
    postalCode: "",
    countryCode: "",
    phone: "",
  });

  // Saved addresses of a signed-in customer (AG-46): pick one, or keep a new one.
  const addressBook = useSavedAddresses();
  const [saveAddress, setSaveAddress] = useState(true);
  const canSaveAddress =
    Boolean(customer) &&
    !addressBook.loading &&
    !addressBook.error &&
    Boolean(shippingAddress.address.trim()) &&
    !isSaved(shippingAddress, addressBook.addresses);

  // Shipping step
  const [shippingQuote, setShippingQuote] = useState<{
    key: string;
    revision: number;
    sellerIds: unknown;
    options: ShippingOptions;
  } | null>(null);
  const quoteRevision = useRef(0);
  const submittingShipping = useRef(false);
  const submittingDelivery = useRef(false);
  // StoreCart does not return address metadata by default. Keep the point only for the
  // exact address just submitted on this cart.
  const submittedPin = useRef<{ cartId: string; address: AddressFields } | null>(null);
  const cartId = cart?.id;
  const shippingKey = JSON.stringify([
    cartId,
    cart?.shipping_address?.address_1,
    cart?.shipping_address?.city,
    cart?.shipping_address?.postal_code,
    cart?.shipping_address?.country_code,
    validPoint((cart?.shipping_address?.metadata as { location?: unknown } | null)?.location),
    (cart?.items ?? []).map((item) => [item.id, item.quantity]),
  ]);
  const shippingOptions = shippingQuote?.key === shippingKey ? shippingQuote.options : {};
  const [selectedShipping, setSelectedShipping] = useState<Record<string, string>>({});

  const [shippingFailed, setShippingFailed] = useState(false);

  // Payment step
  const providerRevision = useRef(0);
  const [paymentFailed, setPaymentFailed] = useState(false);
  const [paymentProviders, setPaymentProviders] = useState<HttpTypes.StorePaymentProvider[]>([]);
  const [selectedPaymentProvider, setSelectedPaymentProvider] = useState<string | null>(null);

  // Sync form state with cart values (handles both prepopulation and reset)
  useEffect(() => {
    // Populate form with existing cart data or reset to empty values
    setEmail(cart?.email || "");
    const pickedUp = cart?.shipping_address?.address_1 === PICKUP_ADDRESS;
    if (pickedUp) setWanted("pickup");
    const pin = submittedPin.current;
    const savedPoint =
      pin &&
      pin.cartId === cart?.id &&
      pin.address.address === cart.shipping_address?.address_1 &&
      pin.address.city === cart.shipping_address?.city
        ? pin.address.location
        : null;
    setShippingAddress({
      firstName: cart?.shipping_address?.first_name || "",
      lastName: cart?.shipping_address?.last_name || "",
      address: pickedUp ? "" : cart?.shipping_address?.address_1 || "",
      city: pickedUp ? "" : cart?.shipping_address?.city || "",
      postalCode: cart?.shipping_address?.postal_code || "",
      countryCode: cart?.shipping_address?.country_code || HAVANA_COUNTRY_CODE,
      phone: cart?.shipping_address?.phone || "",
      location:
        cart?.shipping_address?.metadata === undefined
          ? savedPoint
          : validPoint(cart?.shipping_address?.metadata?.location),
    });

    // Billing address - check if different from shipping
    const hasDifferentBilling =
      cart?.billing_address && !sameContactAddress(cart.billing_address, cart.shipping_address);

    setUseSameForBilling(!hasDifferentBilling);
    setBillingAddress({
      firstName: cart?.billing_address?.first_name || "",
      lastName: cart?.billing_address?.last_name || "",
      address: cart?.billing_address?.address_1 || "",
      city: cart?.billing_address?.city || "",
      postalCode: cart?.billing_address?.postal_code || "",
      countryCode: cart?.billing_address?.country_code || HAVANA_COUNTRY_CODE,
      phone: cart?.billing_address?.phone || "",
    });

    // Reset selections when cart is null
    if (!cart) {
      setSelectedShipping({});
      setSelectedPaymentProvider(null);
      setCurrentStep("delivery");
    }
  }, [cart]);

  // Runs again after a cart reload, which resets the form, so the customer's name stays.
  useEffect(() => {
    if (!customer) return;
    setEmail((current) => current || customer.email);
    setShippingAddress((current) => ({
      ...current,
      firstName: current.firstName || customer.first_name || "",
      lastName: current.lastName || customer.last_name || "",
    }));
  }, [customer, cart]);

  const fetchShippingOptions = useCallback(async () => {
    if (!cartId || submittingShipping.current) return;

    const revision = ++quoteRevision.current;
    setShippingQuote(null);
    try {
      setLoading(true);
      setShippingFailed(false);
      const { shipping_options, required_seller_ids } = await listShippingOptions(
        sdk.client,
        cartId,
      );
      if (revision !== quoteRevision.current) return;
      if (
        !Array.isArray(required_seller_ids) ||
        !required_seller_ids.length ||
        required_seller_ids.some((id) => !Object.hasOwn(shipping_options, id))
      ) {
        throw new Error("La cotización no incluye todas las tiendas del carrito");
      }
      setShippingQuote({
        key: shippingKey,
        revision,
        sellerIds: required_seller_ids,
        options: shipping_options,
      });
    } catch (err) {
      if (revision !== quoteRevision.current) return;
      console.error("Failed to fetch shipping options:", err);
      setShippingFailed(true);
      toast.show(
        explainError(err, "No se pudieron cargar las opciones de envío. Pulsa «Reintentar»."),
        "error",
      );
    } finally {
      if (revision === quoteRevision.current) setLoading(false);
    }
  }, [cartId, shippingKey, toast]);

  // Which ways the stores of this cart offer. Only a hint: if it cannot be asked, the address is
  // requested and the options are chosen in the next step, as before.
  const itemsKey = (cart?.items ?? []).map((item) => item.id).join();
  useEffect(() => {
    if (!cartId || !itemsKey) return;
    let active = true;
    void listShippingOptions(sdk.client, cartId)
      .then(({ shipping_options, required_seller_ids }) => {
        if (active) setChoices(receiveChoices(required_seller_ids, shipping_options));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [cartId, itemsKey]);

  const offered = optionsFor(receive, shippingOptions);
  const offeredKey = JSON.stringify(onlyChoices(offered));
  // Where a store has a single way that fits, it is already chosen.
  useEffect(() => {
    setSelectedShipping((current) => ({ ...current, ...JSON.parse(offeredKey) }));
  }, [offeredKey]);

  const fetchPaymentProviders = useCallback(async () => {
    if (!cart) return;
    const revision = ++providerRevision.current;

    try {
      setLoading(true);
      setPaymentFailed(false);
      setPaymentProviders([]);
      const { payment_providers } = await sdk.store.payment.listPaymentProviders({
        region_id: cart.region_id || "",
      });
      if (revision !== providerRevision.current) return;
      setPaymentProviders(payment_providers || []);
      // With a single method there is nothing to choose.
      setSelectedPaymentProvider((previous) =>
        payment_providers?.length === 1
          ? payment_providers[0].id
          : payment_providers?.some(({ id }) => id === previous)
            ? previous
            : null,
      );
    } catch (err) {
      if (revision !== providerRevision.current) return;
      console.error("Failed to fetch payment providers:", err);
      setPaymentFailed(true);
      toast.show(
        explainError(err, "No se pudieron cargar los métodos de pago. Pulsa «Reintentar»."),
        "error",
      );
    } finally {
      if (revision === providerRevision.current) setLoading(false);
    }
  }, [cart, toast]);

  useEffect(() => {
    if (currentStep === "shipping") {
      ++providerRevision.current;
      fetchShippingOptions();
    } else if (currentStep === "payment") {
      fetchPaymentProviders();
    }
  }, [currentStep, fetchShippingOptions, fetchPaymentProviders]);

  // A signed-in customer with an empty form starts from their main saved address (also after a
  // cart reload, which resets the form).
  useEffect(() => {
    const main = addressBook.addresses[0];
    if (!main) return;
    setShippingAddress((current) =>
      current.address.trim()
        ? current
        : { ...fieldsFromSaved(main), countryCode: main.country_code || current.countryCode },
    );
    setEmail((current) => current || customer?.email || "");
  }, [addressBook.addresses, customer?.email, cart]);

  const validation = deliveryErrors(
    email,
    shippingAddress,
    billingAddress,
    useSameForBilling,
    findMunicipality,
    pickup,
  );

  const handleDeliveryNext = async () => {
    if (submittingDelivery.current || loading) return;
    if (validation.first) {
      setDeliveryValidationAttempt((attempt) => attempt + 1);
      return;
    }

    if (!cart) return;

    submittingDelivery.current = true;
    try {
      setLoading(true);
      const shippingAddressData = {
        first_name: shippingAddress.firstName,
        last_name: shippingAddress.lastName,
        address_1: pickup ? PICKUP_ADDRESS : shippingAddress.address,
        city: pickup ? HAVANA_PROVINCE : shippingAddress.city,
        postal_code: shippingAddress.postalCode,
        country_code: shippingAddress.countryCode || HAVANA_COUNTRY_CODE,
        province: HAVANA_PROVINCE,
        phone: shippingAddress.phone,
        // The map point travels with the address: stores that price delivery by distance use it.
        metadata: { location: pickup ? null : (shippingAddress.location ?? null) },
      };

      const billingAddressData =
        useSameForBilling || pickup
          ? shippingAddressData
          : {
              first_name: billingAddress.firstName,
              last_name: billingAddress.lastName,
              address_1: billingAddress.address,
              city: billingAddress.city,
              postal_code: billingAddress.postalCode,
              country_code: billingAddress.countryCode || HAVANA_COUNTRY_CODE,
              province: HAVANA_PROVINCE,
              phone: billingAddress.phone,
            };

      await sdk.store.cart.update(cart.id, {
        email: email.trim(),
        shipping_address: shippingAddressData,
        billing_address: billingAddressData,
      });

      submittedPin.current = { cartId: cart.id, address: shippingAddress };
      if (canSaveAddress && saveAddress && !pickup) {
        // Best effort: a failure to save the address must not stop the purchase.
        await addressBook
          .save(shippingAddress, { isDefault: addressBook.addresses.length === 0 })
          .catch(() => undefined);
      }
      await refreshCart();
      ++quoteRevision.current;
      setShippingQuote(null);
      setCurrentStep("shipping");
    } catch (err) {
      console.error("Failed to update cart:", err);
      toast.show(
        explainError(
          err,
          "No se pudieron guardar los datos de entrega. Revisa la dirección e inténtalo de nuevo.",
        ),
        "error",
      );
    } finally {
      submittingDelivery.current = false;
      setLoading(false);
    }
  };

  const selectedPlan = shippingPlan(
    shippingQuote,
    shippingKey,
    shippingQuote?.revision ?? 0,
    selectedShipping,
  );
  const shippingComplete = selectedPlan !== null;

  const handleShippingNext = async () => {
    if (loading || submittingShipping.current) return;
    const plan = shippingPlan(shippingQuote, shippingKey, quoteRevision.current, selectedShipping);
    if (!cart || !plan) {
      toast.show("Selecciona una opción disponible para cada tienda", "error");
      return;
    }

    submittingShipping.current = true;
    try {
      setLoading(true);

      for (const option of plan) {
        await sdk.store.cart.addShippingMethod(cart.id, { option_id: option.id });
      }

      await refreshCart();
      setCurrentStep("payment");
    } catch (err) {
      console.error("Failed to add shipping method:", err);
      toast.show(
        explainError(
          err,
          "No se pudo guardar el envío. Vuelve a elegir una opción para cada tienda.",
        ),
        "error",
      );
    } finally {
      submittingShipping.current = false;
      setLoading(false);
    }
  };

  const placing = useRef(false);
  const handlePlaceOrder = async () => {
    if (placing.current || pendingOrders.isPlacing() || loading) return;
    const plan = shippingPlan(shippingQuote, shippingKey, quoteRevision.current, selectedShipping);
    if (!plan) {
      setCurrentStep("shipping");
      toast.show("Revisa las opciones de entrega antes de pagar.", "error");
      return;
    }
    if (
      !cart ||
      paymentFailed ||
      !selectedPaymentProvider ||
      !paymentProviders.some(({ id }) => id === selectedPaymentProvider)
    ) {
      toast.show("Selecciona un método de pago", "error");
      return;
    }

    placing.current = true;
    pendingOrders.setPlacing(true);
    let confirmed = false;
    let unconfirmed = false;
    try {
      setLoading(true);
      // An earlier attempt for this cart may have created the order without telling this device.
      unconfirmed = (await pendingOrders.read())?.cartId === cart.id;

      const sellerSnapshots = await snapshotCartBySeller(sdk.client, cart.id);
      const { cart: fresh } = await retrieveCart(sdk.client, cart.id).catch((cause) => {
        if (unconfirmed) throw new UnconfirmedOrderError();
        throw cause;
      });
      if (
        !fresh.completed_at &&
        (checkoutSnapshot(cart) !== checkoutSnapshot(fresh) ||
          !Number.isFinite(fresh.total) ||
          !Number.isFinite(fresh.shipping_total) ||
          !shippingMatches(plan, fresh.shipping_methods))
      ) {
        await refreshCart();
        setCurrentStep("delivery");
        toast.show(
          "El carrito ha cambiado. Revisa los productos, la dirección y el importe antes de pagar.",
          "error",
        );
        return;
      }
      await pendingOrders.save({ cartId: cart.id, customerId: customer?.id ?? null });
      const result = await placeOrder(
        {
          isCompleted: async () => Boolean(fresh.completed_at),
          pay: () =>
            sdk.store.payment.initiatePaymentSession(fresh, {
              provider_id: selectedPaymentProvider,
            }),
          complete: () => completeCart(sdk.client, cart.id),
        },
        unconfirmed || Boolean(fresh.completed_at),
      );
      if (!unconfirmed || result.type === "order_group") await pendingOrders.forget(cart.id);
      if (result.type !== "order_group") {
        toast.show(
          "No se hizo el pedido: el pago no se pudo autorizar. Elige otro método de pago o inténtalo de nuevo.",
          "error",
        );
        return;
      }

      confirmed = true;
      rememberPurchase(
        result.order_group.id,
        result.order_group.orders.length,
        customer?.id ?? null,
        result.order_group.orders,
        { total: Number(fresh.total), currency: fresh.currency_code, pickup },
      );
      rememberPurchaseCart(result.order_group.id, cart.id);
      await rememberOrderWhatsAppLinks(
        sdk.client,
        result.order_group.id,
        sellerSnapshots,
        result.order_group.orders,
      );
      router.replace({
        pathname: buyerPath("/marketplace-confirmation"),
        params: {
          groupId: result.order_group.id,
        },
      });
    } catch (err: any) {
      if (confirmed) {
        toast.show("Pedido confirmado. Puedes consultar los detalles en Mis pedidos.", "success");
        return;
      }
      console.error("Failed to complete order:", err);
      if (err instanceof UnconfirmedOrderError) {
        toast.show(
          "Se perdió la conexión y no sabemos si el pedido quedó registrado. Pulsa «Realizar pedido» de nuevo para comprobarlo: no se duplicará.",
          "error",
        );
        return;
      }
      // A first attempt that the server refused left no order behind.
      if (!unconfirmed) await pendingOrders.forget(cart.id);
      // A price may have changed (AG-225): the summary shows the new one before trying again.
      void refreshCart().catch(() => undefined);
      const lines = cart.items ?? [];
      const problem = isNetworkError(err)
        ? null
        : problemMessage(lines, cartProblems(lines, await readCartOffers(cart)));
      if (problem) {
        // The cart marks the product and lets it be taken out (AG-255).
        toast.show(`No se hizo el pedido. ${problem}`, "error");
        router.navigate(buyerHref("/(drawer)/(tabs)/(cart)"));
        return;
      }
      toast.show(orderErrorMessage(err), "error");
    } finally {
      pendingOrders.setPlacing(false);
      if (confirmed) {
        // Cleanup is independent of the order result. Never suggest repeating a successful purchase.
        await Promise.allSettled([clearCart(), forgetAgentCode()]);
      } else {
        placing.current = false;
      }
      setLoading(false);
    }
  };

  if (!cart?.items?.length) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: colors.background }]}>
        <Text style={[styles.errorText, { color: colors.text }]}>
          {loadingCart ? "Cargando carrito…" : "Agrega productos al carrito antes de continuar."}
        </Text>
        {!loadingCart ? (
          <Button
            title="Explorar catálogo"
            onPress={() => router.replace(buyerPath("/(drawer)/(tabs)/(home)"))}
          />
        ) : null}
      </View>
    );
  }

  const stepIndex = STEP_ORDER.indexOf(currentStep);
  const amounts = checkoutAmounts(
    cart,
    currentStep === "payment" && shippingComplete,
    currentStep === "delivery" ? [] : (selectedPlan?.map((option) => option.amount) ?? []),
  );
  const mobileSummary = isWideWeb ? null : (
    <CheckoutSummary cart={cart} amounts={amounts} compact />
  );

  return (
    <View
      style={[styles.container, isWideWeb && styles.wide, { backgroundColor: colors.background }]}
    >
      <View
        style={[
          styles.main,
          isWideWeb && [
            styles.mainWide,
            // The delivery step lays fields and map side by side: it gets more room.
            currentStep === "delivery" && styles.mainWideDelivery,
            { borderColor: colors.border },
          ],
        ]}
      >
        <View
          style={[styles.steps, { borderBottomColor: colors.border }]}
          accessibilityRole="progressbar"
          accessibilityLabel={`Paso ${stepIndex + 1} de 3: ${STEP_LABELS[currentStep]}`}
        >
          {STEP_ORDER.map((step, index) => {
            const current = step === currentStep,
              done = index < stepIndex;
            // High-contrast green completion chip in both shop themes.
            const completeBackground = colorScheme === "dark" ? "#164E36" : "#DCFCE7";
            const completeInk = colorScheme === "dark" ? "#DCFCE7" : "#14532D";
            const ink = current ? colors.onTint : done ? completeInk : colors.icon;
            return (
              <View
                // Android keeps square corners when the background appears later: a new view per state.
                key={`${step}-${current ? "current" : done ? "done" : "next"}`}
                style={[
                  styles.stage,
                  current && { backgroundColor: colors.tint },
                  done && { backgroundColor: completeBackground },
                ]}
              >
                {done ? (
                  <Icon name="check" size={16} color={ink} />
                ) : (
                  <Text style={[styles.number, { color: ink }]}>{index + 1}</Text>
                )}
                <Text style={[styles.stageLabel, { color: ink }]}>{STEP_LABELS[step]}</Text>
              </View>
            );
          })}
        </View>

        <View style={styles.content}>
          {currentStep === "delivery" && (
            <DeliveryStep
              summary={mobileSummary}
              validation={validation}
              validationAttempt={deliveryValidationAttempt}
              email={email}
              shippingAddress={shippingAddress}
              billingAddress={billingAddress}
              useSameForBilling={useSameForBilling}
              loading={loading}
              onEmailChange={setEmail}
              onShippingAddressChange={(field, value) =>
                setShippingAddress((prev) => ({ ...prev, [field]: value }))
              }
              onShippingLocationChange={(location) =>
                setShippingAddress((prev) => ({ ...prev, location }))
              }
              onBillingAddressChange={(field, value) =>
                setBillingAddress((prev) => ({ ...prev, [field]: value }))
              }
              onUseSameForBillingChange={setUseSameForBilling}
              onNext={handleDeliveryNext}
              savedAddresses={addressBook.addresses}
              onUseSavedAddress={(saved) =>
                setShippingAddress((current) => ({
                  ...fieldsFromSaved(saved),
                  countryCode: saved.country_code || current.countryCode,
                }))
              }
              canSaveAddress={canSaveAddress && !pickup}
              receive={receive}
              receiveChoices={choices}
              onReceiveChange={(next) => {
                setWanted(next);
                setSelectedShipping({});
              }}
              saveAddress={saveAddress}
              onSaveAddressChange={setSaveAddress}
            />
          )}

          {currentStep === "shipping" && (
            <ShippingStep
              summary={mobileSummary}
              pickup={pickup}
              shippingOptions={offered}
              selectedShipping={selectedShipping}
              shippingComplete={shippingComplete}
              currencyCode={cart.currency_code}
              loading={loading}
              onSelectOption={(sellerId, optionId) =>
                setSelectedShipping((current) => ({ ...current, [sellerId]: optionId }))
              }
              onBack={() => setCurrentStep("delivery")}
              onNext={handleShippingNext}
              failed={shippingFailed}
              onRetry={() => void fetchShippingOptions()}
            />
          )}

          {currentStep === "payment" && (
            <PaymentStep
              summary={mobileSummary}
              cart={cart}
              paymentProviders={paymentProviders}
              selectedPaymentProvider={selectedPaymentProvider}
              loading={loading}
              onSelectProvider={setSelectedPaymentProvider}
              onBack={() => setCurrentStep("shipping")}
              onPlaceOrder={handlePlaceOrder}
              failed={paymentFailed}
              onRetry={() => void fetchPaymentProviders()}
              onCartChanged={refreshCart}
            />
          )}
        </View>
      </View>
      {isWideWeb ? <CheckoutSummary cart={cart} amounts={amounts} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    gap: 16,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  steps: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stage: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 3,
    paddingVertical: 5,
    borderRadius: 12,
    flexDirection: "row",
    flexWrap: "wrap",
    alignContent: "center",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  stageLabel: { fontSize: 14, fontWeight: "600", textAlign: "center", flexShrink: 1 },
  number: { fontSize: 13, fontWeight: "700" },
  content: {
    flex: 1,
  },
  // Wide browsers: a centred form with the order next to it instead of a full-screen flow.
  wide: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "center",
    gap: 24,
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  main: { flex: 1, alignSelf: "stretch" },
  mainWide: { maxWidth: 680, borderWidth: 1, borderRadius: 16, overflow: "hidden" },
  mainWideDelivery: { maxWidth: 1120 },
  errorText: {
    fontSize: 16,
    textAlign: "center",
  },
});
