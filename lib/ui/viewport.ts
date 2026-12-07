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

/** Fixed-position coordinates share the layout viewport's CSS pixel space. */
export function floatingListPosition(
  anchor: AnchorBox,
  viewport: VisibleViewport,
) {
  const margin = 8;
  const gap = 6;
  const below = Math.max(
    0,
    viewport.top + viewport.height - margin - anchor.bottom - gap,
  );
  const above = Math.max(0, anchor.top - viewport.top - margin - gap);
  const upward = below < 160 && above > below;
  const width = Math.min(
    anchor.width,
    Math.max(0, viewport.width - margin * 2),
  );
  return {
    left: Math.max(
      viewport.left + margin,
      Math.min(anchor.left, viewport.left + viewport.width - margin - width),
    ),
    // Translate by the actual list height when opening upward, not its maximum.
    top: upward ? anchor.top - gap : anchor.bottom + gap,
    width,
    maxHeight: Math.min(288, upward ? above : below),
    upward,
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
