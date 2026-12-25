import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { Photo } from "@/components/photo";
import { ProductExplorer } from "@/components/product-explorer";
import { StoreViewTracker } from "@/components/product-events-tracker";
import { SaveOffline } from "@/components/save-offline";
import { StoreInfoCard } from "@/components/store-info-card";
import {
  effectiveCard,
  fitTemplate,
  readStoreTemplate,
  templateAccentPairs,
} from "@agestyles/api-client/store-template";
import { getPublicStoreConfig, getSellerCatalog, getStorePage } from "@/lib/catalog";
import { toListing } from "@/lib/listing";
import { photoUrl } from "@/lib/photo";

export const revalidate = 300;

type PageProps = { params: Promise<{ handle: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { handle } = await params;
  const data = await getSellerCatalog(handle);
  if (!data) return { title: "Tienda no disponible | AgeStyles" };
  const { seller } = data;
  return {
    title: `${seller.name} | Tiendas`,
    description:
      seller.description || `Descubre los productos y ofertas de ${seller.name} en AgeStyles.`,
    alternates: { canonical: `/tiendas/${seller.handle}` },
    openGraph: {
      title: `${seller.name} | AgeStyles`,
      description: seller.description || `Explora la selección de ${seller.name} en AgeStyles.`,
      ...(seller.banner ? { images: [seller.banner] } : {}),
    },
  };
}

export default async function StorePage({ params }: PageProps) {
  const { handle } = await params;
  const data = await getSellerCatalog(handle);
  if (!data) notFound();

  const { seller, products, offers, currency } = data;
  const { info: storeInfo, template: chosen } = await getStorePage(seller.handle);
  // The chosen look, degraded when the store lacks what it needs (logo, banner).
  const look = fitTemplate(readStoreTemplate(chosen), {
    hasLogo: Boolean(seller.logo),
    hasBanner: Boolean(seller.banner),
  });
  // The store's own brand color (AG-125): pairs already checked for AA in both themes.
  const brand = templateAccentPairs(look);
  const brandStyle = brand
    ? ({
        "--brand-cta-light": brand.light.action,
        "--brand-on-cta-light": brand.light.onAction,
        "--brand-cta-dark": brand.dark.action,
        "--brand-on-cta-dark": brand.dark.onAction,
      } as CSSProperties)
    : undefined;
  const storeConfig = await getPublicStoreConfig();
  const apiConfig = storeConfig
    ? { apiUrl: storeConfig.apiUrl, publishableKey: storeConfig.publishableKey }
    : null;
  const sortedProducts = [...products].sort((a, b) => a.title.localeCompare(b.title, "es"));

  return (
    <main
      className="seller-store-page"
      data-structure={look.structure}
      data-accent={brand ? "propio" : look.accent === "propio" ? "azul" : look.accent}
      style={brandStyle}
      data-card={effectiveCard(look)}
      data-header={look.header}
    >
      <StoreViewTracker config={apiConfig} sellerId={seller.id} />
      <div className="wrap breadcrumbs">
        <Link href="/">Inicio</Link>
        <span>/</span>
        <Link href="/tiendas">Tiendas</Link>
        <span>/</span>
        <span>{seller.name}</span>
      </div>

      <section className="wrap seller-store-hero">
        <div className="seller-store-banner">
          {seller.banner ? (
            <Photo
              src={seller.banner}
              alt=""
              fill
              priority
              fetchPriority="high"
              sizes="(max-width: 760px) 100vw, 1200px"
            />
          ) : (
            <div className="seller-store-banner-placeholder">AGESTYLES / VENDEDOR</div>
          )}
        </div>
        <div className="seller-store-intro">
          <div className="seller-store-logo">
            {seller.logo ? (
              <Photo src={seller.logo} alt="" width={68} height={68} />
            ) : (
              <span>{seller.name.charAt(0)}</span>
            )}
          </div>
          <div className="seller-store-copy">
            <p className="eyebrow">TIENDA EN AGESTYLES</p>
            <h1>{seller.name}</h1>
            <p>{seller.description || "Descubre la selección de esta tienda en AgeStyles."}</p>
          </div>
          <div className="seller-store-stats">
            <span>
              <strong>{products.length}</strong> productos
            </span>
            <span>
              <strong>{offers.length}</strong> ofertas
            </span>
          </div>
        </div>
      </section>

      {storeInfo ? <StoreInfoCard info={storeInfo} /> : null}

      <section className="wrap seller-store-catalog" aria-label={`Productos de ${seller.name}`}>
        <div className="section-heading">
          <div>
            <p className="eyebrow">LA SELECCIÓN DE {seller.name.toLocaleUpperCase("es")}</p>
            <h2>Explora sus productos</h2>
            <p>Compara variantes y ofertas de esta tienda.</p>
          </div>
          <Link className="text-link" href="/tiendas">
            Ver todas las tiendas <span>↗</span>
          </Link>
        </div>
        {sortedProducts.length ? (
          <SaveOffline
            label="Guardar para ver sin conexión"
            pages={[
              `/tiendas/${seller.handle}`,
              ...sortedProducts
                .slice(0, 60)
                .map((product) => `/productos/${product.handle || product.id}`),
            ]}
            images={[
              ...(seller.logo ? [photoUrl(seller.logo, 400)] : []),
              ...(seller.banner ? [photoUrl(seller.banner, 800)] : []),
              ...sortedProducts
                .slice(0, 60)
                .flatMap((product) =>
                  product.thumbnail ? [photoUrl(product.thumbnail, 800)] : [],
                ),
            ]}
          />
        ) : null}
        {sortedProducts.length ? (
          <ProductExplorer
            products={toListing(sortedProducts, offers, currency)}
            sellerId={seller.id}
            apiConfig={apiConfig}
          />
        ) : (
          <div className="empty-state">
            <h3>Esta tienda está preparando su catálogo.</h3>
            <p>Vuelve pronto para descubrir sus productos.</p>
          </div>
        )}
        <p className="beta-notice">
          AgeStyles está en fase piloto. Los pedidos son reales; si algo falla, avísanos.
        </p>
      </section>
    </main>
  );
}
