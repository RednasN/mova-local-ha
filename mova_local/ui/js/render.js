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

export function renderMap(svg, map, t) {
  svg.replaceChildren();
  if (!map || !map.map) return;
  if (num(map.width) && num(map.height) && num(map.scale)) {
    svg.setAttribute('viewBox', '0 0 ' + map.width * map.scale + ' ' + map.height * map.scale);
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
      (shape === 'line' ? drawLine : drawPoly)(g, t, b, cls, { kind, index: i });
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
    }
  }

  // furniture (x0..y1 box, id = index in funiture_info); absent/null hides
  if (Array.isArray(map.furniture)) {
    const g = group(svg, 'ov-furniture');
    for (const f of map.furniture) {
      const b = itemBox(f);
      if (b) drawPoly(g, t, b, 'ov-furn' + (f.hidden ? ' is-hidden' : ''), { furniture: f.id });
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
