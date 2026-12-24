// panels.js — DOM panels: tool rail, staging list, status. Text via textContent only.
const GROUPS = [
  ['Markeren', [
    ['select', 'Selecteren', '▸'], ['no_go', 'No-go', '⊘'], ['no_mop', 'No-mop', '≈'],
    ['walls', 'Virtuele muur', '━'], ['passable', 'Drempel door', '┄'], ['impassable', 'Drempel dicht', '┃'],
    ['ramps', 'Oprit', '◢'], ['curtains', 'Gordijn', '≈'], ['low_lying', 'Laag gebied', '▽'],
  ]],
];

function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export function renderToolRail(el, { onPick, active }) {
  el.replaceChildren();
  for (const [grp, tools] of GROUPS) {
    el.appendChild(h('div', 'grp', grp));
    for (const [kind, label, gl] of tools) {
      const b = h('button', 'tool');
      b.type = 'button';
      b.dataset.tool = kind;
      b.setAttribute('aria-pressed', kind === active ? 'true' : 'false');
      b.appendChild(h('span', 'gl', gl));
      b.appendChild(h('span', '', label));
      b.addEventListener('click', () => onPick(kind));
      el.appendChild(b);
    }
  }
}

function coHint(e) {
  const b = e.payload && e.payload.item && e.payload.item.box;
  if (Array.isArray(b) && b.length >= 4) return '(' + b.slice(0, 4).map((v) => Math.round(v)).join(', ') + ') mm';
  if (e.payload && e.payload.room_id !== undefined) return 'ruimte ' + e.payload.room_id;
  return '';
}

export function renderStaging(el, headEl, items, { onApply, onUndo, onRemove, busy = false }) {
  if (headEl) headEl.textContent = 'Nog toe te passen' + (items.length ? ' (' + items.length + ')' : '');
  el.replaceChildren();
  if (!items.length) {
    el.appendChild(h('p', 'note', 'Geen wijzigingen. Kies een gereedschap en sleep op de kaart.'));
    return;
  }
  for (const e of items) {
    const row = h('div', 'stg-item');
    row.appendChild(h('span', 'dot'));
    const lbl = h('span', 'lbl', e.label || e.kind);
    const co = coHint(e);
    if (co) { lbl.appendChild(document.createElement('br')); lbl.appendChild(h('span', 'co', co)); }
    row.appendChild(lbl);
    const rm = h('button', 'rm', '✕');
    rm.type = 'button'; rm.title = 'Verwijderen'; rm.setAttribute('aria-label', 'Verwijderen');
    rm.disabled = busy;
    rm.addEventListener('click', () => onRemove(e.id));
    row.appendChild(rm);
    el.appendChild(row);
  }
  const apply = h('button', 'apply', 'Toepassen');
  apply.type = 'button'; apply.disabled = busy;
  apply.addEventListener('click', onApply);
  const undo = h('button', 'undo', 'Ongedaan maken');
  undo.type = 'button'; undo.disabled = busy;
  undo.addEventListener('click', onUndo);
  const row = h('div', 'ctrl');
  row.append(undo, apply);
  el.appendChild(row);
}

// state = report() payload { index, total, phase, edit, attempt, error } | null (clears)
export function renderStatus(el, state) {
  el.replaceChildren();
  if (!state) return;
  const n = (state.index || 0) + 1, total = state.total;
  const name = state.edit && state.edit.kind ? state.edit.kind : '';
  if (state.phase === 'sending') {
    el.appendChild(h('p', 'note', 'Zone ' + n + '/' + total + ' — versturen… (' + name + ')'));
  } else if (state.phase === 'waiting') {
    el.appendChild(h('p', 'note', 'Zone ' + n + '/' + total + ' — robot uploadt… (poging ' + state.attempt + ')'));
  } else if (state.phase === 'done') {
    el.appendChild(h('p', 'note', 'Klaar — alle wijzigingen toegepast.'));
  } else if (state.phase === 'error') {
    const msg = state.error && state.error.message ? state.error.message : String(state.error);
    const p = h('p', 'note', 'Fout bij zone ' + n + '/' + total + ' (' + name + '): ' + msg);
    p.style.color = 'var(--crit)';
    el.appendChild(p);
  }
}
