/** One named element at a time, so no two catalog tiles can collide in a snapshot. */
export const SHARED_PHOTO_NAME = "ag-product-photo";

export function selectedPhotoIndex(images: string[], photo?: string | null): number {
  return photo ? Math.max(0, images.indexOf(photo)) : 0;
}

/**
 * The real same-document View Transition is optional. A missing/undecoded image, old browser,
 * reduced motion or unavailable API must open the ordinary dialog immediately.
 * Restore the source name before the new snapshot (the dialog now owns the name).
 */
export function startPhotoTransition(
  source: HTMLImageElement | undefined,
  apply: (shared: boolean) => void,
  done: () => void,
  doc: Document,
  reduced: boolean,
): ViewTransition | undefined {
  if (
    reduced ||
    !source?.isConnected ||
    !source.complete ||
    !source.naturalWidth ||
    typeof doc.startViewTransition !== "function"
  ) {
    apply(false);
    return;
  }
  const previous = source.style.viewTransitionName;
  let restored = false;
  let applied = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    source.style.viewTransitionName = previous;
  };
  try {
    source.style.viewTransitionName = SHARED_PHOTO_NAME;
    const transition = doc.startViewTransition(() => {
      restore();
      applied = true;
      apply(true);
    });
    // A browser may reject the visual transition; it must not reject navigation or leave a name.
    void transition.ready.catch(() => undefined);
    void transition.updateCallbackDone?.catch(() => undefined);
    void transition.finished
      .catch(() => undefined)
      .finally(() => {
        restore();
        if (!applied) apply(false);
        done();
      });
    return transition;
  } catch {
    restore();
    if (!applied) apply(false);
    return undefined;
  }
}
