/** Where a photo stays while it is enlarged (AG-256): `x`/`y` move it from the centre. */
export type Zoom = { scale: number; x: number; y: number };
export const FIT: Zoom = { scale: 1, x: 0, y: 0 };
export const MAX_ZOOM = 5;
type Size = { width: number; height: number };

/** Never smaller than the screen nor dragged out of it. */
export function clampZoom({ scale, x, y }: Zoom, { width, height }: Size): Zoom {
  const next = Math.min(MAX_ZOOM, Math.max(1, scale));
  const limit = (value: number, side: number) => {
    const room = ((next - 1) * side) / 2;
    return Math.min(room, Math.max(-room, value)) || 0;
  };
  return { scale: next, x: limit(x, width), y: limit(y, height) };
}

/** Enlarges keeping under the fingers the point they were on, measured from the top left. */
export function zoomAt(from: Zoom, scale: number, focal: { x: number; y: number }, size: Size) {
  const next = Math.min(MAX_ZOOM, Math.max(1, scale));
  const ratio = next / from.scale;
  const fx = focal.x - size.width / 2;
  const fy = focal.y - size.height / 2;
  return clampZoom(
    { scale: next, x: fx - (fx - from.x) * ratio, y: fy - (fy - from.y) * ratio },
    size,
  );
}
