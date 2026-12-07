export type VisibleViewport = {
  top: number;
  left: number;
  width: number;
  height: number;
};
export type AnchorBox = {
  top: number;
  bottom: number;
  left: number;
  width: number;
};

/**
 * Fixed-position coordinates for a suggestion list glued under its field.
 * Always opens downward (Wecasa-style). The soft keyboard may cover the lower
 * rows; top matches stay readable and tappable next to the input.
 */
export function floatingListPosition(
  anchor: AnchorBox,
  viewport: VisibleViewport,
) {
  const margin = 8;
  const gap = 6;
  const width = Math.min(
    anchor.width,
    Math.max(0, viewport.width - margin * 2),
  );
  return {
    left: Math.max(
      viewport.left + margin,
      Math.min(anchor.left, viewport.left + viewport.width - margin - width),
    ),
    top: anchor.bottom + gap,
    width,
    // Keep a usable list height even when the keyboard shrinks the visual
    // viewport — do not flip above the field.
    maxHeight: 288,
    upward: false,
  };
}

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
