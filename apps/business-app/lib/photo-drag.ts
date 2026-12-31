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
