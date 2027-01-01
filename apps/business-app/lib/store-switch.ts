import type { AppSection, SectionGroup } from "./sections";

/** The section of the menu a page belongs to, or null for the ones outside it (AG-304). */
export const sectionOf = (path: string, groups: SectionGroup[]): AppSection | null =>
  groups.flatMap(({ items }) => items).find(({ match }) => match(path)) ?? null;

/** The same section in another store, when there it exists for that person. */
export const sameSection = (section: AppSection | null, groups: SectionGroup[]) =>
  groups.flatMap(({ items }) => items).find(({ href }) => href === section?.href) ?? null;

/** The pages that stay open behind the others; the rest are closed when the store changes. */
export const isTab = (path: string) => /^\/?$|^\/(orders|products|inventory|team|more)$/.test(path);
