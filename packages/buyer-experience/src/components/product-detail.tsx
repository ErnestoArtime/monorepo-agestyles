import { explainError, isStockError } from "@agestyles/api-client/error-cause";
import { addErrorMessage, unitsLeft } from "../lib/cart-error";
import { cardQuantity } from "../lib/card-quantity";
import { initialSelection, soldOutValues } from "../lib/initial-variant";
import { listStoreOffers, type StoreOffer } from "@agestyles/api-client/store";
import { ProductImageSlider } from "./product-image-slider";
import { ProductSkeleton } from "./product-skeleton";
import { FavoriteButton } from "./favorite-button";
import { ShareButton } from "./share-button";
import {
  useToast,
  ConfirmDialog,
  BottomSheet,
  Button,
  PillGroup,
  PriceNow,
  StatusBadge,
  Stepper,
  useUiTheme,
  useReducedMotion,
} from "@agestyles/ui-native";
import { RateInfo } from "./rate-info";
import { WebFooter } from "./web-footer";
import { FollowStoreButton } from "./follow-store-button";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GoneProduct, ProductExtras, StoreLink } from "./product-extras";
import { ProductReviews, RatingSummary } from "./reviews";
import { useReviews } from "../hooks/use-reviews";
import { CONTENT_MAX, useResponsive } from "../hooks/use-responsive";
import { useCart } from "../context/cart-context";
import { useRegion } from "../context/region-context";
import { useCurrency } from "../hooks/use-currency";
import {
  listOfferDiscounts,
  offeredPrice,
  saleNote,
  type OfferDiscount,
} from "@agestyles/api-client/offer-discounts";
import { useRestockAlert } from "../hooks/use-restock-alert";
import { StoreClosedNotice } from "./store-closed-notice";
import { PurchaseFacts } from "./purchase-facts";
import { SizeGuideLink } from "./size-guide";
import { similarHref } from "../lib/similar-products";
import {
  colorPhotoIndex,
  getProductPage,
  guideFor,
  type ProductPage,
} from "@agestyles/api-client/product-page";
import { useStoreDirectory } from "../hooks/use-store-directory";
import { Colors } from "../constants/theme";
import { inSizeOrder } from "../lib/card-variant-labels";
import { RESTOCK_COPY } from "@agestyles/api-client/restock-alerts";
import { productLink } from "@agestyles/api-client/share-links";
import { buildCatalogOrderUrl } from "@agestyles/api-client/sales-mode";
import { formatPrice } from "../lib/format-price";
import { sdk, buyerHref, buyerPath } from "../config";
import { rateSourceLine } from "@agestyles/api-client/exchange-rate";
import { listProductOffers } from "@agestyles/api-client/offers";
import { gaEvent } from "../lib/google-analytics";
import { trackProductEvent } from "../lib/product-events";
import { Icon } from "@agestyles/icons";
import type { HttpTypes } from "@medusajs/types";
import { useRouter, type Href } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

type Offer = Awaited<ReturnType<typeof listProductOffers>>["offers"][number];

/**
 * Product detail shared by the catalog's bottom sheet and the product route
 * (shared links). Layout follows the reference POS: gallery, name and price on
 * one line, options as pills, sellers, then quantity and «Agregar al carrito».
 */
export function ProductDetail(
  props:
    | {
        productId: string;
        layout: "screen";
        initialVariantId?: string;
        onTitle?: (title: string) => void;
      }
    | {
        productId: string | null;
        layout: "sheet";
        initialOfferId?: string;
        initialVariantId?: string;
        onClose: () => void;
      },
) {
  const { color, scheme } = useUiTheme();
  // The same page colour as the lists.
  const canvas = Colors[scheme].background;
  const reduced = useReducedMotion();
  const router = useRouter();
  const { cart, addToCart } = useCart();
  const { selectedRegion } = useRegion();
  const money = useCurrency();
  const { bottom } = useSafeAreaInsets();
  const [previewId, setPreviewId] = useState<string | null>(null);
  const productId = props.productId;
  const reviews = useReviews("product", productId);
  const initialVariantId = props.initialVariantId;
  const initialOfferId = props.layout === "sheet" ? props.initialOfferId : undefined;
  const { isWideWeb } = useResponsive();
  // A wide browser shows the product page in two columns, like a web shop, and the
  // catalog's quick view as a centred dialog instead of the phone's bottom sheet.
  const wide = props.layout === "screen" && isWideWeb;
  const dialog = props.layout === "sheet" && isWideWeb;
  // The quick view closes before opening a store's page.
  const closeSheet = props.layout === "sheet" ? props.onClose : undefined;

  const [product, setProduct] = useState<HttpTypes.StoreProduct | null>(null);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [offers, setOffers] = useState<Offer[]>([]);
  /** Every variant's offers: what is sold out and from what price, before choosing. */
  const [allOffers, setAllOffers] = useState<StoreOffer[] | null>(null);
  /** The buyer pressed «Agregar» without choosing: the missing options are pointed at. */
  const [missing, setMissing] = useState(false);
  // Until the stores' offers arrive the availability is unknown, not «Agotado».
  const [offersFailed, setOffersFailed] = useState(false);
  const [offersLoading, setOffersLoading] = useState(true);
  const [offerId, setOfferId] = useState<string>();
  const [wanted, setQuantity] = useState(1);
  /** Reads the offers again after the store turned out to have fewer units than shown. */
  const [offersRevision, refreshOffers] = useState(0);
  /** Sales and quantity prices of the product's offers (AG-225). */
  const [discounts, setDiscounts] = useState<ReadonlyMap<string, OfferDiscount>>(new Map());
  /** Photo of each colour, measures and how each store delivers and charges (AG-256). */
  const [page, setPage] = useState<{ id: string; found: ProductPage | null }>();
  const [loading, setLoading] = useState(true);
  const [purchaseError, setPurchaseError] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  // The shared toast (bottom of the screen, above the tab bar), like every other action.
  const globalToast = useToast();
  /** (product, seller) pairs already reported as views in this mount. */
  const viewedSellers = useRef(new Set<string>());

  const fetchProduct = useCallback(async () => {
    if (!productId || !selectedRegion) return;
    try {
      setLoading(true);
      setError(null);
      setQuantity(1);
      const [{ product: fetched }, available] = await Promise.all([
        sdk.store.product.retrieve(productId, {
          fields: "*variants.calculated_price,+variants.inventory_quantity,*categories",
          region_id: selectedRegion.id,
        }),
        listStoreOffers(sdk.client, { productId, regionId: selectedRegion.id })
          .then((result) => result.offers)
          .catch(() => null),
      ]);
      setProduct(fetched);
      setAllOffers(available);
      setMissing(false);
      setSelectedOptions(initialSelection(fetched.variants, available, initialVariantId));
    } catch (cause) {
      const notFound = (cause as { status?: number } | null)?.status === 404;
      setGone(notFound);
      setError(
        notFound
          ? "Este producto ya no está disponible."
          : explainError(cause, "No se pudo cargar el producto. Inténtalo de nuevo."),
      );
    } finally {
      setLoading(false);
    }
  }, [productId, selectedRegion, initialVariantId]);

  useEffect(() => {
    void fetchProduct();
  }, [fetchProduct]);

  // After the product itself: the page is already useful without it.
  const loadedId = product?.id;
  useEffect(() => {
    if (!loadedId) return;
    let active = true;
    void getProductPage(sdk.client, loadedId).then((found) => {
      if (active) setPage({ id: loadedId, found });
    });
    return () => {
      active = false;
    };
  }, [loadedId]);
  const details = page && page.id === productId ? page.found : null;

  const onTitle = props.layout === "screen" ? props.onTitle : undefined;
  useEffect(() => {
    if (product?.title) onTitle?.(product.title);
  }, [onTitle, product?.title]);

  const selectedVariant = useMemo(() => {
    if (
      !product?.variants ||
      !product.options ||
      Object.keys(selectedOptions).length !== product.options.length
    ) {
      return undefined;
    }
    return product.variants.find((variant) =>
      variant.options?.every((value) => value.value === selectedOptions[value.option_id!]),
    );
  }, [product, selectedOptions]);

  const variantId = selectedVariant?.id;
  const regionId = selectedRegion?.id;
  useEffect(() => {
    setOffers([]);
    setOfferId(variantId === initialVariantId ? initialOfferId : undefined);
    setOffersFailed(false);
    setOffersLoading(true);
    if (!variantId || !regionId) {
      // No complete variant chosen yet: nothing to look up.
      if (product) setOffersLoading(false);
      return;
    }
    let active = true;
    listProductOffers(sdk.client, { variantId, regionId })
      .then(({ offers: list }) => {
        if (active)
          setOffers(list.filter((offer) => offer.available_quantity !== 0 && offer.price));
      })
      .catch((cause) => {
        if (active) setOffersFailed(true);
        if (active)
          globalToast.show(
            explainError(cause, "No se pudo comprobar qué tiendas lo venden. Inténtalo de nuevo."),
            "error",
          );
      })
      .finally(() => {
        if (active) setOffersLoading(false);
      });
    return () => {
      active = false;
    };
  }, [product, regionId, variantId, initialVariantId, initialOfferId, globalToast, offersRevision]);

  useEffect(() => {
    setDiscounts(new Map());
    if (!productId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    listOfferDiscounts(sdk.client, { productId })
      .then((found) => {
        if (!active) return;
        setDiscounts(found.discounts);
        // A page left open goes back to the normal price when the sale ends.
        if (found.endsInMs < 86_400_000)
          timer = setTimeout(() => refreshOffers((value) => value + 1), found.endsInMs + 1000);
      })
      // Without them the price is still right, only without its explanation.
      .catch(() => undefined);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [productId, offersRevision]);

  // Anonymous view, once per seller that offers this product (AG-59): each
  // store's traffic is its own. Fires when the offers arrive, not on every
  // variant change — the ref keeps a pair from being reported twice.
  useEffect(() => {
    if (!product || !offers.length) return;
    for (const offer of offers) {
      const key = `${product.id}:${offer.seller.id}`;
      if (viewedSellers.current.has(key)) continue;
      viewedSellers.current.add(key);
      void trackProductEvent({
        product_id: product.id,
        seller_id: offer.seller.id,
        type: "product_view",
      });
    }
    // Google Analytics gets the same view once, only when it is loaded.
    gaEvent("view_item", {
      currency: offers[0]?.price?.currency_code,
      value: offers[0]?.price?.amount,
      items: [{ item_id: product.id, item_name: product.title }],
    });
  }, [product, offers]);

  const selectedOffer =
    offers.find((offer) => offer.id === offerId && offer.variant?.id === variantId) ??
    offers.find((offer) => offer.variant?.id === variantId);
  const showOptions = !!product?.options?.some((option) => (option.values?.length ?? 0) > 1);
  const images = useMemo(() => {
    const list = product?.images?.map((image) => image.url).filter(Boolean) ?? [];
    return list.length ? list : product?.thumbnail ? [product.thumbnail] : [];
  }, [product]);
  const colorPhoto = colorPhotoIndex(images, details?.color_photos, Object.values(selectedOptions));
  const pendingOptions = (product?.options ?? []).filter(
    (option) => (option.values?.length ?? 0) > 1 && !selectedOptions[option.id!],
  );
  const choosing = pendingOptions.length > 0;
  // Until the size is chosen, the lowest price among what can be bought.
  const priced = choosing
    ? (allOffers ?? [])
        .filter(
          (offer) =>
            offer.in_stock !== false && offer.inventory_quantity !== 0 && offer.calculated_price,
        )
        .sort(
          (a, b) => a.calculated_price!.calculated_amount - b.calculated_price!.calculated_amount,
        )
    : [];
  const inStock = !!selectedOffer;
  const soldOut = (optionId: string) =>
    soldOutValues(product?.variants, allOffers, optionId, selectedOptions);
  const restock = useRestockAlert(
    productId,
    variantId,
    Boolean(product && variantId && !loading && !offersLoading && !offersFailed && !inStock),
  );
  // Before choosing the size, the store is already known when only one sells it.
  const sellers = new Map((allOffers ?? []).map((offer) => [offer.seller_id, offer.seller]));
  const soldBy = selectedOffer?.seller ?? (sellers.size === 1 ? [...sellers.values()][0] : null);
  const storeDetails = details?.stores.find((store) => store.seller_id === soldBy?.id);
  const directory = useStoreDirectory();
  const closed = Boolean(directory.get(soldBy?.id ?? "")?.closure);
  const categoryIds = (product?.categories ?? []).map((category) => category.id);
  const similar = restock.refused && categoryIds.length > 0;
  // A store that only shows its catalog takes orders by WhatsApp instead of the cart (AG-80).
  const orderStore = directory.get(selectedOffer?.seller.id ?? "");
  const byWhatsapp = orderStore?.sales_mode === "catalog_whatsapp";
  const inCart =
    byWhatsapp || !selectedOffer
      ? 0
      : cardQuantity(cart?.items, productId ?? "", selectedOffer.id).quantity;
  const units = unitsLeft(selectedOffer?.available_quantity, inCart);
  const allInCart = units.max === 0;
  const quantity = Math.max(1, Math.min(wanted, units.max ?? wanted));
  const from = priced[0];
  const range =
    priced.length > 1 &&
    priced[priced.length - 1].calculated_price!.calculated_amount !==
      from.calculated_price!.calculated_amount;
  // Units already in the cart count too: the cart adds them up to choose the quantity price.
  const discount = discounts.get(from?.id ?? selectedOffer?.id ?? "");
  const offered = discount ? offeredPrice(discount, from ? 1 : inCart + quantity) : null;
  const price =
    offered?.amount ??
    (from ? from.calculated_price!.calculated_amount : selectedOffer?.price?.amount);
  const currency =
    from?.calculated_price?.currency_code ??
    selectedOffer?.price?.currency_code ??
    selectedRegion?.currency_code;
  const priceLines =
    (currency ?? "").toLowerCase() === "usd"
      ? money.lines(
          price,
          from?.seller_id ?? selectedOffer?.seller.id,
          from?.id ?? selectedOffer?.id,
          offered?.before != null,
        )
      : null;
  const previous =
    offered?.before == null
      ? null
      : (((currency ?? "").toLowerCase() === "usd"
          ? money.lines(
              offered.before,
              from?.seller_id ?? selectedOffer?.seller.id,
              from?.id ?? selectedOffer?.id,
            )?.primary
          : null) ?? formatPrice(offered.before, currency));
  const priceText = priceLines?.primary ?? formatPrice(price, currency);
  const reducedNote =
    offered?.before == null
      ? null
      : offered.reason === "sale"
        ? saleNote(offered.before, offered.amount, offered.ends_at)
        : "Precio por cantidad";
  // Only the quantities that improve on what one unit costs now.
  const oneUnit = discount ? offeredPrice(discount, 1).amount : 0;
  const tiers = from ? [] : (discount?.tiers ?? []).filter((tier) => tier.amount < oneUnit);
  const platformRate = money.rates?.platform ?? null;
  const priceSeller = from?.seller_id ?? selectedOffer?.seller.id;
  const ownRate = priceSeller ? money.rates?.stores[priceSeller] : undefined;
  const cup = priceLines?.secondary ?? null;
  const cupSource = !cup
    ? null
    : !priceLines?.appliedRate
      ? "Precio en CUP fijado por la tienda"
      : ownRate && ownRate.basis !== "platform"
        ? "Tasa de la tienda"
        : platformRate
          ? rateSourceLine({ base_currency: "usd", currency_code: "cup", ...platformRate })
          : null;
  const whatsappUrl =
    byWhatsapp && product && selectedOffer
      ? buildCatalogOrderUrl({
          phone: orderStore?.whatsapp,
          storeName: selectedOffer.seller.name,
          productTitle: product.title ?? "",
          variant: showOptions ? Object.values(selectedOptions).join(" / ") : null,
          quantity,
          unitPrice: price,
          currencyCode: selectedOffer.price?.currency_code ?? currency,
          productUrl: productLink(product),
        })
      : null;

  async function add() {
    if (choosing) {
      setMissing(true);
      return;
    }
    if (!selectedOffer) {
      globalToast.show(
        showOptions
          ? "Elige una opción disponible antes de agregarlo al carrito."
          : "Ninguna tienda tiene unidades de este producto ahora mismo.",
        "error",
      );
      return;
    }
    // The click itself is the event (AG-59), whether or not the cart accepts it.
    void trackProductEvent({
      product_id: product?.id ?? productId,
      seller_id: selectedOffer.seller.id,
      type: "add_to_cart_click",
    });
    gaEvent("add_to_cart", {
      currency: selectedOffer.price?.currency_code ?? currency,
      value: (selectedOffer.price?.amount ?? 0) * quantity,
      items: [
        {
          item_id: product?.id ?? productId,
          item_name: product?.title,
          price: selectedOffer.price?.amount,
          quantity,
        },
      ],
    });
    try {
      setAdding(true);
      await addToCart(selectedOffer.id, quantity);
      if (props.layout === "sheet") props.onClose();
    } catch (err) {
      if (isStockError(err)) refreshOffers((revision) => revision + 1);
      if (props.layout === "sheet") setPurchaseError(addErrorMessage(err, quantity));
    } finally {
      setAdding(false);
    }
  }

  const body = loading ? (
    <ProductSkeleton />
  ) : gone && props.layout === "screen" ? (
    <GoneProduct onPreview={setPreviewId} />
  ) : error || !product ? (
    <View style={styles.center}>
      <Text style={[styles.error, { color: color.text }]}>{error ?? "Producto no encontrado"}</Text>
      {gone ? null : (
        <Button title="Reintentar" variant="secondary" onPress={() => void fetchProduct()} />
      )}
    </View>
  ) : null;

  const gallery = (
    <View style={[styles.gallery, { backgroundColor: color.placeholder }]}>
      <ProductImageSlider
        images={images}
        square={wide || dialog}
        thumbnails={wide || dialog}
        focus={colorPhoto}
      />
    </View>
  );

  const storeRow = soldBy ? (
    <View style={[styles.soldByRow, { borderColor: color.border, backgroundColor: color.surface }]}>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={[styles.soldBy, { color: color.muted }]}>Vendido por</Text>
        <StoreLink seller={soldBy} onBeforeOpen={closeSheet} inline fromQuickView={!!closeSheet} />
      </View>
      <FollowStoreButton store={soldBy} />
    </View>
  ) : null;
  const facts = storeDetails ? <PurchaseFacts store={storeDetails} /> : null;
  const optionHeading = (option: { title?: string | null }, note = "") => {
    const guide = guideFor(storeDetails?.size_guides, option.title);
    return (
      <View style={styles.optionHeading}>
        <Text
          accessibilityLiveRegion="polite"
          style={[
            styles.groupTitle,
            styles.optionTitle,
            { color: missing && note ? color.error : color.text },
          ]}
        >
          {option.title}
          {note}
        </Text>
        {guide ? <SizeGuideLink guide={guide} /> : null}
      </View>
    );
  };
  const brand = details?.brand;
  const info = product ? (
    <>
      <View style={styles.titleRow}>
        {brand ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`Marca ${brand}. Ver sus productos`}
            hitSlop={10}
            onPress={() => {
              closeSheet?.();
              router.push(
                buyerHref({
                  pathname: "/(drawer)/(tabs)/(home)",
                  params: { filtro: "todos", marca: brand },
                }),
              );
            }}
            style={styles.brand}
          >
            <Text style={[styles.brandText, { color: color.action }]}>{brand}</Text>
          </Pressable>
        ) : null}
        <View style={styles.heading}>
          <Text style={[styles.title, (wide || dialog) && styles.titleWide, { color: color.text }]}>
            {product.title}
          </Text>
          <FavoriteButton product={product} />
          <ShareButton
            product={product}
            price={price === undefined ? undefined : formatPrice(price, currency)}
            variant="button"
          />
        </View>
        {reviews.data?.summary ? <RatingSummary rating={reviews.data.summary} /> : null}
        <View style={styles.priceBlock}>
          {offersLoading ? (
            <View style={[styles.priceSkeleton, { backgroundColor: color.placeholder }]} />
          ) : price === undefined ? null : (
            <>
              {range ? <Text style={[styles.from, { color: color.text }]}>desde</Text> : null}
              {previous && previous !== priceText ? (
                <PriceNow price={priceText} previousPrice={previous} style={styles.price} />
              ) : (
                <Text style={[styles.price, { color: color.text }]}>{priceText}</Text>
              )}
            </>
          )}
          {cup && cupSource ? (
            <RateInfo text={cupSource} rate={priceLines?.appliedRate}>
              <Text style={[styles.cup, { color: color.muted }]}>{cup}</Text>
            </RateInfo>
          ) : cup ? (
            <Text style={[styles.cup, { color: color.muted }]}>{cup}</Text>
          ) : null}
        </View>
        {reducedNote && !offersLoading ? (
          <Text accessibilityLiveRegion="polite" style={[styles.units, { color: color.error }]}>
            {reducedNote}
          </Text>
        ) : null}
        {offersLoading
          ? null
          : tiers.map((tier) => (
              <Text key={tier.min_quantity} style={[styles.tier, { color: color.text }]}>
                {`Desde ${tier.min_quantity} unidades, ${formatPrice(tier.amount, currency)} cada una`}
              </Text>
            ))}
      </View>
      {offersLoading ? (
        <View style={[styles.badgeSkeleton, { backgroundColor: color.placeholder }]} />
      ) : offersFailed ? (
        <StatusBadge label="Disponibilidad sin confirmar" tone="warning" icon="alert" />
      ) : choosing ? null : !inStock ? (
        <StatusBadge label="Agotado" tone="error" icon="alert" />
      ) : units.note ? null : (
        // With few units left, the note next to the quantity says how many.
        <StatusBadge label="Disponible" tone="success" icon="check" />
      )}
      {showOptions
        ? product.options?.map((option) => {
            const unavailable = soldOut(option.id!);
            return (
              <View key={option.id} style={styles.group}>
                {optionHeading(
                  option,
                  pendingOptions.includes(option) ? " · Elige una opción" : "",
                )}
                <PillGroup
                  accessibilityLabel={option.title ?? "Opción"}
                  value={selectedOptions[option.id!]}
                  onChange={(value) =>
                    setSelectedOptions((current) => ({ ...current, [option.id!]: value }))
                  }
                  options={inSizeOrder(option.values ?? [], (value) => value.value ?? "").map(
                    (value) => ({
                      value: value.value!,
                      label: value.value!,
                      soldOut: unavailable.has(value.value!),
                    }),
                  )}
                />
              </View>
            );
          })
        : // A single size is not chosen, but the buyer has to know which one it is.
          product.options
            ?.filter((option) => /^talla/i.test(option.title ?? "") && option.values?.length === 1)
            .map((option) => (
              <View key={option.id}>
                {optionHeading({ title: option.title }, `: ${option.values![0]!.value}`)}
              </View>
            ))}
      {details?.measures ? (
        <Text style={[styles.measures, { color: color.text }]}>
          <Text style={styles.groupTitle}>Medidas: </Text>
          {details.measures}
        </Text>
      ) : null}
      {offers.length > 1 ? (
        <View style={styles.group}>
          {/* Each store in the list, and below it a link to the chosen one's page. */}
          <Text style={[styles.groupTitle, { color: color.text }]}>Elige una tienda</Text>
          {offers.map((offer) => {
            const selected = selectedOffer?.id === offer.id;
            return (
              <Pressable
                key={offer.id}
                onPress={() => setOfferId(offer.id)}
                accessibilityRole="radio"
                aria-checked={selected}
                accessibilityState={{ checked: selected }}
                style={[
                  styles.seller,
                  {
                    borderColor: selected ? color.action : color.border,
                    backgroundColor: selected ? color.action : color.surface,
                  },
                ]}
              >
                <Icon
                  name={selected ? "check" : "store"}
                  size={17}
                  color={selected ? color.onAction : color.muted}
                />
                <Text
                  style={[styles.sellerName, { color: selected ? color.onAction : color.text }]}
                >
                  {offer.seller.name}
                </Text>
                <Text
                  style={[styles.sellerPrice, { color: selected ? color.onAction : color.text }]}
                >
                  {formatPrice(offer.price?.amount, offer.price?.currency_code ?? currency)}
                </Text>
              </Pressable>
            );
          })}
          {storeRow}
        </View>
      ) : (
        storeRow
      )}
      {choosing && sellers.size > 1 ? (
        <Text style={[styles.restock, { color: color.muted }]}>
          Lo venden {sellers.size} tiendas. Al elegir verás cuáles y cómo lo entregan.
        </Text>
      ) : null}
      {facts}
      {/* After the choices: a long text pushed color and size out of sight (AG-203). */}
      {product.description ? (
        <Text style={[styles.description, { color: color.muted }]}>{product.description}</Text>
      ) : null}
    </>
  ) : null;

  const content = body ?? (
    <View style={styles.body}>
      {gallery}
      {info}
    </View>
  );

  const purchaseBar =
    product && !loading && !error ? (
      // The note sits next to the quantity it limits: in the page it could stay hidden below the bar.
      <View style={styles.purchase}>
        {units.note && !offersLoading ? (
          <Text accessibilityLiveRegion="polite" style={[styles.units, { color: color.warning }]}>
            {units.note}
          </Text>
        ) : null}
        {restock.offered && !offersLoading ? (
          <Text accessibilityLiveRegion="polite" style={[styles.restock, { color: color.muted }]}>
            {restock.isWaiting
              ? "Recibirás un aviso en cuanto vuelva a estar disponible."
              : "Ahora está agotado. Te avisamos en cuanto vuelva."}
          </Text>
        ) : null}
        {closed && soldBy ? <StoreClosedNotice sellerId={soldBy.id} /> : null}
        <View style={styles.purchaseRow}>
          {restock.offered || similar || offersFailed || closed ? null : (
            <Stepper
              value={quantity}
              onChange={setQuantity}
              min={1}
              max={units.max === undefined ? undefined : Math.max(1, units.max)}
            />
          )}
          {offersFailed ? (
            <Button
              title="Volver a consultar disponibilidad"
              onPress={() => refreshOffers((value) => value + 1)}
              style={styles.addButton}
            />
          ) : restock.offered ? (
            <Button
              title={
                restock.isWaiting ? `${RESTOCK_COPY.waiting} · Quitar aviso` : RESTOCK_COPY.ask
              }
              icon={restock.isWaiting ? "check" : "bell"}
              variant={restock.isWaiting ? "secondary" : "primary"}
              onPress={() => void restock.toggle(closeSheet)}
              loading={restock.busy}
              style={styles.addButton}
            />
          ) : similar ? (
            <Button
              title="Agotado · Ver parecidos"
              variant="secondary"
              onPress={() => {
                closeSheet?.();
                router.navigate(similarHref(categoryIds));
              }}
              style={styles.addButton}
            />
          ) : closed ? null : byWhatsapp ? (
            <Button
              title={whatsappUrl ? "Pedir por WhatsApp" : "Esta tienda no tiene WhatsApp"}
              onPress={() => whatsappUrl && void Linking.openURL(whatsappUrl)}
              disabled={offersLoading || !inStock || !whatsappUrl}
              style={styles.addButton}
            />
          ) : (
            <Button
              title={
                offersLoading
                  ? "Comprobando…"
                  : choosing
                    ? `Elige ${pendingOptions.map((option) => (option.title ?? "opción").toLocaleLowerCase("es")).join(" y ")}`
                    : !inStock
                      ? "Agotado"
                      : allInCart
                        ? "Ya en tu carrito"
                        : "Agregar al carrito"
              }
              onPress={() => void add()}
              loading={adding}
              disabled={offersLoading || (!choosing && (!inStock || allInCart))}
              style={styles.addButton}
            />
          )}
        </View>
      </View>
    ) : null;

  const storeSeller = selectedOffer?.seller ?? offers[0]?.seller ?? soldBy ?? null;
  const preview = previewId ? (
    <ProductDetail layout="sheet" productId={previewId} onClose={() => setPreviewId(null)} />
  ) : null;
  const extras =
    props.layout === "screen" && product && !loading && !error ? (
      <>
        <ProductReviews reviews={reviews} />
        <ProductExtras
          onPreview={setPreviewId}
          productId={product.id}
          categoryIds={categoryIds}
          seller={storeSeller ? { id: storeSeller.id, name: storeSeller.name } : null}
        />
      </>
    ) : null;

  if (props.layout === "sheet") {
    const onClose = props.onClose;
    // Quick view → full product page with the description, features and every store.
    const fullPage = product ? (
      <Pressable
        onPress={() => {
          onClose();
          router.push({
            pathname: buyerPath(`/(drawer)/(tabs)/(home)/product/${product.id}`),
            params: { title: product.title, ...(variantId ? { variant: variantId } : {}) },
          } as unknown as Href);
        }}
        accessibilityRole="link"
        style={styles.compare}
      >
        <Text style={[styles.compareText, { color: color.action }]}>Ver ficha completa</Text>
        <Icon name="arrowRight" size={16} color={color.action} />
      </Pressable>
    ) : null;

    if (dialog) {
      return (
        <Modal
          visible={!!props.productId}
          transparent
          animationType={reduced ? "none" : "fade"}
          onRequestClose={onClose}
        >
          <View style={styles.dialogHost}>
            <Pressable
              style={[StyleSheet.absoluteFill, styles.dialogBackdrop]}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Cerrar vista rápida"
            />
            <View
              accessibilityViewIsModal
              accessibilityLabel={
                product?.title ? `Vista rápida: ${product.title}` : "Vista rápida"
              }
              style={[styles.dialog, { backgroundColor: color.surface }]}
            >
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Cerrar"
                hitSlop={10}
                style={[styles.dialogClose, { backgroundColor: color.background }]}
              >
                <Icon name="close" size={20} color={color.text} />
              </Pressable>
              <ScrollView contentContainerStyle={styles.dialogContent}>
                {loading ? (
                  // Same footprint as the loaded dialog, so it does not resize when the data arrives.
                  <View style={styles.dialogLoading}>
                    <ActivityIndicator color={color.action} />
                  </View>
                ) : (
                  (body ?? (
                    <View style={styles.wideColumns}>
                      <View style={styles.dialogGallery}>{gallery}</View>
                      <View style={[styles.wideInfo, styles.dialogInfo]}>
                        {info}
                        {purchaseBar ? <View style={styles.wideBuy}>{purchaseBar}</View> : null}
                        {fullPage}
                      </View>
                    </View>
                  ))
                )}
              </ScrollView>
            </View>
          </View>
        </Modal>
      );
    }

    return (
      <BottomSheet visible={!!props.productId} onClose={onClose} footer={purchaseBar}>
        <ConfirmDialog
          visible={!!purchaseError}
          title="No se agregó al carrito"
          message={purchaseError}
          tone="error"
          primary={{ label: "Entendido", onPress: () => setPurchaseError("") }}
          onClose={() => setPurchaseError("")}
        />
        {content}
        {fullPage}
      </BottomSheet>
    );
  }
  if (wide) {
    return (
      <View style={[styles.screen, { backgroundColor: canvas }]}>
        <ScrollView>
          <View style={styles.widePage}>
            <Pressable
              onPress={() =>
                router.canGoBack()
                  ? router.back()
                  : router.push(buyerHref("/(drawer)/(tabs)/(home)") as Href)
              }
              accessibilityRole="link"
              style={styles.back}
            >
              <Icon name="arrowLeft" size={18} color={color.action} />
              <Text style={[styles.compareText, { color: color.action }]}>Volver al catálogo</Text>
            </Pressable>
            {body ?? (
              <View style={styles.wideColumns}>
                <View style={styles.wideGallery}>{gallery}</View>
                <View style={styles.wideInfo}>
                  {info}
                  {purchaseBar ? <View style={styles.wideBuy}>{purchaseBar}</View> : null}
                </View>
              </View>
            )}
            {/* The sections below bring their own 16 px margins. */}
            <View style={styles.sections}>{extras}</View>
            {preview}
          </View>
          <WebFooter />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: canvas }]}>
      <ScrollView contentContainerStyle={styles.screenContent}>
        {content}
        <View style={styles.sections}>{extras}</View>
        {preview}
      </ScrollView>
      {purchaseBar ? (
        <View
          style={[
            styles.screenBar,
            { paddingBottom: Math.max(20, bottom + 8) },
            { borderTopColor: color.border, backgroundColor: color.surface },
          ]}
        >
          {purchaseBar}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  units: { fontSize: 14, fontWeight: "600" },
  from: { fontSize: 15, fontWeight: "500" },
  tier: { fontSize: 14, lineHeight: 20 },
  restock: { fontSize: 14, lineHeight: 20 },
  purchase: { flex: 1, minWidth: 0, gap: 8 },
  purchaseRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  screen: { flex: 1 },
  screenContent: { padding: 16, paddingBottom: 32 },
  sections: { marginHorizontal: -16 },
  soldByRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderWidth: 1,
    borderRadius: 14,
  },
  screenBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  center: { alignItems: "center", gap: 12, paddingVertical: 32 },
  error: { fontSize: 16, textAlign: "center" },
  body: { gap: 12 },
  gallery: { borderRadius: 14, overflow: "hidden" },
  brand: { alignSelf: "flex-start" },
  brandText: { fontSize: 15, fontWeight: "700" },
  titleRow: { gap: 6 },
  heading: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  priceBlock: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  price: { fontSize: 20, fontWeight: "700", fontVariant: ["tabular-nums"] },
  cup: { fontSize: 13, marginTop: 2 },
  cupSource: { fontSize: 11, marginTop: 1 },
  description: { fontSize: 14, lineHeight: 21 },
  group: { gap: 8 },
  groupTitle: { fontSize: 15, fontWeight: "600" },
  optionHeading: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 12 },
  optionTitle: { flexGrow: 1 },
  measures: { fontSize: 15, lineHeight: 22 },
  seller: {
    minHeight: 48,
    gap: 9,
    paddingVertical: 9,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sellerName: { flex: 1, fontSize: 14, fontWeight: "600" },
  sellerPrice: { fontSize: 15, fontWeight: "600" },
  soldBy: { fontSize: 13 },
  compare: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 },
  compareText: { fontSize: 14, fontWeight: "600" },
  addButton: { flex: 1 },
  priceSkeleton: { width: 72, height: 22, borderRadius: 6 },
  badgeSkeleton: { width: 96, height: 24, borderRadius: 12 },
  widePage: {
    width: "100%",
    maxWidth: CONTENT_MAX,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingTop: 20,
    gap: 16,
  },
  back: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 8 },
  wideColumns: { flexDirection: "row", alignItems: "flex-start", gap: 48 },
  wideGallery: { flex: 11, maxWidth: 640 },
  wideInfo: { flex: 9, gap: 16, paddingTop: 4 },
  titleWide: { fontSize: 30, lineHeight: 36, fontWeight: "700", letterSpacing: -0.5 },
  dialogHost: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  dialogBackdrop: { backgroundColor: "rgba(0,0,0,0.55)" },
  dialog: {
    width: "100%",
    maxWidth: 980,
    minHeight: 516,
    maxHeight: "90%",
    borderRadius: 18,
    overflow: "hidden",
  },
  dialogClose: {
    position: "absolute",
    top: 14,
    right: 14,
    zIndex: 2,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  dialogContent: { padding: 28 },
  dialogLoading: { height: 460, alignItems: "center", justifyContent: "center" },
  dialogGallery: { flex: 10, maxWidth: 460 },
  dialogInfo: { paddingRight: 44 },
  wideBuy: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8 },
});
