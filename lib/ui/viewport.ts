export function hasSoftKeyboard(
  layoutHeight: number,
  visibleHeight: number,
  scale: number,
  editing: boolean,
) {
  // Pinch zoom alone must not hide navigation.
  return editing && layoutHeight - visibleHeight * scale > 120;
}

export function pointInTriangle(
  point: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
) {
  const cross = (p: typeof point, q: typeof point, r: typeof point) =>
    (p.x - r.x) * (q.y - r.y) - (q.x - r.x) * (p.y - r.y);
  const area = cross(a, b, c);
  if (Math.abs(area) < 0.01) return false;
  const d = [cross(point, a, b), cross(point, b, c), cross(point, c, a)];
  return !(d.some((v) => v < 0) && d.some((v) => v > 0));
}
