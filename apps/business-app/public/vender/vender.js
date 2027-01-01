/* Prices and limits come from the API, so the administration changes them in one place. */
(function () {
  const { api, key } = document.currentScript.dataset;
  const LABELS = {
    delivery: "Tarifas de entrega por municipio o distancia",
    whatsapp_catalog: "Pedidos por WhatsApp",
    coupons: "Cupones",
    referrals: "Premio por invitar negocios",
    store_design: "Diseño propio de tu tienda",
    subdomain: "Dirección web propia",
    analytics: "Análisis de ventas y visitas",
    sales_agents: "Gestores y ventas en mano, también sin internet",
    ai_studio: "Fotos y textos con ayuda de IA",
    catalog_import: "Importar desde Excel",
  };
  // «Punto de venta» is a pilot for one store: not announced until it opens (AG-74).
  const BEST = "negocio";
  const list = document.getElementById("lista");
  const number = (value) => value.toLocaleString("es-ES", { useGrouping: "always" });
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  // An invitation («?ref=») goes on to the registration.
  const ref = new URLSearchParams(location.search).get("ref");
  const signup = "/alta-negocio" + (ref ? "?ref=" + encodeURIComponent(ref) : "");
  for (const link of document.querySelectorAll("[data-signup]")) link.href = signup;

  const count = (value, one, many, all) =>
    value === null ? all : number(value) + " " + (value === 1 ? one : many);

  let deliveryRates = false;

  function price(plan, period) {
    const node = el("p", "price");
    if (!plan.price_usd) {
      node.append("Gratis", el("small", "", "para siempre"));
      return node;
    }
    const { usd, cup } = plan[period];
    const from = plan.custom ? "Desde " : "";
    const every = period === "annual" ? " al año" : " al mes";
    node.append(from + (cup === null ? number(usd) + " USD" : number(cup) + " CUP"));
    node.append(el("small", "", (cup === null ? "" : number(usd) + " USD") + every));
    return node;
  }

  function card(plan, previous, period) {
    const node = el("article", "plan" + (plan.id === BEST ? " best" : ""));
    if (plan.id === BEST) node.append(el("span", "tag", "Recomendado"));
    node.append(el("h3", "", plan.name), price(plan, period));
    const items = el("ul");
    const { products, images_per_product: photos, members } = plan.limits;
    const lines = [
      count(products, "producto", "productos", "Productos sin límite"),
      count(photos, "foto por producto", "fotos por producto", "Fotos sin límite"),
      members === 1 ? "Solo tú" : count(members, "", "personas en el equipo", "Equipo sin límite"),
    ];
    const had = previous ? previous.modules : [];
    if (previous && had.length > 2 && had.every((module) => plan.modules.includes(module)))
      lines.push("Todo lo de " + previous.name);
    const extra = plan.modules.filter(
      (module) =>
        LABELS[module] &&
        // With one fixed price per store the plan adds nothing to the delivery (AG-304).
        (module !== "delivery" || deliveryRates) &&
        !(lines.length > 3 && had.includes(module)),
    );
    for (const line of [...lines, ...extra.map((module) => LABELS[module])])
      items.append(el("li", "", line));
    const link = el("a", "btn", plan.custom ? "Escribirnos" : "Crear mi tienda");
    link.href = plan.custom ? "mailto:hola@agestyles.com?subject=Plan%20Empresa" : signup;
    node.append(items, link);
    return node;
  }

  function show(data) {
    deliveryRates = data.own_delivery_rates === true;
    const period = document.querySelector("[name=periodo]:checked").value;
    const grid = el("div", "plans");
    data.plans.forEach((plan, index) => grid.append(card(plan, data.plans[index - 1], period)));
    list.replaceChildren(grid);
  }

  async function load() {
    try {
      const response = await fetch(api + "/store/agestyles/plans", {
        headers: { "x-publishable-api-key": key },
      });
      if (!response.ok) throw new Error(String(response.status));
      const data = await response.json();
      if (data.trial)
        document.getElementById("prueba").textContent =
          `Tu tienda nueva prueba ${data.trial.days} días el plan Emprendedor con ayuda de IA, sin pagar. ` +
          "Después sigue en Gratis o eliges otro. Sin comisión por venta en ningún plan.";
      if (data.cup_rate)
        document.getElementById("tasa").textContent =
          `Precios fijados en USD. Puedes pagar en CUP al cambio del día: hoy, 1 USD = ${number(data.cup_rate)} CUP.`;
      const period = document.querySelector(".period");
      period.hidden = false;
      period.addEventListener("change", () => show(data));
      show(data);
    } catch {
      const retry = el("button", "btn ghost", "Volver a intentarlo");
      retry.type = "button";
      retry.addEventListener("click", load);
      const text = el("p", "wait", "No se pudieron cargar los planes. Revisa tu conexión. ");
      list.replaceChildren(text, retry);
    }
  }
  void load();
})();
