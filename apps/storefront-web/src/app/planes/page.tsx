import Link from "next/link";
import type { Metadata } from "next";
import { Icon } from "@agestyles/icons";
import {
  LIMIT_KEYS,
  LIMIT_LABEL,
  MODULES,
  MODULE_GROUP_LABEL,
  limitLabel,
  type ModuleGroup,
  type PublicPlan,
} from "@agestyles/api-client/plans";
import { getPlans } from "@/lib/catalog";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Planes para vender",
  description:
    "Vende en AgeStyles: tu tienda en el marketplace, pedidos por WhatsApp y más. Desde 0 USD, prueba 30 días gratis. Paga en USD o en CUP.",
  alternates: { canonical: "/planes" },
};

/** Where a business signs up (Negocio web). */
const SIGNUP_URL = `${(process.env.NEXT_PUBLIC_BUSINESS_WEB_URL || "https://negocio.eav-labs.com").replace(/\/+$/, "")}/alta-negocio`;
const GROUPS = Object.keys(MODULE_GROUP_LABEL) as ModuleGroup[];
// A plan entitlement does not grant access to the seller-restricted AG-74 pilot.
const PUBLIC_MODULES = MODULES.filter((module) => module.key !== "pos");
const LEGACY_BUSINESS_DESCRIPTION =
  "Para crecer: dirección propia, punto de venta, agentes de venta e IA.";

function PublicPlanDescription({ plan }: { plan: PublicPlan }) {
  const description =
    plan.description === LEGACY_BUSINESS_DESCRIPTION
      ? "Para crecer: dirección propia, agentes de venta e IA."
      : plan.description;
  const showPosNotice =
    plan.modules.includes("pos") || /\bpunto de venta\b/i.test(description ?? "");
  return (
    <>
      {description ? <p className="plan-description">{description}</p> : null}
      {showPosNotice ? (
        <p className="plan-description">Punto de venta: solo en piloto, sin acceso general.</p>
      ) : null}
    </>
  );
}

/** What every plan includes: the base of the platform, never switched off. */
const BASE = [
  "Tu tienda en el marketplace de AgeStyles",
  "App de compradores incluida (Tienda)",
  "Catálogo, pedidos e inventario",
  "Enlace y código QR para compartir tu tienda",
  "Portada y secciones de tu tienda",
  "Avisos de pedidos en el móvil",
];

const usd = (value: number) => `${value.toLocaleString("es-ES", { maximumFractionDigits: 2 })} USD`;
const cup = (value: number) => `${value.toLocaleString("es-ES")} CUP`;

function Price({ plan }: { plan: PublicPlan }) {
  if (plan.custom) {
    return (
      <p className="plan-price">
        <span className="plan-price-from">desde</span> <strong>{usd(plan.price_usd ?? 0)}</strong>
        <span className="plan-price-period"> al mes</span>
      </p>
    );
  }
  if (!plan.price_usd) {
    return (
      <>
        <p className="plan-price">
          <strong>0 USD</strong>
          <span className="plan-price-period"> para siempre</span>
        </p>
        <p className="plan-price-note">Sin tarjeta y sin fecha de fin.</p>
      </>
    );
  }
  return (
    <>
      <p className="plan-price">
        <strong>{usd(plan.monthly.usd)}</strong>
        <span className="plan-price-period"> al mes</span>
      </p>
      <p className="plan-price-note">
        {plan.monthly.cup !== null ? `≈ ${cup(plan.monthly.cup)} al mes · ` : ""}
        Anual: {usd(plan.annual.usd)} (2 meses gratis)
      </p>
    </>
  );
}

/**
 * Public price list (AG-82): what each plan includes and costs, the 30-day trial and the
 * answers a business asks before signing up. Prices come from the API (the administration may
 * change them); CUP is at today's elTOQUE rate.
 */
export default async function PlansPage() {
  const { plans, trial, referral_months: referralMonths, cup_rate: rate } = await getPlans();
  const featured = plans.find((plan) => plan.id === "emprendedor")?.id ?? plans[1]?.id;

  return (
    <main className="plans-page">
      <section className="wrap plans-intro">
        <div className="breadcrumbs">
          <Link href="/">Inicio</Link>
          <span>/</span>
          <span>Planes</span>
        </div>
        <p className="eyebrow">VENDE EN AGESTYLES</p>
        <h1>Tu tienda en línea, con compradores desde el primer día.</h1>
        <p className="plans-lede">
          Publica tu catálogo en el marketplace, recibe pedidos por la plataforma o por WhatsApp y
          crece con las herramientas de cada plan. Sin comisión por venta.
        </p>
        {trial ? (
          <p className="plans-trial">
            <Icon name="check" size={16} /> Prueba {trial.days} días gratis, sin compromiso y sin
            cobro automático.
          </p>
        ) : null}
      </section>

      <section className="wrap plans-grid" aria-label="Planes">
        {plans.map((plan) => (
          <article
            key={plan.id}
            className="plan-card"
            data-featured={plan.id === featured ? "true" : undefined}
            aria-labelledby={`plan-${plan.id}`}
          >
            {plan.id === featured ? <span className="plan-badge">El más elegido</span> : null}
            <h2 id={`plan-${plan.id}`}>{plan.name}</h2>
            <Price plan={plan} />
            <PublicPlanDescription plan={plan} />
            <ul className="plan-limits">
              {LIMIT_KEYS.map((key) => (
                <li key={key}>
                  <span>{LIMIT_LABEL[key]}</span>
                  <strong>{limitLabel(plan.limits[key])}</strong>
                </li>
              ))}
            </ul>
            <ul className="plan-features">
              {PUBLIC_MODULES.filter((module) => plan.modules.includes(module.key)).map((module) => (
                <li key={module.key}>
                  <Icon name="check" size={14} /> {module.label}
                </li>
              ))}
            </ul>
            <a
              className={`btn ${plan.id === featured ? "btn-primary" : "btn-secondary"} btn-block`}
              href={plan.custom ? "mailto:hola@agestyles.com?subject=Plan%20Empresa" : SIGNUP_URL}
            >
              {plan.custom
                ? "Hablemos"
                : plan.price_usd
                  ? `Empezar con la prueba gratis`
                  : "Crear mi tienda gratis"}
            </a>
          </article>
        ))}
      </section>

      <section className="wrap plans-base" aria-labelledby="plans-base-title">
        <h2 id="plans-base-title">Todos los planes incluyen</h2>
        <ul>
          {BASE.map((item) => (
            <li key={item}>
              <Icon name="check" size={14} /> {item}
            </li>
          ))}
        </ul>
      </section>

      <section className="wrap plans-compare" aria-labelledby="plans-compare-title">
        <h2 id="plans-compare-title">Compara los planes</h2>
        <p className="plans-swipe-hint">Desliza la tabla para ver todos los planes.</p>
        <div
          className="plans-table-scroll"
          role="region"
          aria-label="Tabla comparativa"
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Función</th>
                {plans.map((plan) => (
                  <th key={plan.id} scope="col">
                    {plan.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {LIMIT_KEYS.map((key) => (
                <tr key={key}>
                  <th scope="row">{LIMIT_LABEL[key]}</th>
                  {plans.map((plan) => (
                    <td key={plan.id}>{limitLabel(plan.limits[key])}</td>
                  ))}
                </tr>
              ))}
              {GROUPS.map((group) => (
                <FeatureGroup key={group} group={group} plans={plans} />
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="wrap plans-faq" aria-labelledby="plans-faq-title">
        <h2 id="plans-faq-title">Preguntas frecuentes</h2>
        <details>
          <summary>¿Cómo pago mi plan?</summary>
          <p>
            {`Desde Negocio, en «Mi plan»: eliges el plan y si pagas un mes o un año, en USD o en CUP ${
              rate
                ? `(hoy, ${rate.toLocaleString("es-ES")} CUP por USD según elTOQUE)`
                : "al cambio del día"
            }, haces la transferencia y escribes su referencia. AgeStyles la confirma y tu plan queda activo.`}
          </p>
        </details>
        <details>
          <summary>¿Cobran comisión por cada venta?</summary>
          <p>No. Pagas solo tu plan; lo que vendes es tuyo.</p>
        </details>
        <details>
          <summary>¿Se renueva solo?</summary>
          <p>
            No. Te avisamos una semana antes de que venza y tú decides si lo renuevas. Pagar antes
            de tiempo suma al final del plan que tienes.
          </p>
        </details>
        <details>
          <summary>¿Qué pasa si no pago a tiempo?</summary>
          <p>
            Tu tienda sigue abierta con el plan Gratis. El primer mes solo te avisamos; el segundo
            se oculta la mitad de los productos que pasan del límite de Gratis y el tercero, el
            resto. Tú eliges cuáles se mantienen visibles. No se borra nada: al pagar, todo vuelve a
            verse al momento.
          </p>
        </details>
        {trial ? (
          <details>
            <summary>¿Qué incluye la prueba?</summary>
            <p>
              {trial.days} días con{" "}
              {PUBLIC_MODULES.filter((module) => trial.modules.includes(module.key))
                .map((module) => module.label.toLocaleLowerCase("es"))
                .join(", ")}
              . Al terminar pasas al plan Gratis si no eliges otro.
            </p>
          </details>
        ) : null}
        <details>
          <summary>¿Gano algo si invito a otro negocio?</summary>
          <p>
            Sí: {referralMonths === 1 ? "un mes gratis" : `${referralMonths} meses gratis`} de tu
            plan por cada negocio que se registre con tu enlace y pague su primer mes.
          </p>
        </details>
      </section>

      <section className="wrap plans-cta">
        <h2>Abre tu tienda hoy</h2>
        <p>Te registras en minutos y empiezas a vender con la prueba gratis.</p>
        <a className="btn btn-primary" href={SIGNUP_URL}>
          Crear mi tienda <Icon name="arrowRight" size={14} />
        </a>
      </section>
    </main>
  );
}

function FeatureGroup({ group, plans }: { group: ModuleGroup; plans: PublicPlan[] }) {
  const modules = PUBLIC_MODULES.filter((module) => module.group === group);
  if (!modules.length) return null;
  return (
    <>
      <tr className="plans-table-group">
        <th scope="rowgroup" colSpan={plans.length + 1}>
          {MODULE_GROUP_LABEL[group]}
        </th>
      </tr>
      {modules.map((module) => (
        <tr key={module.key}>
          <th scope="row">
            {module.label}
            <span className="plans-table-hint">{module.description}</span>
          </th>
          {plans.map((plan) => (
            <td key={plan.id}>
              {plan.modules.includes(module.key) ? (
                <span className="plans-yes" role="img" aria-label="Incluido">
                  <Icon name="check" size={16} />
                </span>
              ) : (
                <span className="plans-no" role="img" aria-label="No incluido">
                  —
                </span>
              )}
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
