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
import { keepDeviceOrder } from "../lib/device-orders-store";
import {
  isPickupOption,
  onlyChoices,
  optionsFor,
  PICKUP_ADDRESS,
  receiveChoices,
  type Receive,
} from "../lib/pickup";
import { createStepHistory } from "../lib/step-history";
import { shippingPlan, shippingMatches } from "../lib/shipping-plan";
import { CheckoutSummary } from "../components/checkout/checkout-summary";
import type { DeliveryDraft, Wanted } from "../lib/delivery-draft";
import { deliveryDrafts } from "../lib/delivery-draft-store";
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
import { deliveryErrors } from "../lib/delivery-validation";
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
import { useFocusEffect, useNavigation, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Platform, StyleSheet, Text, View } from "react-native";

type CheckoutStep = "delivery" | "shipping" | "payment";

const EMPTY_SHIPPING_OPTIONS: ShippingOptions = {};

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
  const placing = useRef(false);
  // The Back of a browser and the one of Android go to the previous step, like «Atrás» on the
  // page, not out of the purchase (AG-304).
  const history = useRef<ReturnType<typeof createStepHistory> | null>(null);
  const goTo = useCallback((step: CheckoutStep) => {
    setCurrentStep(step);
    history.current?.goTo(STEP_ORDER.indexOf(step));
  }, []);
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const steps = createStepHistory(window, (index) => {
      // The order is on its way: what it is made of cannot be changed any more.
      if (placing.current) steps.goTo(STEP_ORDER.length - 1);
      else setCurrentStep(STEP_ORDER[index]);
    });
    history.current = steps;
    return () => {
      steps.stop();
      history.current = null;
    };
  }, []);
  const navigation = useNavigation();
  useFocusEffect(
    useCallback(() => {
      if (currentStep === "delivery") return;
      const previous = currentStep === "payment" ? "shipping" : "delivery";
      if (Platform.OS === "web")
        return navigation.addListener(
          "beforeRemove" as never,
          ((event: { data: { action: { type: string } }; preventDefault: () => void }) => {
            if (!["GO_BACK", "POP"].includes(event.data.action.type)) return;
            event.preventDefault();
            if (!placing.current) goTo(previous);
          }) as never,
        );
      const back = BackHandler.addEventListener("hardwareBackPress", () => {
        goTo(previous);
        return true;
      });
      return () => back.remove();
    }, [currentStep, goTo, navigation]),
  );
  const [loading, setLoading] = useState(false);
  // How the order is received is asked first: picking it up needs no address (AG-210).
  const [stores, setStores] = useState<{ id: string; name: string; choices: Receive[] }[]>([]);
  const [askingWays, setAskingWays] = useState(true);
  const [wanted, setWanted] = useState<Wanted>({ all: "delivery", byStore: {} });
  const receiving = useMemo(
    () =>
      stores.map((store) => {
        const way = wanted.byStore[store.id] ?? wanted.all;
        return {
          ...store,
          receive: store.choices.includes(way) ? way : store.choices[0],
        };
      }),
    [stores, wanted],
  );
  // Only when every store's order is picked up is there no address to ask for.
  const pickup = receiving.length > 0 && receiving.every((store) => store.receive === "pickup");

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
  const [note, setNote] = useState("");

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
  // The cart provider replaces the cart on updates; editing local form fields does not rebuild the quote key.
  const shippingKey = useMemo(
    () =>
      JSON.stringify([
        cartId,
        cart?.shipping_address?.address_1,
        cart?.shipping_address?.city,
        cart?.shipping_address?.postal_code,
        cart?.shipping_address?.country_code,
        validPoint((cart?.shipping_address?.metadata as { location?: unknown } | null)?.location),
        (cart?.items ?? []).map((item) => [item.id, item.quantity]),
      ]),
    [cart, cartId],
  );
  const shippingOptions =
    shippingQuote?.key === shippingKey ? shippingQuote.options : EMPTY_SHIPPING_OPTIONS;
  const [selectedShipping, setSelectedShipping] = useState<Record<string, string>>({});

  const [shippingFailed, setShippingFailed] = useState(false);

  // Payment step
  const providerRevision = useRef(0);
  const [paymentFailed, setPaymentFailed] = useState(false);
  const [paymentProviders, setPaymentProviders] = useState<HttpTypes.StorePaymentProvider[]>([]);
  const [selectedPaymentProvider, setSelectedPaymentProvider] = useState<string | null>(null);

  // What was written here and not sent yet: kept on the device, for this cart (AG-255).
  const draft = useRef<DeliveryDraft | null>(null);
  const [draftRead, setDraftRead] = useState(0);
  const edited = useRef(false);
  const edit = () => {
    edited.current = true;
  };
  useEffect(() => {
    edited.current = false;
    draft.current = null;
    if (!cartId) return;
    let active = true;
    void deliveryDrafts.read(cartId).then((found) => {
      if (!active || !found || edited.current) return;
      draft.current = found;
      setDraftRead((value) => value + 1);
    });
    return () => {
      active = false;
    };
  }, [cartId]);
  useEffect(() => {
    if (!edited.current || !cartId) return;
    const next = { cartId, email, address: shippingAddress, wanted, note };
    draft.current = next;
    const timer = setTimeout(() => void deliveryDrafts.save(next), 400);
    return () => clearTimeout(timer);
  }, [cartId, email, shippingAddress, wanted, note]);

  // Leaving right after typing must not lose the last words; after buying there is nothing to keep.
  useEffect(
    () => () => {
      if (edited.current && draft.current) void deliveryDrafts.save(draft.current);
    },
    [],
  );

  // Sync form state with cart values (handles both prepopulation and reset)
  useEffect(() => {
    if (cart && draft.current?.cartId === cart.id) {
      setEmail(draft.current.email);
      setShippingAddress(draft.current.address);
      setWanted(draft.current.wanted);
      setNote(draft.current.note);
      return;
    }
    // Populate form with existing cart data or reset to empty values
    setEmail(cart?.email || "");
    setNote(typeof cart?.metadata?.delivery_note === "string" ? cart.metadata.delivery_note : "");
    const pickedUp = cart?.shipping_address?.address_1 === PICKUP_ADDRESS;
    if (pickedUp) setWanted({ all: "pickup", byStore: {} });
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

    // Reset selections when cart is null
    if (!cart) {
      setSelectedShipping({});
      setSelectedPaymentProvider(null);
      goTo("delivery");
    }
  }, [cart, draftRead, goTo]);

  // Runs again after a cart reload, which resets the form, so the customer's name stays.
  useEffect(() => {
    if (!customer) return;
    setEmail((current) => current || customer.email);
    setShippingAddress((current) => ({
      ...current,
      firstName: current.firstName || customer.first_name || "",
      lastName: current.lastName || customer.last_name || "",
    }));
  }, [customer, cart, draftRead]);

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
  const itemsKey = useMemo(() => (cart?.items ?? []).map((item) => item.id).join(), [cart?.items]);
  useEffect(() => {
    if (!cartId || !itemsKey) return;
    let active = true;
    void listShippingOptions(sdk.client, cartId)
      .then(({ shipping_options, required_seller_ids }) => {
        if (!active) return;
        setStores(
          Object.entries(receiveChoices(required_seller_ids, shipping_options)).map(
            ([id, choices]) => ({
              id,
              choices,
              name: shipping_options[id]?.[0]?.seller?.name ?? "Tienda",
            }),
          ),
        );
      })
      .catch(() => undefined)
      .finally(() => active && setAskingWays(false));
    return () => {
      active = false;
    };
  }, [cartId, itemsKey]);

  const offered = useMemo(
    () =>
      optionsFor(
        Object.fromEntries(receiving.map(({ id, receive }) => [id, receive])),
        shippingOptions,
      ),
    [receiving, shippingOptions],
  );
  const offeredKey = useMemo(() => JSON.stringify(onlyChoices(offered)), [offered]);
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
  }, [addressBook.addresses, customer?.email, cart, draftRead]);

  const validation = deliveryErrors(email, shippingAddress, findMunicipality, pickup);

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

      await sdk.store.cart.update(cart.id, {
        email: email.trim(),
        shipping_address: shippingAddressData,
        billing_address: shippingAddressData,
        // It goes with the cart to each store's order; «» takes out one written before.
        metadata: { delivery_note: note.trim() },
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
      goTo("shipping");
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

  // Only the display projection is memoized; submit handlers still validate the live revision.
  const selectedPlan = useMemo(
    () => shippingPlan(shippingQuote, shippingKey, shippingQuote?.revision ?? 0, selectedShipping),
    [shippingQuote, shippingKey, selectedShipping],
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
      goTo("payment");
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

  const handlePlaceOrder = async () => {
    if (placing.current || pendingOrders.isPlacing() || loading) return;
    const plan = shippingPlan(shippingQuote, shippingKey, quoteRevision.current, selectedShipping);
    if (!plan) {
      goTo("shipping");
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
        goTo("delivery");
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
      edited.current = false;
      const bought = {
        total: Number(fresh.total),
        currency: fresh.currency_code,
        pickup,
        email: fresh.email ?? null,
        pickups: Object.entries(offered).flatMap(([sellerId, options]) =>
          options.some(
            (option) => option.id === selectedShipping[sellerId] && isPickupOption(option),
          )
            ? [sellerId]
            : [],
        ),
      };
      rememberPurchase(
        result.order_group.id,
        result.order_group.orders.length,
        customer?.id ?? null,
        result.order_group.orders,
        bought,
      );
      // Without an account this device is the only place where the purchase can be found again.
      if (!customer) void keepDeviceOrder(result.order_group, bought);
      rememberPurchaseCart(result.order_group.id, cart.id);
      await rememberOrderWhatsAppLinks(
        sdk.client,
        result.order_group.id,
        sellerSnapshots,
        result.order_group.orders,
      );
      await history.current?.leave();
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
        await history.current?.leave();
        router.navigate(buyerHref("/carrito"));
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
      <View style={[styles.main, isWideWeb && [styles.mainWide, { borderColor: colors.border }]]}>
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
              loading={loading}
              onEmailChange={(value) => {
                edit();
                setEmail(value);
              }}
              onShippingAddressChange={(field, value) => {
                edit();
                setShippingAddress((prev) => ({ ...prev, [field]: value }));
              }}
              onShippingLocationChange={(location) => {
                edit();
                setShippingAddress((prev) => ({ ...prev, location }));
              }}
              onNext={handleDeliveryNext}
              savedAddresses={addressBook.addresses}
              onUseSavedAddress={(saved) => {
                edit();
                setShippingAddress((current) => ({
                  ...fieldsFromSaved(saved),
                  countryCode: saved.country_code || current.countryCode,
                }));
              }}
              canSaveAddress={canSaveAddress && !pickup}
              stores={receiving}
              askingWays={askingWays}
              onReceiveChange={(storeId, way) => {
                edit();
                setWanted((current) => ({
                  ...current,
                  byStore: { ...current.byStore, [storeId]: way },
                }));
                setSelectedShipping({});
              }}
              note={note}
              onNoteChange={(value) => {
                edit();
                setNote(value);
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
              onBack={() => goTo("delivery")}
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
              onBack={() => goTo("shipping")}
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
    gap: 24,
    // Aligned with the heading of the page.
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
  },
  main: { flex: 1, alignSelf: "stretch" },
  mainWide: { borderWidth: 1, borderRadius: 16, overflow: "hidden" },
  errorText: {
    fontSize: 16,
    textAlign: "center",
  },
});
