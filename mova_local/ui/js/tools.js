// tools.js — pointer drag on the overlay SVG draws a zone (box kinds) or line (line kinds) and stages it.
// Screen -> mm goes through the SVG CTM, because the overlay viewBox is the content bbox (not 0,0,W,H).
import { renderPending } from './render.js?v=2';

export const BOX_KINDS = ['no_go', 'no_mop', 'ramps', 'low_lying'];
export const LINE_KINDS = ['walls', 'passable', 'impassable', 'curtains'];
export const KIND_LABEL = {
  no_go: 'No-go zone', no_mop: 'No-mop zone', walls: 'Virtuele muur', passable: 'Drempel (door)',
  impassable: 'Drempel (dicht)', ramps: 'Oprit', curtains: 'Gordijn', low_lying: 'Laag gebied',
};

const MIN_DRAG_PX = 6; // in image pixels; smaller drags are treated as clicks
let seq = 0;

export const SPLIT_TOOL = 'split'; // draws one line and hands it to onSplit; nothing is staged

export function installTools(svg, { coords, staging, onChange, getTool, onSplit }) {
  let drag = null; // { kind, a:{x,y} mm, b:{x,y} mm, pxA, pxB, pointerId }

  function toPx(ev) {
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    return pt.matrixTransform(ctm.inverse());
  }
  const toMm = (px) => coords.pxToMm({ x: px.x, y: px.y });

  function shapeOf(kind, a, b) {
    if (LINE_KINDS.includes(kind) || kind === SPLIT_TOOL) return { kind: 'line', box: [a.x, a.y, b.x, b.y] };
    return { kind: 'rect', box: [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)] };
  }

  function clear() {
    drag = null;
    renderPending(svg, null, coords);
  }

  function onDown(ev) {
    if (ev.button !== undefined && ev.button !== 0) return;
    const kind = getTool();
    if (!BOX_KINDS.includes(kind) && !LINE_KINDS.includes(kind) && kind !== SPLIT_TOOL) return; // select: nothing to draw
    const px = toPx(ev);
    if (!px) return;
    ev.preventDefault();
    drag = { kind, pxA: px, pxB: px, a: toMm(px), b: toMm(px), pointerId: ev.pointerId };
    try { svg.setPointerCapture(ev.pointerId); } catch (_) { /* not fatal */ }
  }

  function onMove(ev) {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const px = toPx(ev);
    if (!px) return;
    drag.pxB = px;
    drag.b = toMm(px);
    renderPending(svg, shapeOf(drag.kind, drag.a, drag.b), coords);
  }

  function onUp(ev) {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const px = toPx(ev);
    if (px) { drag.pxB = px; drag.b = toMm(px); }
    const d = drag;
    try { svg.releasePointerCapture(d.pointerId); } catch (_) { /* ignore */ }
    clear();
    const dx = d.pxB.x - d.pxA.x, dy = d.pxB.y - d.pxA.y;
    const big = Math.hypot(dx, dy) >= MIN_DRAG_PX
      && (LINE_KINDS.includes(d.kind) || d.kind === SPLIT_TOOL || (Math.abs(dx) >= MIN_DRAG_PX && Math.abs(dy) >= MIN_DRAG_PX));
    if (!big) return;
    const box = shapeOf(d.kind, d.a, d.b).box.map(Math.round);
    if (d.kind === SPLIT_TOOL) { if (onSplit) onSplit(box); return; }
    staging.add({
      id: 'e' + (++seq), kind: d.kind, payload: { item: { box } },
      label: KIND_LABEL[d.kind] || d.kind, destructive: false,
    });
    if (onChange) onChange();
  }

  function onCancel(ev) {
    if (drag && ev.pointerId === drag.pointerId) clear();
  }
  function onKey(ev) {
    if (ev.key === 'Escape' && drag) clear();
  }

  svg.style.touchAction = 'none';
  svg.addEventListener('pointerdown', onDown);
  svg.addEventListener('pointermove', onMove);
  svg.addEventListener('pointerup', onUp);
  svg.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey);

  return {
    cancel: clear,
    destroy() {
      svg.removeEventListener('pointerdown', onDown);
      svg.removeEventListener('pointermove', onMove);
      svg.removeEventListener('pointerup', onUp);
      svg.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
    },
  };
}
