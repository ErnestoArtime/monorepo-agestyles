/** The gallery uses square, non-shrinking thumbnails and a fixed gap. */
export const PHOTO_THUMB_SIZE = 56;
export const PHOTO_THUMB_GAP = 8;

export function photoColumns(width: number) {
  return Math.max(1, Math.floor((width + PHOTO_THUMB_GAP) / (PHOTO_THUMB_SIZE + PHOTO_THUMB_GAP)));
}

export function photoSlot(index: number, columns: number) {
  "worklet";
  const pitch = PHOTO_THUMB_SIZE + PHOTO_THUMB_GAP;
  return { x: (index % columns) * pitch, y: Math.floor(index / columns) * pitch };
}

/** Find the nearest actual photo, never the add button or an empty slot on a wrapped row. */
export function photoDragTarget(
  from: number,
  dx: number,
  dy: number,
  count: number,
  columns: number,
) {
  "worklet";
  const origin = photoSlot(from, columns);
  let closest = from;
  let distance = dx * dx + dy * dy;
  for (let index = 0; index < count; index++) {
    const slot = photoSlot(index, columns);
    const x = slot.x - origin.x - dx;
    const y = slot.y - origin.y - dy;
    const candidate = x * x + y * y;
    if (candidate < distance) {
      closest = index;
      distance = candidate;
    }
  }
  return closest;
}

/** Unmoved photos slide one slot to make room for the dragged photo. */
export function displacedPhotoIndex(index: number, from: number, to: number) {
  "worklet";
  if (from < to && index > from && index <= to) return index - 1;
  if (from > to && index >= to && index < from) return index + 1;
  return index;
}

export function photoGridHeight(count: number, columns: number) {
  const rows = Math.ceil(count / columns);
  return rows === 0 ? 0 : rows * (PHOTO_THUMB_SIZE + PHOTO_THUMB_GAP) - PHOTO_THUMB_GAP;
}

export function photoDragIdentity(scope: string, order: readonly string[]) {
  "worklet";
  return JSON.stringify([scope, order]);
}

/** Keep the original identity-to-index mapping even after React commits the new order. */
export function photoOrderAfterDrop(order: readonly string[], from: number, to: number) {
  "worklet";
  const next = [...order];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** Absolute positions share a stable origin, independent of React's changing child order.
 * The released photo starts at the exact pointer position relative to its new slot and
 * settles to zero offset. Its neighbours have zero relative offset from the first frame.
 * With reduced motion the caller uses progress=1 immediately.
 */
export function photoDropFrame(
  index: number,
  from: number,
  to: number,
  dx: number,
  dy: number,
  columns: number,
  progress: number,
) {
  "worklet";
  const lifted = index === from;
  const target = photoSlot(lifted ? to : displacedPhotoIndex(index, from, to), columns);
  const origin = photoSlot(index, columns);
  const remaining = 1 - Math.max(0, Math.min(1, progress));
  const offsetX = lifted && remaining > 0 ? (origin.x + dx - target.x) * remaining : 0;
  const offsetY = lifted && remaining > 0 ? (origin.y + dy - target.y) * remaining : 0;
  return { x: target.x + offsetX, y: target.y + offsetY, offsetX, offsetY };
}

/** React may render either order during the same native animation. Use the frozen order for
 * both, but refuse to apply it after another edit, reload or grid-width change.
 */
export function photoDragOriginalIndex(
  url: string,
  currentIdentity: string,
  sourceIdentity: string,
  acceptedIdentity: string,
  sourceOrder: readonly string[],
) {
  "worklet";
  return sourceIdentity === currentIdentity || acceptedIdentity === currentIdentity
    ? sourceOrder.indexOf(url)
    : -1;
}
