// render.js - view layer: draws the map image URL helper and the SVG overlay.
// Pure of network calls; main.js feeds in the api/map result and a coords transform.
// The overlay's viewBox is the map image's pixel space (width*scale x height*scale), so the
// SVG scales with the <img> and every shape is placed through t.mmToPx (robot mm -> image px).
const NS = 'http://www.w3.org/2000/svg';

export function mapImageUrl(map) {
  return 'api/map/image?map=' + encodeURIComponent(map.map_id) + '&v=' + Date.now();
}

function el(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, String(v));
  if (parent) parent.appendChild(n);
  return n;
}
function group(svg, cls) { return el('g', { class: cls }, svg); }

function num(v) { return typeof v === 'number' && Number.isFinite(v); }
// [x0,y0,x1,y1] in mm, or null when absent / not numeric
function boxOf(b) {
  if (!Array.isArray(b) || b.length < 4 || !b.slice(0, 4).every(num)) return null;
  return b;
}
function itemBox(o) {
  if (!o) return null;
  if (num(o.x0) && num(o.y0) && num(o.x1) && num(o.y1)) return [o.x0, o.y0, o.x1, o.y1];
  return boxOf(o.box);
}
function pts(t, list) {
  return list.map((p) => { const q = t.mmToPx(p); return q.x + ',' + q.y; }).join(' ');
}
function boxPoly(b) {
  const [x0, y0, x1, y1] = b;
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}
function drawPoly(parent, t, b, cls, data) {
  const p = el('polygon', { points: pts(t, boxPoly(b)), class: cls }, parent);
  for (const [k, v] of Object.entries(data || {})) if (v !== undefined && v !== null) p.setAttribute('data-' + k, v);
  return p;
}
function drawLine(parent, t, b, cls, data) {
  const a = t.mmToPx({ x: b[0], y: b[1] }), c = t.mmToPx({ x: b[2], y: b[3] });
  const l = el('line', { x1: a.x, y1: a.y, x2: c.x, y2: c.y, class: cls }, parent);
  for (const [k, v] of Object.entries(data || {})) if (v !== undefined && v !== null) l.setAttribute('data-' + k, v);
  return l;
}

// kind -> [css class, shape]. Shape 'line' draws x0,y0 -> x1,y1; 'box' draws the rectangle.
const LISTS = {
  no_go: ['ov-nogo', 'box'], no_mop: ['ov-nomop', 'box'], walls: ['ov-vwall', 'line'],
  passable: ['ov-passable', 'line'], impassable: ['ov-impassable', 'line'], ramps: ['ov-ramp', 'box'],
  curtains: ['ov-curtain', 'line'], low_lying: ['ov-lowlying', 'box'],
};

// short on-map labels so the user can tell markers apart
const MARK_LABEL = {
  no_go: 'No-go', no_mop: 'No-mop', walls: 'Muur', passable: 'Drempel', impassable: 'Drempel ✕',
  ramps: 'Oprit', curtains: 'Gordijn', low_lying: 'Laag', carpet: 'Tapijt', furniture: 'Meubel',
};
// place a small label at a shape's centre (box) or midpoint (line)
function drawLabel(parent, t, b, text, extraCls) {
  const c = t.mmToPx({ x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 });
  const tx = el('text', { x: c.x, y: c.y, class: 'ov-mark-label' + (extraCls ? ' ' + extraCls : ''),
    'text-anchor': 'middle', 'dominant-baseline': 'central' }, parent);
  tx.textContent = text;
  return tx;
}

// content bounding box in image pixels: rooms + floor plan + charger/robot, so the view
// crops to the explored area instead of the full (mostly empty) robot map grid.
function contentBBoxPx(map, t) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, any = false;
  const addMm = (x, y) => {
    const q = t.mmToPx({ x, y });
    if (q.x < minX) minX = q.x; if (q.y < minY) minY = q.y;
    if (q.x > maxX) maxX = q.x; if (q.y > maxY) maxY = q.y; any = true;
  };
  const addBox = (b) => { addMm(b[0], b[1]); addMm(b[2], b[3]); };
  for (const r of map.rooms || []) { const b = itemBox(r); if (b) addBox(b); }
  const fp = map.floor_plan;
  if (fp) {
    for (const r of fp.rooms || []) for (const w of r.walls || []) { const b = itemBox(w); if (b) addBox(b); }
    for (const d of fp.doors || []) { const b = itemBox(d); if (b) addBox(b); }
  }
  for (const k of ['charger', 'robot']) { const p = map[k]; if (p && num(p.x) && num(p.y)) addMm(p.x, p.y); }
  return any ? { minX, minY, maxX, maxY } : null;
}

export function renderMap(svg, map, t, opts) {
  svg.replaceChildren();
  if (!map || !map.map) return;
  const W = map.width * map.scale, H = map.height * map.scale;
  const full = num(map.width) && num(map.height) && num(map.scale);

  // the map PNG, drawn inside the SVG so image and overlays share one viewBox and crop together
  if (full) {
    el('image', { href: mapImageUrl(map), x: 0, y: 0, width: W, height: H,
      preserveAspectRatio: 'none', class: 'ov-map-img' }, svg);
  }

  // crop the view to the content (explored area) with a small margin, clamped to the image bounds
  const bb = full ? contentBBoxPx(map, t) : null;
  if (bb) {
    const mx = Math.max(24, (bb.maxX - bb.minX) * 0.04), my = Math.max(24, (bb.maxY - bb.minY) * 0.04);
    const x0 = Math.max(0, bb.minX - mx), y0 = Math.max(0, bb.minY - my);
    const x1 = Math.min(W, bb.maxX + mx), y1 = Math.min(H, bb.maxY + my);
    svg.setAttribute('viewBox', x0 + ' ' + y0 + ' ' + (x1 - x0) + ' ' + (y1 - y0));
  } else if (full) {
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  }

  // rooms: polygon from the mapimg box; a room without pixels has null coordinates and is skipped
  const rooms = group(svg, 'ov-rooms');
  const labels = group(svg, 'ov-room-labels');
  for (const room of map.rooms || []) {
    const b = itemBox(room);
    if (!b) continue;
    const cls = 'ov-room' + (room.hidden ? ' is-hidden' : '');
    drawPoly(rooms, t, b, cls, { room: room.id, type: room.type });
    const c = num(room.x) && num(room.y) ? { x: room.x, y: room.y } : { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 };
    const q = t.mmToPx(c);
    const tx = el('text', { x: q.x, y: q.y, class: 'ov-room-label', 'text-anchor': 'middle', 'data-room': room.id }, labels);
    tx.textContent = room.name || ('Room ' + room.id);
  }

  // floor plan: closed wall chains per room, plus doors (Segment: x0,y0,x1,y1 = where it is now)
  const fp = map.floor_plan;
  if (fp) {
    const g = group(svg, 'ov-floorplan');
    for (const r of fp.rooms || []) {
      (r.walls || []).forEach((w, i) => {
        const b = itemBox(w);
        if (b) drawLine(g, t, b, 'ov-wall', { room: r.id, wall: i });
      });
    }
    (fp.doors || []).forEach((d, i) => {
      const b = itemBox(d);
      if (b) drawLine(g, t, b, 'ov-door', { door: i });
    });
  }

  // zones / virtual walls etc: lists[kind] = [{box, raw}] | null; fall back to the plain top-level boxes
  const lists = map.lists || {};
  for (const [kind, [cls, shape]] of Object.entries(LISTS)) {
    let items = lists[kind];
    if (!Array.isArray(items)) {
      const plain = map[kind];
      items = Array.isArray(plain) ? plain.map((box) => ({ box })) : null;
    }
    if (!items) continue;
    const g = group(svg, 'ov-list ov-list-' + kind);
    items.forEach((it, i) => {
      const b = itemBox(it);
      if (!b) return;
      const shapeEl = (shape === 'line' ? drawLine : drawPoly)(g, t, b, cls, { kind, index: i });
      if (opts && opts.isRemoved && opts.isRemoved(kind, i)) shapeEl.classList.add('is-removed');
      drawLabel(g, t, b, MARK_LABEL[kind] || kind);
    });
  }

  // carpets ({id, shape 0 rect|1 ellipse, type, box, raw}); absent/null hides
  if (Array.isArray(map.carpets)) {
    const g = group(svg, 'ov-carpets');
    for (const c of map.carpets) {
      const b = itemBox(c);
      if (!b) continue;
      if (c.shape === 1) {
        const a = t.mmToPx({ x: b[0], y: b[1] }), d = t.mmToPx({ x: b[2], y: b[3] });
        el('ellipse', { cx: (a.x + d.x) / 2, cy: (a.y + d.y) / 2, rx: Math.abs(d.x - a.x) / 2, ry: Math.abs(d.y - a.y) / 2,
          class: 'ov-carpet', 'data-carpet': c.id }, g);
      } else {
        drawPoly(g, t, b, 'ov-carpet', { carpet: c.id });
      }
      drawLabel(g, t, b, MARK_LABEL.carpet);
    }
  }

  // furniture (x0..y1 box, id = index in funiture_info); absent/null hides
  if (Array.isArray(map.furniture)) {
    const g = group(svg, 'ov-furniture');
    for (const f of map.furniture) {
      const b = itemBox(f);
      if (b) { drawPoly(g, t, b, 'ov-furn' + (f.hidden ? ' is-hidden' : ''), { furniture: f.id }); drawLabel(g, t, b, MARK_LABEL.furniture); }
    }
  }

  // charger and robot markers ({x, y, a} | null)
  for (const [key, cls] of [['charger', 'ov-charger'], ['robot', 'ov-robot']]) {
    const p = map[key];
    if (p && num(p.x) && num(p.y)) {
      const q = t.mmToPx(p);
      el('circle', { cx: q.x, cy: q.y, r: 7, class: cls }, svg);
    }
  }

  // pending shapes are drawn into this group by renderPending (kept across redraws of the rest)
  group(svg, 'ov-pending');
}

// staged (not-yet-applied) edits: draw each one as a persistent pending shape, so a staged
// zone stays visible on the map until Apply. Kept in its own group across list redraws.
export function renderStaged(svg, items, t) {
  let g = svg.querySelector('g.ov-staged');
  if (!g) g = group(svg, 'ov-staged');
  g.replaceChildren();
  // carpets/furniture staged for removal: dim the committed shape (class is re-derived on every call)
  svg.querySelectorAll('[data-carpet].is-removed, [data-furniture].is-removed').forEach((n) => n.classList.remove('is-removed'));
  for (const e of items || []) {
    if (e && e.payload && e.payload.op === 'remove' && (e.kind === 'carpet' || e.kind === 'furniture')) {
      const n = svg.querySelector('[data-' + e.kind + '="' + e.payload.id + '"]');
      if (n) n.classList.add('is-removed');
      continue;
    }
    const b = boxOf(e && e.payload && ((e.payload.item && e.payload.item.box) || e.payload.box));
    if (!b) continue;
    const shape = (LISTS[e.kind] && LISTS[e.kind][1]) || 'box';
    if (shape === 'line') drawLine(g, t, b, 'ov-pending-shape ov-pending-line', { staged: e.id });
    else drawPoly(g, t, b, 'ov-pending-shape', { staged: e.id });
    drawLabel(g, t, b, MARK_LABEL[e.kind] || e.kind, 'ov-mark-label-staged');
  }
}

// shape (mm): {kind:'rect', box:[x0,y0,x1,y1]} | {kind:'line', box:[...]} | {kind:'poly', points:[{x,y}...]}
// A bare {box} is a rect. Pass null to clear. Redrawn from scratch on every call.
export function renderPending(svg, shape, t) {
  let g = svg.querySelector('g.ov-pending');
  if (!g) g = group(svg, 'ov-pending');
  g.replaceChildren();
  if (!shape) return;
  const b = itemBox(shape) || boxOf(shape.box);
  const kind = shape.kind || (shape.points ? 'poly' : 'rect');
  if (kind === 'line' && b) {
    drawLine(g, t, b, 'ov-pending-shape ov-pending-line');
  } else if (kind === 'poly' && Array.isArray(shape.points) && shape.points.length) {
    el('polygon', { points: pts(t, shape.points), class: 'ov-pending-shape ov-pending-rect' }, g);
  } else if (b) {
    drawPoly(g, t, b, 'ov-pending-shape ov-pending-rect');
  }
}
