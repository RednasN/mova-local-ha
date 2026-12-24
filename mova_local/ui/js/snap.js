// snap.js
const STEP = 100;      // 10 cm in mm
const LIMIT = 5000;    // 5 m in mm

export function snapWall(originMm, deltaMm) {
  let d = Math.max(-LIMIT, Math.min(LIMIT, deltaMm));
  const pos = originMm + d;
  return Math.round(pos / STEP) * STEP;
}
