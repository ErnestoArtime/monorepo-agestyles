import Link from "next/link";
import { specSearchParams, type SpecificationFacet } from "@/lib/catalog-specs";

/**
 * Filters by characteristic of the selected category (AG-124): one row of chips per
 * filterable field of its family. Plain links, so they work without JavaScript and can be
 * shared; choosing a value again removes it.
 */
export function SpecificationFilters({
  facets,
  specs,
  category,
  searchTerm,
}: {
  facets: SpecificationFacet[];
  specs: Record<string, string>;
  category: string;
  searchTerm?: string;
}) {
  if (!facets.length) return null;
  const href = (next: Record<string, string>) => {
    const params = new URLSearchParams();
    if (searchTerm) params.set("q", searchTerm);
    params.set("category", category);
    specSearchParams(params, next);
    return `/?${params.toString()}#catalogo`;
  };
  const chosen = Object.keys(specs).length;
  return (
    <div className="spec-filters" role="group" aria-label="Filtrar por características">
      {facets.map((facet) => {
        const current = specs[facet.key];
        return (
          <nav className="spec-filter" key={facet.key} aria-label={facet.key}>
            <span className="spec-filter-label">{facet.key}</span>
            {facet.values.map((entry) => {
              const active = current?.toLowerCase() === entry.value.toLowerCase();
              const next = { ...specs };
              if (active) delete next[facet.key];
              else next[facet.key] = entry.value;
              return (
                <Link
                  key={entry.value}
                  href={href(next)}
                  scroll={false}
                  className={active ? "chip is-active" : "chip"}
                  aria-current={active ? "true" : undefined}
                >
                  {entry.value}
                  {facet.unit_symbol ? ` ${facet.unit_symbol}` : ""}{" "}
                  <span className="spec-count">({entry.count})</span>
                </Link>
              );
            })}
          </nav>
        );
      })}
      {chosen ? (
        <Link className="text-link spec-clear" href={href({})} scroll={false}>
          Quitar {chosen === 1 ? "el filtro" : `los ${chosen} filtros`}
        </Link>
      ) : null}
    </div>
  );
}
