import assert from "node:assert/strict";
import { test } from "node:test";
import "./fixtures/relative-ts.mjs";

const {
  catalogCardImages,
  clearCatalogCache,
  publicOffers,
  catalogGallery,
  outfitProducts,
  catalogIndex,
  catalogMaxAge,
  catalogWithSoldOut,
  compareSizes,
  parseCatalogQuery,
  queryCatalog,
} = await import("../src/lib/storefront-catalog.ts");

const card = (id, extra) => ({
  id,
  title: id,
  handle: id,
  thumbnail: null,
  created_at: "2026-11-19T00:00:00Z",
  price: 10,
  currency_code: "usd",
  categories: [],
  colors: [],
  sizes: [],
  brand: null,
  sellers: [{ id: "sel_1", name: "Tienda" }],
  variants_count: 1,
  offers_count: 1,
  direct_offer_id: null,
  ...extra,
});

test("sizes sort like a shop: letters, then numbers", () => {
  assert.deepEqual(["L", "XS", "M", "XXL", "S"].sort(compareSizes), ["XS", "S", "M", "L", "XXL"]);
  assert.deepEqual(["10", "8.5", "9", "24"].sort(compareSizes), ["8.5", "9", "10", "24"]);
});

test("size and brand filter the catalog; facets list what can be chosen", () => {
  const cards = [
    card("a", { sizes: ["S", "M"], brand: "Malecón" }),
    card("b", { sizes: ["L"], brand: "Arcoíris" }),
    card("c", { sizes: [], brand: null }),
  ];
  const all = queryCatalog(cards, parseCatalogQuery({}));
  assert.deepEqual(all.facets.sizes, ["S", "M", "L"]);
  assert.deepEqual(all.facets.brands, ["Arcoíris", "Malecón"]);
  assert.deepEqual(
    queryCatalog(cards, parseCatalogQuery({ size: "M" })).products.map((p) => p.id),
    ["a"],
  );
  assert.deepEqual(
    queryCatalog(cards, parseCatalogQuery({ brand: "Arcoíris" })).products.map((p) => p.id),
    ["b"],
  );
  assert.equal(queryCatalog(cards, parseCatalogQuery({ size: "M", brand: "Arcoíris" })).count, 0);
});

test("catalog card galleries preserve the cover, remove duplicates and cap list payloads", () => {
  const cover = "https://example.test/front.webp";
  const second = "https://example.test/side.webp";
  const images = catalogCardImages({
    thumbnail: cover,
    images: [
      { url: second },
      { url: ` ${cover} ` },
      { url: "" },
      { url: null },
      ...Array.from({ length: 20 }, (_, i) => ({ url: `https://example.test/${i}.webp` })),
    ],
  });
  assert.equal(images.length, 12);
  assert.deepEqual(images.slice(0, 3), [cover, second, "https://example.test/0.webp"]);
  assert.deepEqual(catalogCardImages({ thumbnail: cover }), [cover]);
  assert.deepEqual(catalogCardImages({ images: null }), []);
  assert.deepEqual(
    queryCatalog([card("gallery", { images })], parseCatalogQuery({})).products[0].images,
    images,
  );
});

test("public catalog indexes photos but does not add products without a buyable offer", async (t) => {
  const cover = "https://example.test/front.webp";
  const side = "https://example.test/side.webp";
  const mock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.headers["x-publishable-api-key"], "pk_test_gallery");
    if (url.pathname === "/store/products") {
      assert.ok(url.searchParams.get("fields").split(",").includes("images.url"));
      return Response.json({
        products: [
          { id: "buyable", title: "Disponible", thumbnail: cover, images: [{ url: side }] },
          { id: "ineligible", title: "Sin oferta", images: [{ url: side }] },
        ],
      });
    }
    if (url.pathname === "/store/sellers") return Response.json({ sellers: [] });
    assert.equal(url.pathname, "/store/offers");
    assert.equal(url.searchParams.get("region_id"), "region_test_gallery");
    assert.equal(
      url.searchParams.get("fields"),
      "id,seller_id,product_id,variant_id,seller.id,seller.name,product_variant.price_set.id,prices.amount,prices.currency_code,prices.min_quantity,calculated_price,in_stock",
    );
    return Response.json({
      offers: [
        {
          id: "offer",
          seller_id: "shop",
          product_id: "buyable",
          in_stock: true,
          calculated_price: { calculated_amount: 10, currency_code: "usd" },
        },
      ],
    });
  });
  const rating = { average: 4.5, count: 12 };
  let reads = 0;
  const ratings = async () => (reads++, new Map([["buyable", rating]]));
  const rows = await catalogIndex("region_test_gallery", "pk_test_gallery", undefined, ratings);
  assert.equal(mock.mock.callCount(), 4);
  assert.deepEqual(
    rows.map(({ id, images, rating }) => ({ id, images, rating })),
    [{ id: "buyable", images: [cover, side], rating }],
  );
  await catalogIndex("region_test_gallery", "pk_test_gallery", undefined, ratings);
  assert.equal(reads, 1, "the averages are cached with the index, not read per request");
});

test("corrige erratas sin reemplazar coincidencias ni cambiar modelos", () => {
  const cards = [card("Zapatillas urbanas"), card("Mochila escolar"), card("Altavoz 1200")];
  for (const q of ["sapatillas", "zaptillas", "zapatilllas", "zapatillas urbnas", "MOCHLIA"]) {
    const r = queryCatalog(cards, parseCatalogQuery({ q }));
    assert.equal(r.count, 1);
    assert.ok(r.search.corrected);
  }
  for (const q of ["moc", "ZAPÁTILLAS", "altavoz 1201", "mocasines"])
    assert.equal(queryCatalog(cards, parseCatalogQuery({ q })).search.corrected, undefined);
  assert.equal(queryCatalog(cards, parseCatalogQuery({ q: "sapatillas", literal: "1" })).count, 0);
  assert.equal(
    queryCatalog([...cards, card("Sapatillas")], parseCatalogQuery({ q: "sapatillas" })).count,
    1,
  );
});
test("las alternativas respetan la tienda, precio, color y paginación", () => {
  const cards = [
    card("Zapatos", { categories: [{ id: "a", name: "Calzado" }], colors: ["Rojo"] }),
    card("Mochila", { sellers: [], categories: [{ id: "b", name: "Otros" }] }),
    card("Mochila", { price: 50, colors: ["Rojo"] }),
    card("Mochila", { colors: ["Azul"] }),
  ];
  const scope = { q: "mochlia", seller_id: "sel_1", max_price: "20", color: "Rojo" };
  const result = queryCatalog(cards, parseCatalogQuery(scope));
  assert.equal(result.count, 0);
  assert.deepEqual(
    result.search.alternatives.map((c) => c.id),
    ["a"],
  );
  const page = queryCatalog(cards, parseCatalogQuery({ ...scope, q: "zaptaos", offset: "1" }));
  assert.equal(page.count, 1);
  assert.equal(page.products.length, 0);
  assert.equal(page.search.corrected, "Zapatos");
});

test("una búsqueda vacía de resultados muestra destacados disponibles en su orden sin contarlos como aciertos", () => {
  const cards = [
    card("Mochila"),
    card("Sombrero"),
    card("Batidora", { price: 80 }),
    card("Camiseta", { sellers: [] }),
    card("Reloj"),
  ];
  const featured = ["Sombrero", "Mochila", "Camiseta", "Batidora", "agotado"];
  const query = parseCatalogQuery({
    q: "mocasines",
    seller_id: "sel_1",
    max_price: "30",
    sort: "price_asc",
  });
  const result = queryCatalog(cards, query, featured);
  assert.equal(result.count, 0);
  assert.deepEqual(result.products, []);
  assert.deepEqual(
    result.search.featured.map((p) => p.id),
    ["Sombrero", "Mochila"],
  );
  assert.equal(
    queryCatalog(cards, { ...query, q: "mochlia" }, featured).search.featured,
    undefined,
  );
  assert.equal(queryCatalog(cards, query, []).search.featured, undefined);
  assert.deepEqual(
    queryCatalog(
      cards,
      { ...query, specification_ids: new Set(["Mochila"]) },
      featured,
    ).search.featured.map((p) => p.id),
    ["Mochila"],
  );
});

test("one shop's restock switch and price do not leak into another shop's catalog", async (t) => {
  const offer = (seller_id, product_id, in_stock, amount) => ({
    seller_id,
    product_id,
    in_stock,
    id: seller_id + product_id,
    calculated_price: { calculated_amount: amount, currency_code: "usd" },
  });
  t.mock.method(globalThis, "fetch", async (url) =>
    url.pathname === "/store/products"
      ? Response.json({
          products: ["both", "partial"].map((id) => ({ id, title: id, variants: [{ id: "v" }] })),
        })
      : Response.json({
          offers: [
            offer("a", "both", false, 20),
            offer("b", "both", false, 5),
            offer("a", "partial", false, 15),
            offer("b", "partial", true, 8),
          ],
        }),
  );
  const watches = new Map(["both", "partial"].map((id) => [id, new Set(["a"])]));
  const read = async (seller) =>
    (await catalogWithSoldOut("reg_shops", "pk_shops", watches, seller))
      .map((card) => [
        card.id,
        card.price,
        card.sellers.map((s) => s.id),
        card.sold_out ?? false,
        card.direct_offer_id,
      ])
      .sort();
  assert.deepEqual(await read("b"), [["partial", 8, ["b"], false, "bpartial"]]);
  assert.deepEqual(await read("a"), [
    ["both", 20, ["a"], true, null],
    ["partial", 15, ["a"], true, null],
  ]);
  assert.deepEqual(await read(), [
    ["both", 20, ["a"], true, null],
    ["partial", 8, ["b"], false, "bpartial"],
  ]);
  watches.clear();
  assert.deepEqual(await read("a"), []);
  watches.set("both", new Set([null]));
  assert.deepEqual(await read("b"), [
    ["both", 5, ["b"], true, null],
    ["partial", 8, ["b"], false, "bpartial"],
  ]);
});

const gallery = (...urls) =>
  catalogGallery({
    images: urls.map((url) => ({ url })),
    metadata: { agestyles_outfit_photos: ["look1", "look2"] },
  });

test("el conjunto funciona en ambos sentidos, fuera de página y entre categorías", () => {
  const tee = card("tee", {
    ...gallery("a", "look2", "look1"),
    categories: [{ id: "tees", name: "Camisetas" }],
  });
  const jeans = card("jeans", {
    ...gallery("b", "look1", "look2"),
    categories: [{ id: "pants", name: "Pantalones" }],
  });
  const shorts = card("shorts", { ...gallery("c", "look1") });
  const cards = [tee, ...Array.from({ length: 35 }, (_, i) => card(String(i))), shorts, jeans];
  assert.deepEqual(outfitProducts(cards, "tee", "sel_1"), [jeans, shorts]);
  assert.deepEqual(outfitProducts([tee, jeans], "jeans", "sel_1"), [tee]);
  assert.deepEqual(outfitProducts(cards, "tee", "sel_2"), []);
  assert.deepEqual(outfitProducts(cards, "unknown", "sel_1"), []);
});
test("no recomienda agotados visibles, otras tiendas, portadas ni productos sin precio", () => {
  const tee = card("tee", { ...gallery("a", "look1") });
  const jeans = card("jeans", { ...gallery("b", "look1") });
  const cards = [
    tee,
    { ...jeans, sold_out: true },
    card("cover", { ...gallery("look1", "a") }),
    card("other", { ...jeans, id: "other", sellers: [{ id: "sel_2" }] }),
    card("missing", { ...gallery("c", "look1"), price: null }),
    card("none", { ...gallery("d", "look1"), offers_count: 0 }),
  ];
  assert.deepEqual(outfitProducts(cards, "tee", "sel_1"), []);
  assert.deepEqual(outfitProducts([...cards, jeans], "tee", "sel_1"), [jeans]);
});

test("las tablas de tallas y las fotos retiradas no vinculan productos", () => {
  const a = card("a", gallery("portada", "tabla", "look1"));
  const b = card("b", gallery("otra", "tabla"));
  const c = card("c", { images: ["otra", "look1"] });
  assert.deepEqual(outfitProducts([a, b, c], "a", "sel_1"), []);
  assert.deepEqual(JSON.parse(JSON.stringify(gallery("portada", "look1"))), {
    images: ["portada", "look1"],
  });
});

test("una talla con stock basta y el stock de otra tienda no activa el conjunto", async (t) => {
  const look = "https://example.test/look.webp";
  const products = ["tee", "jeans"].map((id) => ({
    id,
    title: id,
    thumbnail: id,
    images: [{ url: look }],
    metadata: { agestyles_outfit_photos: [look] },
    variants: [{ id: "s" }, { id: "m" }],
  }));
  const offer = (seller_id, product_id, variant_id, in_stock) => ({
    id: seller_id + product_id + variant_id,
    seller_id,
    product_id,
    variant_id,
    in_stock,
    calculated_price: { calculated_amount: 30, currency_code: "usd" },
  });
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.pathname === "/store/products") {
      assert.ok(url.searchParams.get("fields").split(",").includes("metadata"));
      return Response.json({ products });
    }
    if (url.pathname === "/store/sellers") return Response.json({ sellers: [] });
    return Response.json({
      offers: [
        offer("a", "tee", "s", true),
        offer("b", "tee", "s", true),
        offer("a", "jeans", "s", false),
        offer("a", "jeans", "m", true),
        offer("b", "jeans", "s", false),
      ],
    });
  });
  const read = async (seller) =>
    outfitProducts(
      await catalogWithSoldOut("reg_look", "pk_look", new Map([["jeans", new Set(["b"])]]), seller),
      "tee",
      seller,
    ).map((c) => c.id);
  assert.deepEqual(await read("a"), ["jeans"]);
  assert.deepEqual(await read("b"), []);
});

test("la búsqueda mira cada palabra en título, categoría, marca, tienda y opciones", () => {
  const cards = [
    card("Vestido de lino", {
      categories: [{ id: "c1", name: "Ropa" }],
      sellers: [{ id: "sel_2", name: "Moda Malecón" }],
      colors: ["Azul"],
    }),
    card("Zapatillas urbanas", { categories: [{ id: "c2", name: "Calzado" }], brand: "Nike" }),
    card("Teléfono Samsung"),
    card("Camisa de mezclilla", { categories: [{ id: "c1", name: "Ropa" }], sizes: ["M"] }),
    card("Pantalones vaqueros de hombre"),
    card("Caja de luces"),
  ];
  const found = (q) => queryCatalog(cards, parseCatalogQuery({ q })).products.map((c) => c.id);
  assert.deepEqual(found("ropa").sort(), ["Camisa de mezclilla", "Vestido de lino"]);
  for (const q of ["moda malecon", "lino vestido", "vestidos azules", "vestido para la moda"])
    assert.deepEqual(found(q), ["Vestido de lino"], q);
  for (const q of ["tenis", "zapatos", "nike", "TENIS nike"])
    assert.deepEqual(found(q), ["Zapatillas urbanas"], q);
  for (const q of ["celular", "móviles"]) assert.deepEqual(found(q), ["Teléfono Samsung"], q);
  for (const q of ["jean", "pantalón de mezclilla", "pantalon hombre", "pitusas"])
    assert.deepEqual(found(q), ["Pantalones vaqueros de hombre"], q);
  assert.deepEqual(found("camisa m"), ["Camisa de mezclilla"]);
  assert.deepEqual(found("luz"), ["Caja de luces"]);
  assert.deepEqual(found("vestido rojo"), []);
});

test("lo que lleva la palabra en el título va antes; el precio pedido manda", () => {
  const cards = [
    card("Collar", { price: 1, sellers: [{ id: "sel_1", name: "Casa Vestido" }] }),
    card("Vestido corto", { price: 5 }),
  ];
  const ids = (extra) =>
    queryCatalog(cards, parseCatalogQuery({ q: "vestido", ...extra }), ["Collar"]).products.map(
      (c) => c.id,
    );
  assert.deepEqual(ids({}), ["Vestido corto", "Collar"]);
  assert.deepEqual(ids({ sort: "price_asc" }), ["Collar", "Vestido corto"]);
});

test("una categoría madre encuentra lo que está en sus partes", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const rows = {
      "/store/products": {
        products: [
          {
            id: "p1",
            title: "Blusa",
            categories: [{ id: "c2", name: "Blusas" }],
            options: [{ title: "Tela", values: [{ value: "Hilo" }] }],
            variants: [{ id: "v1" }],
            metadata: { catalog_specifications: { Género: "Mujer" } },
          },
        ],
      },
      "/store/offers": {
        offers: [
          {
            id: "o1",
            product_id: "p1",
            variant_id: "v1",
            seller_id: "s1",
            in_stock: true,
            calculated_price: { calculated_amount: 3, currency_code: "usd" },
          },
        ],
      },
      "/store/product-categories": {
        product_categories: [
          { id: "c1", name: "Ropa", parent_category_id: null },
          { id: "c2", name: "Blusas", parent_category_id: "c1" },
        ],
      },
    }[url.pathname];
    return Response.json(rows ?? { sellers: [] });
  });
  const cards = await catalogIndex("region_search", "pk_search");
  for (const q of ["ropa", "blusa hilo", "blusa de mujer"])
    assert.equal(queryCatalog(cards, parseCatalogQuery({ q })).count, 1, q);
  assert.ok(!JSON.stringify(cards).includes("Hilo"), "the extra names stay on the server");
});

test("las tarjetas muestran solo variantes de ofertas con existencias en la tienda y región consultadas", async (t) => {
  const variants = [
    { id: "xl", title: "XL" },
    { id: "s", title: "S" },
    { id: "m", title: "M" },
    { id: "l", title: "L" },
    { id: "unknown", title: "XXL" },
    { id: "unpriced", title: "XS" },
    { id: "default", title: "Default variant" },
  ];
  const offer = (seller_id, variant_id, in_stock, price = true) => ({
    id: seller_id + variant_id,
    product_id: "shirt",
    seller_id,
    variant_id,
    in_stock,
    ...(price ? { calculated_price: { calculated_amount: 8, currency_code: "usd" } } : {}),
  });
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.pathname === "/store/products") {
      return Response.json({ products: [{ id: "shirt", title: "Camiseta", variants }] });
    }
    if (url.pathname === "/store/offers") {
      if (url.searchParams.get("region_id") === "reg_labels_other") {
        return Response.json({ offers: [offer("a", "l", true)] });
      }
      return Response.json({
        offers: [
          offer("a", "m", true),
          offer("a", "s", true),
          offer("a", "l", false),
          offer("a", "unknown", undefined),
          offer("a", "unpriced", true, false),
          offer("a", "default", true),
          offer("b", "xl", true),
          offer("b", "m", true),
          offer("c", "l", false),
        ],
      });
    }
    return Response.json({ sellers: [], product_categories: [] });
  });
  const read = async (seller) =>
    (
      await catalogWithSoldOut(
        "reg_labels",
        "pk_labels",
        new Map([["shirt", new Set(["c"])]]),
        seller,
      )
    )[0];
  assert.deepEqual((await read()).available_variant_labels, ["S", "M", "XL"]);
  assert.deepEqual((await read("a")).available_variant_labels, ["S", "M"]);
  assert.deepEqual((await read("b")).available_variant_labels, ["M", "XL"]);
  assert.deepEqual((await read("c")).available_variant_labels, []);
  assert.equal((await read("c")).sold_out, true);
  const selection = (size) =>
    catalogWithSoldOut("reg_labels", "pk_labels", new Map(), "a", undefined, undefined, { size });
  for (const size of ["XL", "L", "XXL", "XS"]) assert.deepEqual(await selection(size), []);
  assert.deepEqual((await selection("M"))[0].available_variant_labels, ["M"]);
  const other = await catalogIndex("reg_labels_other", "pk_labels");
  assert.deepEqual(other[0].available_variant_labels, ["L"]);
  assert.deepEqual((await read()).available_variant_labels, ["S", "M", "XL"]);
});

test("pullover matches camisetas and the chosen size", () => {
  const cards = [
    card("a", { title: "Camiseta", sizes: ["L"] }),
    card("b", { title: "Pulóver", sizes: ["XL"] }),
  ];
  for (const q of ["pullover", "pullovers", "pulóver", "camiseta"]) {
    assert.deepEqual(
      queryCatalog(cards, parseCatalogQuery({ q, size: "L" })).products.map((p) => p.id),
      ["a"],
    );
  }
});

test("the price photo excludes another store, other sizes and sold out variants", async (t) => {
  const offer = (id, seller_id, variant_id, in_stock, amount) => ({
    id,
    seller_id,
    variant_id,
    in_stock,
    product_id: "p",
    calculated_price: { calculated_amount: amount, currency_code: "usd" },
  });
  t.mock.method(globalThis, "fetch", async (url) =>
    Response.json(
      url.pathname === "/store/regions"
        ? { regions: [{ id: "r" }] }
        : {
            offers: [
              offer("a", "seller", "XL", true, 3),
              offer("b", "seller", "L", true, 9),
              offer("c", "other", "L", true, 2),
              offer("d", "seller", "L", false, 5),
            ],
          },
    ),
  );
  assert.deepEqual(await publicOffers("pk", "seller", "p", new Set(["L"])), [{ id: "b", usd: 9 }]);
  assert.deepEqual(await publicOffers("pk", "seller", "p", new Set(["M"])), []);
});

test("newest ranks the whole filtered collection by publication before stable pagination", () => {
  const products = [
    card("old-draft-now-public", {
      created_at: "2026-01-01T00:00:00Z",
      publication_at: "2026-12-30T00:00:00Z",
    }),
    card("b", { created_at: "2026-12-20T00:00:00Z" }),
    card("a", { created_at: "2026-12-20T00:00:00Z" }),
    card("other-store", { publication_at: "2026-12-31T00:00:00Z", sellers: [{ id: "sel_other" }] }),
    card("sold-out", { publication_at: "2026-12-31T00:00:00Z", sold_out: true }),
  ];
  const page = (offset) =>
    queryCatalog(
      products,
      parseCatalogQuery({
        sort: "newest",
        seller_id: "sel_1",
        limit: "2",
        offset: String(offset),
      }),
    );
  assert.deepEqual(
    page(0).products.map(({ id }) => id),
    ["old-draft-now-public", "a"],
  );
  assert.deepEqual(
    page(2).products.map(({ id }) => id),
    ["b", "sold-out"],
  );
  assert.equal(page(0).count, 4);
});

test("public index reads first-publication metadata and approved audit, not updated_at", async (t) => {
  const products = [
    {
      id: "old-draft",
      title: "Antiguo borrador",
      created_at: "2026-01-01T00:00:00Z",
      metadata: { agestyles_first_published_at: "2026-12-30T00:00:00Z" },
    },
    {
      id: "recently-created",
      title: "Anterior",
      created_at: "2026-12-15T00:00:00Z",
      updated_at: "2026-12-31T00:00:00Z",
    },
    { id: "approved", title: "Aprobado", created_at: "2026-01-01T00:00:00Z" },
    { id: "draft", title: "No visible", created_at: "2026-12-31T00:00:00Z" },
  ];
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.pathname === "/store/products")
      return Response.json({ products: products.slice(0, 3) });
    if (url.pathname === "/store/product-categories")
      return Response.json({ product_categories: [] });
    if (url.pathname === "/store/sellers") return Response.json({ sellers: [] });
    return Response.json({
      offers: products.map(({ id }) => ({
        id: "offer-" + id,
        seller_id: "sel_1",
        product_id: id,
        variant_id: id,
        in_stock: true,
        calculated_price: { calculated_amount: 10, currency_code: "usd" },
      })),
    });
  });
  let calls = 0;
  const loadDates = async (ids) => {
    calls++;
    assert.deepEqual(ids, ["recently-created", "approved"]);
    return new Map([["approved", { date: "2026-12-28T00:00:00Z", previouslyPublic: true }]]);
  };
  const read = () =>
    catalogIndex("region_publication_test", "pk_publication_test", undefined, undefined, loadDates);
  const cards = await read();
  assert.deepEqual(
    queryCatalog(cards, parseCatalogQuery({ sort: "newest" })).products.map(({ id }) => id),
    ["old-draft", "approved", "recently-created"],
  );
  assert.equal(cards.find(({ id }) => id === "recently-created").publication_at, null);
  await read();
  assert.equal(calls, 1);
});

test("audit outage keeps verified dates only, fresh price and stock, and signals unknown first dates", async (t) => {
  let failed = false;
  let more = false;
  const known = ["outage-known", "outage-fallback"];
  t.mock.method(globalThis, "fetch", async (url) => {
    const ids = more ? [...known, "outage-new"] : known;
    if (url.pathname === "/store/products")
      return Response.json({
        products: ids.map((id) => ({ id, title: id, created_at: "2026-01-01T00:00:00Z" })),
      });
    if (url.pathname === "/store/product-categories")
      return Response.json({ product_categories: [] });
    if (url.pathname === "/store/sellers") return Response.json({ sellers: [] });
    return Response.json({
      offers: ids.map((id) => ({
        id: "offer-" + id,
        seller_id: "sel_1",
        product_id: id,
        variant_id: id,
        in_stock: true,
        calculated_price: { calculated_amount: failed ? 8 : 9, currency_code: "usd" },
      })),
    });
  });
  const dates = async () => {
    if (failed) throw Error("Temporary audit connection failure");
    return new Map([["outage-known", { date: "2026-12-01T00:00:00Z", previouslyPublic: true }]]);
  };
  const read = () => catalogIndex("reg_outage", "pk_outage", undefined, undefined, dates);
  const query = parseCatalogQuery({ sort: "newest" });
  const initial = queryCatalog(await read(), query);
  assert.equal(initial.products[0].publication_at, "2026-12-01T00:00:00Z");
  failed = true;
  clearCatalogCache();
  const retained = queryCatalog(await read(), query);
  assert.equal(retained.publication_history_unavailable, undefined);
  assert.equal(retained.products[0].publication_at, "2026-12-01T00:00:00Z");
  assert.equal(retained.products[0].price, 8);
  more = true;
  clearCatalogCache();
  const unknown = queryCatalog(await read(), query);
  assert.equal(unknown.publication_history_unavailable, true);
  assert.equal(unknown.products.find(({ id }) => id === "outage-new").publication_at, null);
  const otherSort = queryCatalog(await read(), parseCatalogQuery({ sort: "price_asc" }));
  assert.equal(otherSort.count, 3);
  assert.ok(otherSort.products.every(({ price }) => price === 8));
});

test("late absence cannot erase a first-publication date verified by another region", async (t) => {
  const id = "race-publication-date";
  let price = 10;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.pathname === "/store/products")
      return Response.json({ products: [{ id, title: id, created_at: "2026-01-01T00:00:00Z" }] });
    if (url.pathname === "/store/product-categories")
      return Response.json({ product_categories: [] });
    if (url.pathname === "/store/sellers") return Response.json({ sellers: [] });
    return Response.json({
      offers: [
        {
          id: "offer-" + id,
          seller_id: "sel_1",
          product_id: id,
          variant_id: id,
          in_stock: true,
          calculated_price: { calculated_amount: price, currency_code: "usd" },
        },
      ],
    });
  });
  let releaseA;
  let startedA;
  const readyA = new Promise((resolve) => {
    startedA = resolve;
  });
  const a = catalogIndex("race_region_A", "pk_race", undefined, undefined, async () => {
    startedA();
    return new Promise((resolve) => {
      releaseA = resolve;
    });
  });
  await readyA;
  const early = "2026-12-01T00:00:00Z";
  const known = async (date) => new Map([[id, { date, previouslyPublic: true }]]);
  const b = await catalogIndex("race_region_B", "pk_race", undefined, undefined, () =>
    known(early),
  );
  assert.equal(b[0].publication_at, early);
  releaseA(new Map());
  const late = await a;
  clearCatalogCache();
  price = 8;
  const outage = await catalogIndex("race_region_B", "pk_race", undefined, undefined, async () => {
    throw Error("audit unavailable");
  });
  assert.equal(outage[0].publication_at, early);
  assert.equal(outage[0].price, 8);
  assert.equal(late[0].publication_at, early);
  clearCatalogCache();
  const later = await catalogIndex("race_region_C", "pk_race", undefined, undefined, () =>
    known("2026-12-31T00:00:00Z"),
  );
  assert.equal(later[0].publication_at, early, "A later restoration is not first publication");
});

test("novelty date cache is scoped to a single query, including invalid dates and ties", () => {
  const a = card("a", { publication_at: "2026-12-02T00:00:00Z" });
  const b = card("b", { publication_at: "2026-12-01T00:00:00Z" });
  const c = card("c", { publication_at: "invalid", created_at: "2026-12-01T00:00:00Z" });
  const ids = () =>
    queryCatalog([c, b, a], parseCatalogQuery({ sort: "newest" })).products.map((p) => p.id);
  assert.deepEqual(ids(), ["a", "b", "c"]);
  b.restocked_at = "2026-12-03T00:00:00Z";
  assert.deepEqual(ids(), ["b", "a", "c"]);
  b.restocked_at = "invalid";
  assert.deepEqual(ids(), ["a", "b", "c"]);
});

test("after a minute the previous catalog is served while one request renews it", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-02T12:00:00Z") });
  clearCatalogCache();
  let price = 10;
  let reads = 0;
  let hold = null;
  let fail = false;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.pathname === "/store/products") {
      reads++;
      if (fail) return new Response("", { status: 500 });
      await hold;
      return Response.json({ products: [{ id: "swr", title: "swr" }] });
    }
    if (url.pathname === "/store/product-categories")
      return Response.json({ product_categories: [] });
    if (url.pathname === "/store/sellers") return Response.json({ sellers: [] });
    const amount = price;
    await hold;
    return Response.json({
      offers: [
        {
          id: "offer-swr",
          seller_id: "sel_1",
          product_id: "swr",
          variant_id: "swr",
          in_stock: true,
          calculated_price: { calculated_amount: amount, currency_code: "usd" },
        },
      ],
    });
  });
  const read = async () => (await catalogIndex("reg_swr", "pk_swr"))[0].price;
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const MIN = 60_000;
  assert.equal(await read(), 10);

  // Nobody waits for the renewal, and several visits share it.
  price = 11;
  t.mock.timers.tick(2 * MIN);
  let release;
  hold = new Promise((resolve) => (release = resolve));
  assert.deepEqual(await Promise.all([read(), read(), read()]), [10, 10, 10]);
  assert.equal(catalogMaxAge("reg_swr", "pk_swr"), 0, "a browser does not keep an old list");
  assert.equal(reads, 2);
  release();
  hold = null;
  await settle();
  assert.equal(await read(), 11);
  assert.equal(reads, 2);

  // A store changes a price while the list is being renewed: that renewal is thrown away.
  t.mock.timers.tick(2 * MIN);
  hold = new Promise((resolve) => (release = resolve));
  assert.equal(await read(), 11);
  price = 12;
  clearCatalogCache();
  const fresh = read();
  release();
  hold = null;
  assert.equal(await fresh, 12);
  await settle();
  assert.equal(await read(), 12);

  // If it cannot be renewed the list stays a while, without asking on every visit…
  t.mock.timers.tick(2 * MIN);
  fail = true;
  const before = reads;
  assert.equal(await read(), 12);
  await settle();
  assert.equal(await read(), 12);
  assert.equal(reads, before + 1);
  // …but never more than ten minutes.
  t.mock.timers.tick(9 * MIN);
  await assert.rejects(read());
  fail = false;
  price = 13;
  assert.equal(await read(), 13);
});
