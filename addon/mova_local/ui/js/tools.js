// tools.js — pointer drag on the overlay SVG draws a zone (box kinds) or line (line kinds) and stages it.
// Screen -> mm goes through the SVG CTM, because the overlay viewBox is the content bbox (not 0,0,W,H).
import { renderPending } from './render.js?v=2';
import { FURNITURE } from './catalog.js?v=2';

export const BOX_KINDS = ['no_go', 'no_mop', 'ramps', 'low_lying'];
export const LINE_KINDS = ['walls', 'passable', 'impassable', 'curtains'];
export const KIND_LABEL = {
  no_go: 'No-go zone', no_mop: 'No-mop zone', walls: 'Virtuele muur', passable: 'Drempel (door)',
  impassable: 'Drempel (dicht)', ramps: 'Oprit', curtains: 'Gordijn', low_lying: 'Laag gebied',
};

const MIN_DRAG_PX = 6; // in image pixels; smaller drags are treated as clicks
let seq = 0;

export const SPLIT_TOOL = 'split'; // draws one line and hands it to onSplit; nothing is staged
export const CARPET_TOOL = 'carpet'; // drag a box: stages a carpet add (rect, or the ellipse inside the box)
export const FURNITURE_TOOL = 'furniture'; // click: place; drag an existing item: move

// A carpet ellipse is cx, cy, rx, ry (radii at least 1 mm) from the box it is drawn in (mapedit.carpet_item).
const ellipse = (b) => [Math.round((b[0] + b[2]) / 2), Math.round((b[1] + b[3]) / 2),
  Math.max(1, Math.round((b[2] - b[0]) / 2)), Math.max(1, Math.round((b[3] - b[1]) / 2))];

export function installTools(svg, { coords, staging, onChange, getTool, onSplit, getOpts, getFurniture, getBusy }) {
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
    if (getBusy && getBusy()) return; // an apply / destructive run is in progress: ignore draws
    const kind = getTool();
    if (!BOX_KINDS.includes(kind) && !LINE_KINDS.includes(kind) && kind !== SPLIT_TOOL
      && kind !== CARPET_TOOL && kind !== FURNITURE_TOOL) return; // select: nothing to draw
    const px = toPx(ev);
    if (!px) return;
    ev.preventDefault();
    drag = { kind, pxA: px, pxB: px, a: toMm(px), b: toMm(px), pointerId: ev.pointerId };
    if (kind === FURNITURE_TOOL) {
      const f = ev.target && ev.target.closest ? ev.target.closest('[data-furniture]') : null;
      if (f) drag.furn = Number(f.getAttribute('data-furniture'));
    }
    try { svg.setPointerCapture(ev.pointerId); } catch (_) { /* not fatal */ }
  }

  const furnRow = (id) => ((getFurniture && getFurniture()) || []).find((f) => f.id === id) || null;

  function stageFurniture(d) {
    const dx = d.pxB.x - d.pxA.x, dy = d.pxB.y - d.pxA.y;
    const click = Math.hypot(dx, dy) < MIN_DRAG_PX;
    if (d.furn !== undefined) { // move an existing item
      const row = furnRow(d.furn);
      const items = staging.items ? staging.items() : [];
      if (click || !row || !row.name || row.edit_type === 3 || items.some((e) => e.id === 'fr-' + d.furn)) return;
      const x = Math.round(row.x + d.b.x - d.a.x), y = Math.round(row.y + d.b.y - d.a.y);
      staging.remove('fm-' + d.furn); // a later drag replaces the earlier one
      staging.add({ id: 'fm-' + d.furn, kind: 'furniture', label: 'Meubel verplaatsen',
        payload: { op: 'move', item: { id: d.furn, x, y }, box: [row.x0 + x - row.x, row.y0 + y - row.y, row.x1 + x - row.x, row.y1 + y - row.y] } });
    } else { // place a new one where it was clicked
      if (!click) return;
      const t = FURNITURE.find((f) => f[0] === ((getOpts && getOpts().furnType) || 1)) || FURNITURE[0];
      const x = Math.round(d.b.x), y = Math.round(d.b.y);
      staging.add({ id: 'e' + (++seq), kind: 'furniture', label: 'Meubel: ' + t[1],
        payload: { op: 'add', item: { type: t[0], x, y }, box: [x - t[2] / 2, y - t[3] / 2, x + t[2] / 2, y + t[3] / 2] } });
    }
    if (onChange) onChange();
  }

  function onMove(ev) {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const px = toPx(ev);
    if (!px) return;
    drag.pxB = px;
    drag.b = toMm(px);
    if (drag.kind === FURNITURE_TOOL) {
      const row = drag.furn !== undefined ? furnRow(drag.furn) : null;
      if (row) {
        const dx = drag.b.x - drag.a.x, dy = drag.b.y - drag.a.y;
        renderPending(svg, { kind: 'rect', box: [row.x0 + dx, row.y0 + dy, row.x1 + dx, row.y1 + dy] }, coords);
      }
      return;
    }
    renderPending(svg, shapeOf(drag.kind === CARPET_TOOL ? 'rect' : drag.kind, drag.a, drag.b), coords);
  }

  function onUp(ev) {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const px = toPx(ev);
    if (px) { drag.pxB = px; drag.b = toMm(px); }
    const d = drag;
    try { svg.releasePointerCapture(d.pointerId); } catch (_) { /* ignore */ }
    clear();
    if (d.kind === FURNITURE_TOOL) { stageFurniture(d); return; }
    const dx = d.pxB.x - d.pxA.x, dy = d.pxB.y - d.pxA.y;
    const big = Math.hypot(dx, dy) >= MIN_DRAG_PX
      && (LINE_KINDS.includes(d.kind) || d.kind === SPLIT_TOOL || (Math.abs(dx) >= MIN_DRAG_PX && Math.abs(dy) >= MIN_DRAG_PX));
    if (!big) return;
    const box = shapeOf(d.kind, d.a, d.b).box.map(Math.round);
    if (d.kind === SPLIT_TOOL) { if (onSplit) onSplit(box); return; }
    if (d.kind === CARPET_TOOL) {
      const o = (getOpts && getOpts().carpet) || {};
      const shape = o.shape === 'ellipse' ? 'ellipse' : 'rect';
      staging.add({
        id: 'e' + (++seq), kind: 'carpet', label: 'Tapijt',
        payload: { op: 'add', box, item: { shape, coords: shape === 'ellipse' ? ellipse(box) : box,
          type: o.type || 6, tassels: (o.tassels || [0, 0, 0, 0]).slice(), tassel_length: o.tassel_length || 0 } },
      });
      if (onChange) onChange();
      return;
    }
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
