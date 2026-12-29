/** Pure rules of hiding and archiving a product (AG-249). */
export const ARCHIVED_KEY = "agestyles_archived_at";
export const LIFECYCLE_ACTIONS = ["hide", "archive", "unarchive", "delete"] as const;
export type LifecycleAction = (typeof LIFECYCLE_ACTIONS)[number];

/** `changes: false` when it was already so: a second tap or a repeated request. */
export function lifecycleStep(
  { status, archived }: { status: string; archived: boolean },
  action: Exclude<LifecycleAction, "delete">,
): { status: "draft"; archived?: boolean; changes: boolean } | { problem: string } {
  if (status !== "published" && status !== "draft")
    return { problem: "Este producto espera la revisión de AgeStyles. Podrás hacerlo después." };
  if (action === "hide") return { status: "draft", changes: status === "published" };
  if (action === "archive")
    return { status: "draft", archived: true, changes: !archived || status === "published" };
  if (status === "published") return { problem: "Este producto ya está publicado." };
  return { status: "draft", archived: false, changes: archived };
}
