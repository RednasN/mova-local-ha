// coords.js
// mm <-> map-image pixel transform, same formula as backend mapimg.calibration:
//   px.x = (vx - left) / grid * scale
//   px.y = (top + height*grid - vy) / grid * scale   (image flipped vertically)
// api/map provides { left, top, grid, height, scale }. Kept float for smooth drawing.
export function makeTransform(map) {
  const { left, top, grid, height, scale } = map || {};
  for (const [k, v] of Object.entries({ left, top, grid, height, scale })) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new Error('coords: missing or invalid map field: ' + k);
    }
  }
  if (grid <= 0 || scale <= 0) throw new Error('coords: grid and scale must be positive');
  const topEdge = top + height * grid;
  function mmToPx(mm) {
    return { x: (mm.x - left) / grid * scale, y: (topEdge - mm.y) / grid * scale };
  }
  function pxToMm(px) {
    return { x: left + px.x * grid / scale, y: topEdge - px.y * grid / scale };
  }
  return { mmToPx, pxToMm };
}
