"use client";

import Image from "next/image";
import Link from "next/link";
import { Icon } from "@agestyles/icons";
import { useCallback, useMemo, useRef, useState, type MouseEvent } from "react";
import type { HttpTypes } from "@medusajs/types";
import type { PublicProductCategory, SearchHelp } from "@/lib/catalog";
import { specSearchParams } from "@/lib/catalog-specs";
import { formatPrice, productPrice } from "@/lib/catalog-format";
import { trackProductEvent, type ApiConfig } from "@/lib/product-events";
import { useQuickView, type QuickViewTarget } from "@/components/quick-view";

export function ProductExplorer({
  products,
  categories = [],
  selectedCategory,
  searchTerm = "",
  search,
  literal = false,
  bestPrices = {},
  page = 1,
  totalProducts = products.length,
  totalPages = 1,
  /** Only the store page passes these: a click on one of its products is that store's. */
  sellerId,
  apiConfig = null,
  specs = {},
}: {
  products: HttpTypes.StoreProduct[];
  categories?: PublicProductCategory[];
  selectedCategory?: string;
  searchTerm?: string;
  search?: SearchHelp;
  literal?: boolean;
  bestPrices?: Record<string, { amount: number; currency: string }>;
  page?: number;
  totalProducts?: number;
  totalPages?: number;
  sellerId?: string;
  apiConfig?: ApiConfig;
  /** Chosen characteristics, kept when changing page (AG-124). */
  specs?: Record<string, string>;
}) {
  const getPrice = useCallback(
    (product: HttpTypes.StoreProduct) => bestPrices[product.id] || productPrice(product),
    [bestPrices],
  );
  const quickView = useQuickView();
  const [sort, setSort] = useState("featured");
  const visible = useMemo(() => {
    const items = [...products];
    if (sort === "name") items.sort((a, b) => a.title.localeCompare(b.title, "es"));
    if (sort === "price-asc")
      items.sort((a, b) => (getPrice(a)?.amount ?? Infinity) - (getPrice(b)?.amount ?? Infinity));
    if (sort === "price-desc")
      items.sort((a, b) => (getPrice(b)?.amount ?? 0) - (getPrice(a)?.amount ?? 0));
    return items;
  }, [getPrice, products, sort]);
  const pageHref = (nextPage: number, exact = literal, term = searchTerm) => {
    const params = new URLSearchParams();
    if (term) params.set("q", term);
    if (exact) params.set("literal", "1");
    if (selectedCategory) params.set("category", selectedCategory);
    specSearchParams(params, specs);
    params.set("page", String(nextPage));
    return `/?${params.toString()}#catalogo`;
  };
  // A plain click opens the preview; Ctrl/Cmd/Shift/middle click still follow the link to the page.
  // Either way the click counts when this listing belongs to one store (AG-59);
  // a modified click also reaches the product page, where the view is recorded.
  const preview =
    (target: QuickViewTarget, productId: string) => (event: MouseEvent, photo?: string) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      if (sellerId) {
        trackProductEvent(apiConfig, {
          product_id: productId,
          seller_id: sellerId,
          type: "product_click",
          surface: "vitrina",
        });
      }
      // Offline, the preview cannot load: follow the link to the saved product page instead.
      if (!navigator.onLine) return;
      event.preventDefault();
      const source = photo ? (event.currentTarget.querySelector("img") ?? undefined) : undefined;
      quickView.open({ ...target, photo }, source);
    };
  const firstResult = totalProducts === 0 ? 0 : (page - 1) * 48 + 1;
  const recommendations = totalProducts === 0 ? (search?.featured ?? []) : [];
  const cards = visible.length ? visible : recommendations;
  const lastResult = Math.min(page * 48, totalProducts);

  return (
    <>
      <nav className="category-chips" aria-label="Filtrar por categoría">
        <Link
          href={`/${searchTerm ? `?q=${encodeURIComponent(searchTerm)}` : ""}#catalogo`}
          className={!selectedCategory ? "chip is-active" : "chip"}
          aria-current={!selectedCategory ? "page" : undefined}
        >
          Todo
        </Link>
        {categories.map((category) => {
          const params = new URLSearchParams({ category: category.handle });
          if (searchTerm) params.set("q", searchTerm);
          return (
            <Link
              key={category.id}
              href={`/?${params.toString()}#catalogo`}
              className={selectedCategory === category.handle ? "chip is-active" : "chip"}
              aria-current={selectedCategory === category.handle ? "page" : undefined}
            >
              {category.name}
            </Link>
          );
        })}
      </nav>
      <div className="catalog-tools">
        <label className="sort-button">
          Ordenar{" "}
          <select value={sort} onChange={(event) => setSort(event.target.value)}>
            <option value="featured">Recomendados</option>
            <option value="name">Nombre A–Z</option>
            <option value="price-asc">Menor precio</option>
            <option value="price-desc">Mayor precio</option>
          </select>
        </label>
      </div>
      {search?.corrected && (
        <p className="results-count" role="status">
          Resultados para <strong>«{search.corrected}»</strong>.{" "}
          <Link className="text-link" href={pageHref(1, true)}>
            Buscar «{search.original}» sin corregir
          </Link>
        </p>
      )}
      {totalProducts > 0 && (
        <p className="results-count">
          Mostrando {firstResult}–{lastResult} de {totalProducts}{" "}
          {totalProducts === 1 ? "producto" : "productos"}
          {searchTerm && !search?.corrected ? ` para “${searchTerm}”` : " disponibles actualmente"}
        </p>
      )}
      {!visible.length && (
        <div className="empty-state">
          <span aria-hidden="true">
            <Icon name="search" size={24} />
          </span>
          <h3>
            {searchTerm
              ? `No encontramos resultados para «${searchTerm}»`
              : "No encontramos productos"}
          </h3>
          {search?.alternatives.length ? (
            <>
              <p>Explora otras categorías</p>
              <nav className="category-chips" aria-label="Categorías con productos">
                {search.alternatives.map(({ id, name }) => {
                  const category = categories.find((c) => c.id === id);
                  return category ? (
                    <Link
                      className="chip"
                      key={id}
                      href={`/?category=${encodeURIComponent(category.handle)}#catalogo`}
                    >
                      {name}
                    </Link>
                  ) : null;
                })}
              </nav>
            </>
          ) : (
            <p>Prueba con otra búsqueda o selecciona una categoría distinta.</p>
          )}
          {searchTerm && (
            <Link className="text-link" href={pageHref(1, false, "")}>
              Quitar la búsqueda
            </Link>
          )}
        </div>
      )}
      {recommendations.length > 0 && <h3 className="section-heading">Productos destacados</h3>}
      {cards.length > 0 && (
        <div className="product-grid">
          {cards.map((product, index) => {
            const price = getPrice(product);
            const handle = product.handle || product.id;
            const target: QuickViewTarget = {
              handle,
              title: product.title,
              thumbnail: product.thumbnail,
              category: product.categories?.[0]?.name ?? null,
            };
            return (
              <article className="product-card" key={product.id}>
                <ListingProductMedia
                  key={JSON.stringify([
                    product.thumbnail,
                    product.images?.map((image) => image.url),
                  ])}
                  images={[
                    ...new Set(
                      [
                        product.thumbnail,
                        ...(product.images ?? []).map((image) => image.url),
                      ].filter((url): url is string => Boolean(url)),
                    ),
                  ].slice(0, 12)}
                  title={product.title}
                  href={`/productos/${handle}`}
                  featured={index < 2}
                  onPreview={preview(target, product.id)}
                />
                <div className="product-meta">
                  <span>{product.categories?.[0]?.name || "SELECCIÓN AGESTYLES"}</span>
                </div>
                <Link
                  href={`/productos/${handle}`}
                  className="product-title"
                  onClick={preview(target, product.id)}
                >
                  {product.title}
                </Link>
                <p className="product-price">
                  {price ? formatPrice(price.amount, price.currency) : "Consultar"}
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={() => quickView.open(target)}
                  aria-label={`Elegir opciones y agregar ${product.title} al carrito`}
                >
                  <Icon name="shoppingBag" size={15} /> Agregar
                </button>
              </article>
            );
          })}
        </div>
      )}
      {totalPages > 1 && (
        <nav className="catalog-pagination" aria-label="Paginación del catálogo">
          {page > 1 ? (
            <Link href={pageHref(page - 1)}>Anterior</Link>
          ) : (
            <span aria-disabled="true">Anterior</span>
          )}
          <span aria-current="page">
            Página {page} de {totalPages}
          </span>
          {page < totalPages ? (
            <Link href={pageHref(page + 1)}>Siguiente</Link>
          ) : (
            <span aria-disabled="true">Siguiente</span>
          )}
        </nav>
      )}
    </>
  );
}

function ListingProductMedia({
  images,
  title,
  href,
  featured,
  onPreview,
}: {
  images: string[];
  title: string;
  href: string;
  featured: boolean;
  onPreview: (event: MouseEvent, photo?: string) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const lastScroll = useRef(0);
  const [active, setActive] = useState(0);
  const multi = images.length > 1;
  const tag = featured ? <span className="product-tag">DESTACADO</span> : null;
  const photo = (src: string) => (
    <Image
      src={src}
      alt=""
      fill
      unoptimized
      draggable={false}
      sizes="(max-width: 650px) 50vw, (max-width: 1000px) 33vw, 25vw"
    />
  );

  if (!multi) {
    return (
      <Link
        className="product-image"
        href={href}
        onClick={(event) => onPreview(event, images[0])}
        aria-label={`Vista rápida de ${title}`}
      >
        {images[0] ? photo(images[0]) : <div className="image-placeholder">AGESTYLES</div>}
        {tag}
      </Link>
    );
  }

  function step(delta: -1 | 1) {
    const el = rail.current;
    const next = active + delta;
    if (!el || next < 0 || next >= images.length) return;
    el.scrollTo({
      left: el.clientWidth * next,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }

  return (
    <div className="product-image product-media-gallery">
      <div
        ref={rail}
        className="product-media-rail"
        onScroll={(event) => {
          const el = event.currentTarget;
          if (!el.clientWidth) return;
          lastScroll.current = Date.now();
          setActive(
            Math.max(0, Math.min(images.length - 1, Math.round(el.scrollLeft / el.clientWidth))),
          );
        }}
      >
        {images.map((src, index) => (
          <Link
            className="product-media-slide"
            href={href}
            key={src}
            aria-hidden={index !== active}
            tabIndex={index === active ? 0 : -1}
            aria-label={`Vista rápida de ${title}. Foto ${index + 1} de ${images.length}`}
            onClick={(event) => {
              if (event.detail && Date.now() - lastScroll.current <= 180) {
                event.preventDefault();
                return;
              }
              onPreview(event, src);
            }}
          >
            {Math.abs(active - index) <= 1 ? photo(src) : null}
          </Link>
        ))}
      </div>
      {tag}
      {([-1, 1] as const).map((delta) => (
        <button
          key={delta}
          type="button"
          className={`product-media-arrow ${delta === -1 ? "product-media-previous" : "product-media-next"}`}
          onClick={() => step(delta)}
          aria-disabled={active + delta < 0 || active + delta >= images.length}
          aria-label={`${delta === -1 ? "Foto anterior" : "Foto siguiente"}: ${title}`}
        >
          <Icon name="chevronRight" size={17} />
        </button>
      ))}
      <span
        className="product-media-count"
        aria-live="polite"
        aria-label={`Foto ${active + 1} de ${images.length}`}
      >
        {active + 1}/{images.length}
      </span>
    </div>
  );
}
