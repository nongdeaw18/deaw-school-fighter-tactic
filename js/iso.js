// Orthographic diamond projection (2.5D) or direct 2D coordinates.
export function control(x, y, viewMode = "2.5d") {
  if (viewMode === "2d") return [x, y];
  const u = x * 0.5 - y,
    v = (y + x * 0.5) / 0.83,
    d = Math.hypot(u, v) || 1,
    f = Math.min(1, Math.hypot(x, y)) / d;
  return [u * f, v * f];
}
export const project = (x, y) => [(x + y) * 0.83, (y - x) * 0.415];
export function camera(m, me) {
  if ((m.resolvedViewMode || m.stage?.viewMode || m.cfg?.settings?.viewMode) === "2d") {
    return {
      ox: 0,
      oy: 0,
      point(a) {
        return {
          ...a,
          x: a.x,
          y: a.y,
          fx: a.fx || 0,
          fy: a.fy || 0,
          facing: Math.abs(a.fx) > 0.05 ? Math.sign(a.fx) : a.facing,
        };
      },
    };
  }
  const end = m.stage.bounds.maxX;
  const b = m.stage.bounds,
    span = end - b.minX + b.maxY - b.minY;
  const sx = 1100 / (span * 0.83),
    sy = 349 / (span * 0.415);
  const ox = 90 - (b.minX + b.minY) * 0.83 * sx,
    oy = 310 - (b.minY - end) * 0.415 * sy;
  function point(a) {
    const [u, v] = project(a.x, a.y),
      [fx, fy] = project(a.fx || 0, a.fy || 0),
      s = Math.hypot(fx * sx, fy * sy) || 1;
    return {
      ...a,
      x: u * sx + ox,
      y: v * sy + oy,
      fx: (fx * sx) / s,
      fy: (fy * sy) / s,
      facing: Math.abs(fx) > 0.05 ? Math.sign(fx) : a.facing,
    };
  }
  return { ox, oy, point };
}
