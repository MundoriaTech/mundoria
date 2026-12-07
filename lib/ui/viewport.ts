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
 * Always opens downward (Wecasa-style). Flipping above/below as the soft
 * keyboard resized was what made the booking address popup jump around.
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
  // Stay lined up with the field. Only nudge horizontally when the field
  // itself sits outside the visible visual viewport (pinch-zoom / overscroll).
  const minLeft = viewport.left + margin;
  const maxLeft = viewport.left + viewport.width - margin - width;
  const left =
    maxLeft >= minLeft
      ? Math.min(Math.max(anchor.left, minLeft), maxLeft)
      : minLeft;

  return {
    left,
    top: anchor.bottom + gap,
    width,
    // Keep a stable, usable height even when the keyboard shrinks the visual
    // viewport. Top matches stay tappable next to the input.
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
