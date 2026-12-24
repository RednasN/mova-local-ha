# Mova Map Editor — Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Phase-1 part of the add-on's `/map` editor (map drawing, zones, objects, rooms) with a new modular vanilla-JS frontend that stages all edits, applies them through a visible sequential queue, and surfaces every refusal.

**Architecture:** Keep the add-on backend and robot-protocol core untouched. Replace `mova_local/ui/map.html|map.js|map.css` with a new modular frontend. Pure-logic modules (`coords`, `snap`, `staging`, `queue`) are unit-tested with Node's built-in test runner; DOM modules (`render`, `tools`, `panels`, `main`) are built against the known endpoint contract and verified with a manual checklist on the real robot. `api.js` is the only module that knows endpoint URLs/bodies.

**Tech Stack:** Vanilla ES modules, no framework, no build step (served as static files by the add-on). `node --test` for unit tests. HA add-on packaging (local add-on in `/addons/`).

## Global Constraints

- Backend robot-protocol core is **not modified** (6/2 edits, tickets R13/R14, vault backups, `freshFrame()`, `_r_edit` 120 s freshness gate). Frontend-only changes unless a backend change is separately justified. (spec §2)
- The stable contract is the add-on **HTTP API**: `api/map`, `api/mapedit/*`, `api/rooms/*`, `api/mapvault/*`, `api/mapedit/undo`. Only `api.js` references these. (spec §3)
- `map_id` is sent in every edit body. (spec §7)
- No new library may be added; vanilla JS only, no JS build step. (spec §3)
- **Build model:** the source of truth is `mova_local/` at the repo root. `addon/mova_local/` is a generated copy that Home Assistant actually builds from. Edit files under `mova_local/`, then run `tools/release.sh` from the repo root to regenerate `addon/mova_local/`, and commit **both** trees. `tests/test_addon_packaging.py` fails while they differ. Never edit `addon/mova_local/` by hand. (verified from add-on description on the live system)
- **Deploy/runtime (additive, non-destructive):** run the fork as a **local** add-on in `/addons/mova_local` (slug becomes `local_mova_local`), **alongside** the store-installed `8b8803c5_mova_local`, which stays installed and is never modified. Both bind the robot MQTT broker on port 19973, so they cannot run at once — **stop the store add-on before starting the fork, and switch back by stopping the fork and starting the store add-on** (one step, reversible). `boot: manual` — start by hand. The fork has its own `/data`; set its options to match the store add-on (`broker_port: 19973`, device, etc.); robot maps are re-pulled via `/9`; copy the store add-on's vault backups into the fork's `/data` only if the user wants them. Robot-side state is never touched.
- Staging list is the source of truth; zones/thresholds/curtains/low-lying/furniture are sent as **full lists**; carpets are add/remove by id. (spec §4)
- On HTTP 409 "waiting for the robot to upload the edited map; try again in a moment" the queue does a **time-bounded retry**: sleep a few seconds and re-send the same edit, repeating until it succeeds or a 120 s cap is reached. (The backend gate clears when the robot re-uploads `/9` or after 120 s; `api/map` exposes no `/9` version, so the frontend cannot watch `live_frame_id` for this — it retries on a timer. Corrected from the Task-1 contract capture.) Any other 4xx stops the queue and shows the failed edit. (spec §4, §6)
- No-map state (#12) is detected from `GET api/map` returning `map: false` with a `reason` (HTTP 200), **not** a 409. (Task-1 contract capture.)
- `api/map` returns `left, top, grid, height, scale` (not `calibration_points`); the mm↔pixel transform is derived from those. The map image is `GET api/map/image?map=<map_id>&v=<ts>` (no URL field in the JSON). (Task-1 contract capture.)
- Only the **selected** map is editable; editing another map first POSTs `api/mapedit/select` then reloads. (spec §7)
- There is **no** "draw a new room from scratch"; add a room by splitting, remove by merging. (spec §5)

---

## File Structure (Phase 1)

New frontend (replaces the three existing files), all under `mova_local/ui/`:

- `map.html` — page skeleton: tool rail, map stage, right panel (active map, room detail, staging). Loads the ES modules.
- `map.css` — styling + theme tokens.
- `js/coords.js` — affine transform between robot millimetres and overlay pixels, built from the map's `left, top, grid, height, scale` (same formula as backend `mapimg.calibration`). Pure.
- `js/snap.js` — wall-drag snapping (10 cm steps, ≤5 m clamp) and rectangle/line helpers. Pure.
- `js/staging.js` — staging list reducer: add/remove/undo (pop), and `buildBody(kind, list)` producing full-list request bodies. Pure.
- `js/queue.js` — sequential apply engine driving `api.js`, with 409→sleep→retry (time-bounded, 120 s cap) and stop-on-other-4xx. Pure logic over injected `api` + `sleep`.
- `js/api.js` — the only endpoint client: one function per route, returns parsed JSON or throws a typed `ApiError{status, message}`.
- `js/render.js` — draws the saved-map `<img>` + SVG overlay (rooms, zones, walls, carpets, furniture, pending shapes) using `coords`.
- `js/tools.js` — active-tool state machine; pointer drag on the overlay → staged shapes via `staging`.
- `js/panels.js` — right panel: active-map selector, room detail (name/type/hide/order/settings/floor), staging list rendering, apply/undo buttons, status bar.
- `js/main.js` — bootstraps: load `api/map`, handle #12 and map-select states, wire modules.

Reference docs (captured in Milestone 0, committed):

- `docs/superpowers/reference/mova-endpoints.md` — verbatim endpoint contracts (route, method, body keys) for every Phase-1 function, copied from `mapedit.py`/`rooms.py`.
- `docs/superpowers/reference/mova-layout-r1.md` — the R1 finding: how `mapimg.py` picks layout A/B/C and the result of verifying it on the real map.

---

## Milestone 0 — Fork, local add-on, capture, resolve R1

### Task 0: Fork and run as a local add-on (baseline)

**Files:**
- Create: fork of `JustAnotherPU/mova-local-ha` on the user's git host.
- Modify: none yet.

**Interfaces:**
- Produces: a working local add-on serving the **unmodified** `/map` page, so later tasks have a running baseline.

- [ ] **Step 1: Fork and clone**

```bash
# Fork via the git host UI (or: gh repo fork JustAnotherPU/mova-local-ha --clone)
git clone <your-fork-url> mova-local-ha
cd mova-local-ha
git checkout -b phase1-editor
```

- [ ] **Step 2: Install as a local add-on on Home Assistant**

Copy the add-on folder into HA's `/addons/` share (Samba/SSH add-on, or the file editor):

```bash
# from the repo root, on the HA host or via the share
cp -r addon /addons/mova_local
```

Then: Settings → Add-ons → Add-on Store → ⋮ → Check for updates → "Local add-ons" → **Mova Local** → Install → Start.

- [ ] **Step 3: Verify the baseline**

Open the add-on → "Open the map editor". Expected: the current (old) editor loads at `/map` through ingress. Confirm the robot's map renders (if it shows "no saved map", run a short clean and dock once — issue #12).

- [ ] **Step 4: Commit the branch point**

```bash
git add -A && git commit --allow-empty -m "chore: baseline local add-on build (unmodified) on phase1-editor"
```

### Task 1: Capture the Phase-1 endpoint contracts verbatim

**Files:**
- Create: `docs/superpowers/reference/mova-endpoints.md`

**Interfaces:**
- Produces: the exact `{route, method, body-keys, success/err shape}` for every Phase-1 endpoint. `api.js` (Task 6) is written from this file.

- [ ] **Step 1: Read the backend routes**

Read `addon/mova_local/mapedit.py` and `addon/mova_local/rooms.py`. For each handler in spec §5 Phase 1, record: HTTP method, path, request body keys (and types), and the success/error JSON shape (including the 409 "waiting…" message string and the no-map 409).

- [ ] **Step 2: Read the current client calls**

Read `mova_local/ui/map.js`. For each `do*`/send handler, record the exact body it posts (e.g. `zones` → `{map_id, walls?, no_go?, no_mop?}`), so the new `api.js` reproduces them.

- [ ] **Step 3: Write the reference doc**

Write `mova-endpoints.md` with one section per endpoint: `METHOD path` · body · response · notes. Include `api/map` (GET, returns `live_frame_id`, `calibration_points`, `rooms`, `map_id`, map image ref), `api/map/request` (POST, used by `freshFrame`), and `api/mapedit/undo`.

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/reference/mova-endpoints.md
git commit -m "docs: capture Phase-1 endpoint contracts from backend"
```

### Task 2: Resolve R1 — layout A/B/C on the real map

**Files:**
- Create: `docs/superpowers/reference/mova-layout-r1.md`

**Interfaces:**
- Produces: a decision — whether room identification is safe to build now, or needs a fallback. Room-editing tasks (Task 10) depend on this.

- [ ] **Step 1: Read the layout selector**

Read `addon/mova_local/mapimg.py` (`layout_for`, `decode_cells`). Record how it auto-picks A/B/C from the map tail and what `map_layout` (`""`/`A`/`B`/`C`) overrides.

- [ ] **Step 2: Verify against the real map**

On the running baseline, `GET api/map` and `GET api/rooms`. Confirm every room the robot reports has a correct id and that the decoded room list matches the named rooms (no "room not on this map"). Try a no-op rename on one room through the **old** editor to confirm the id round-trips.

- [ ] **Step 3: Record the finding + fallback**

Write `mova-layout-r1.md`: the layout the real map uses, whether auto-pick is correct, and the fallback if not (zones/walls work regardless since they use tail JSON mm; if room ids are wrong, expose a `map_layout` A/B/C selector in the UI and let the user pick).

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/reference/mova-layout-r1.md
git commit -m "docs: resolve R1 layout detection on real map"
```

---

## Milestone 1 — Pure-logic modules (TDD with node --test)

### Task 3: Test harness + `coords.js`

**Files:**
- Create: `mova_local/ui/js/coords.js`
- Create: `mova_local/ui/js/package.json` (type: module, test script)
- Test: `mova_local/ui/js/coords.test.js`

**Interfaces:**
- Consumes: the map fields `{ left, top, grid, height, scale }` from `GET api/map`. (There is **no** `calibration_points` in `api/map` — Task-1 contract capture. The transform uses the same formula the backend's `mapimg.calibration` uses.)
- Produces:
  - `makeTransform({left, top, grid, height, scale}) -> { mmToPx({x,y}) -> {x,y}, pxToMm({x,y}) -> {x,y} }` — direct affine from the formula `px.x = (vx-left)/grid*scale`, `px.y = (top+height*grid-vy)/grid*scale` (image flipped vertically), kept float (not int-truncated) for smooth drawing.

- [ ] **Step 1: Write the failing test**

```js
// coords.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTransform } from './coords.js';

// backend formula: px.x = (vx-left)/grid*scale ; px.y = (top + height*grid - vy)/grid*scale
const map = { left: -2000, top: -2000, grid: 50, height: 80, scale: 4 };
const topEdge = -2000 + 80 * 50; // top + height*grid

test('mmToPx matches the backend calibration formula', () => {
  const t = makeTransform(map);
  // vx=left, vy=topEdge -> (0,0)
  assert.deepEqual(t.mmToPx({ x: -2000, y: topEdge }), { x: 0, y: 0 });
  // +grid mm in x -> +scale px
  assert.deepEqual(t.mmToPx({ x: -2000 + 50, y: topEdge }), { x: 4, y: 0 });
  // -grid mm in y -> +scale px (image flipped vertically)
  assert.deepEqual(t.mmToPx({ x: -2000, y: topEdge - 50 }), { x: 0, y: 4 });
});

test('pxToMm is the inverse of mmToPx', () => {
  const t = makeTransform(map);
  const mm = { x: 123, y: 456 };
  const back = t.pxToMm(t.mmToPx(mm));
  assert.ok(Math.abs(back.x - mm.x) < 1e-9 && Math.abs(back.y - mm.y) < 1e-9);
});

test('throws on a missing field', () => {
  assert.throws(() => makeTransform({ left: 0, top: 0, grid: 50, height: 80 })); // no scale
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd mova_local/ui/js && node --test`
Expected: FAIL ("makeTransform is not a function" / module not found).

- [ ] **Step 3: Write minimal implementation**

```js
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
```

`package.json`:

```json
{ "type": "module", "scripts": { "test": "node --test" } }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd mova_local/ui/js && node --test`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add mova_local/ui/js/coords.js mova_local/ui/js/coords.test.js mova_local/ui/js/package.json
git commit -m "feat(editor): coords affine mm<->px transform with tests"
```

### Task 4: `snap.js` — wall-drag snapping

**Files:**
- Create: `mova_local/ui/js/snap.js`
- Test: `mova_local/ui/js/snap.test.js`

**Interfaces:**
- Consumes: a wall's original position in mm and a dragged delta in mm.
- Produces:
  - `snapWall(originMm, deltaMm) -> number` — new position in mm, rounded to the nearest 100 mm (10 cm) and clamped to ±5000 mm (5 m) from origin.

- [ ] **Step 1: Write the failing test**

```js
// snap.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapWall } from './snap.js';

test('rounds to nearest 10 cm', () => {
  assert.equal(snapWall(1000, 143), 1100);   // 1143 -> 1100
  assert.equal(snapWall(1000, 160), 1200);   // 1160 -> 1200
});
test('clamps to +/- 5 m from origin', () => {
  assert.equal(snapWall(1000, 9000), 6000);  // +9m clamped to +5m
  assert.equal(snapWall(1000, -9000), -4000);// -9m clamped to -5m
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test snap.test.js` → FAIL.

- [ ] **Step 3: Write minimal implementation**

```js
// snap.js
const STEP = 100;      // 10 cm in mm
const LIMIT = 5000;    // 5 m in mm

export function snapWall(originMm, deltaMm) {
  let d = Math.max(-LIMIT, Math.min(LIMIT, deltaMm));
  const pos = originMm + d;
  return Math.round(pos / STEP) * STEP;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `node --test snap.test.js` → PASS.

- [ ] **Step 5: Commit**

```bash
git add mova_local/ui/js/snap.js mova_local/ui/js/snap.test.js
git commit -m "feat(editor): wall-drag snapping (10cm step, 5m clamp) with tests"
```

### Task 5: `staging.js` — staging reducer + full-list bodies

**Files:**
- Create: `mova_local/ui/js/staging.js`
- Test: `mova_local/ui/js/staging.test.js`

**Interfaces:**
- Consumes: the current robot lists (from `api/map`) as the baseline for full-list kinds.
- Produces:
  - `createStaging(baseline) -> staging` where `staging` has `add(edit)`, `remove(id)`, `undo()`, `items()`, and `buildBody(kind)`.
  - An `edit` is `{ id, kind, payload, label, destructive }`. `kind` is one of `no_go|no_mop|walls|passable|impassable|ramps|curtains|low_lying|carpet|furniture|room_rename|room_type|room_hidden|room_order|room_settings|room_floor|wall_move|x_merge|x_split|...`.
  - `buildBody(kind)` returns the request body for that kind, merging staged edits onto the baseline list (full replacement for list kinds; `{add,remove}` for carpets).

- [ ] **Step 1: Write the failing test**

```js
// staging.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStaging } from './staging.js';

const baseline = { map_id: 7, no_go: [{ id: 'a', box: [0,0,10,10] }] };

test('add then buildBody gives full list (existing + new)', () => {
  const s = createStaging(baseline);
  s.add({ id: '1', kind: 'no_go', payload: { box: [20,20,30,30] }, label: 'No-go' });
  const body = s.buildBody('no_go');
  assert.equal(body.map_id, 7);
  assert.equal(body.no_go.length, 2);
});
test('undo pops the newest staged edit', () => {
  const s = createStaging(baseline);
  s.add({ id: '1', kind: 'no_go', payload: {}, label: 'x' });
  s.add({ id: '2', kind: 'walls', payload: {}, label: 'y' });
  s.undo();
  assert.deepEqual(s.items().map(e => e.id), ['1']);
});
test('remove by id', () => {
  const s = createStaging(baseline);
  s.add({ id: '1', kind: 'no_go', payload: {}, label: 'x' });
  s.remove('1');
  assert.equal(s.items().length, 0);
});
```

- [ ] **Step 2: Run to verify it fails** → `node --test staging.test.js` → FAIL.

- [ ] **Step 3: Write minimal implementation**

```js
// staging.js
// LIST_KINDS are sent as full replacements of a named key; carpet is add/remove.
const LIST_KEY = {
  no_go: 'no_go', no_mop: 'no_mop', walls: 'walls',
  passable: 'passable', impassable: 'impassable', ramps: 'ramps',
  curtains: 'lines', low_lying: 'areas',
};

export function createStaging(baseline) {
  const edits = [];
  const add = (e) => { edits.push(e); };
  const remove = (id) => {
    const i = edits.findIndex((e) => e.id === id);
    if (i >= 0) edits.splice(i, 1);
  };
  const undo = () => { edits.pop(); };
  const items = () => edits.slice();

  function buildBody(kind) {
    const map_id = baseline.map_id;
    if (kind === 'carpet') {
      const add_ = edits.filter((e) => e.kind === 'carpet' && e.payload.op === 'add').map((e) => e.payload.item);
      const remove_ = edits.filter((e) => e.kind === 'carpet' && e.payload.op === 'remove').map((e) => e.payload.id);
      return { map_id, add: add_, remove: remove_ };
    }
    const key = LIST_KEY[kind];
    if (key) {
      const base = (baseline[key] || []).slice();
      const added = edits.filter((e) => e.kind === kind).map((e) => e.payload.item ?? e.payload);
      return { map_id, [key]: base.concat(added) };
    }
    // single-shot kinds (room_*, wall_move, x_*): body is the edit payload + map_id
    const e = edits.find((x) => x.kind === kind);
    return e ? { map_id, ...e.payload } : { map_id };
  }

  return { add, remove, undo, items, buildBody };
}
```

- [ ] **Step 4: Run to verify it passes** → PASS.

- [ ] **Step 5: Commit**

```bash
git add mova_local/ui/js/staging.js mova_local/ui/js/staging.test.js
git commit -m "feat(editor): staging reducer with full-list body builder and tests"
```

### Task 6: `queue.js` — sequential apply with 409 retry

**Files:**
- Create: `mova_local/ui/js/queue.js`
- Test: `mova_local/ui/js/queue.test.js`

**Interfaces:**
- Consumes: an injected `api` with `send(edit) -> Promise` (throws `ApiError{status,message}`) and `waitForFrame(prevFrameId, timeoutMs) -> Promise<boolean>`; a `report(state)` callback.
- Produces:
  - `runQueue(edits, { api, report, timeoutMs=120000 }) -> Promise<{ done, failedIndex, error }>`.
  - Behaviour: for each edit, `api.send`; on 409 call `api.waitForFrame` then retry once; on another error stop and report `failedIndex`. `report` is called with `{ index, total, phase: 'sending'|'waiting'|'done'|'error', edit }`.

- [ ] **Step 1: Write the failing test**

```js
// queue.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runQueue } from './queue.js';

class ApiError extends Error { constructor(s, m){ super(m); this.status = s; } }

const noSleep = async () => {};

test('retries after 409 then succeeds', async () => {
  let calls = 0;
  const api = { async send() { calls++; if (calls === 1) throw new ApiError(409, 'waiting'); } };
  const phases = [];
  const r = await runQueue([{ kind: 'no_go' }], { api, sleep: noSleep, report: (s) => phases.push(s.phase) });
  assert.equal(r.done, true);
  assert.equal(calls, 2);
  assert.ok(phases.includes('waiting'));
});

test('gives up after the retry cap on persistent 409', async () => {
  let calls = 0;
  const api = { async send() { calls++; throw new ApiError(409, 'waiting'); } };
  const r = await runQueue([{ kind: 'no_go' }], { api, sleep: noSleep, timeoutMs: 12000, retryDelayMs: 4000 });
  assert.equal(r.done, false);
  assert.equal(r.failedIndex, 0);
  assert.equal(r.error.status, 409);
  assert.equal(calls, 4); // 1 initial + maxRetries(=12000/4000=3)
});

test('stops on non-409 error', async () => {
  const api = { async send() { throw new ApiError(400, 'bad'); } };
  const r = await runQueue([{ kind: 'no_go' }, { kind: 'walls' }], { api, sleep: noSleep, report: () => {} });
  assert.equal(r.done, false);
  assert.equal(r.failedIndex, 0);
  assert.equal(r.error.status, 400);
});
```

- [ ] **Step 2: Run to verify it fails** → FAIL.

- [ ] **Step 3: Write minimal implementation**

```js
// queue.js — sequential apply with a time-bounded 409 retry.
// The backend returns 409 "waiting for the robot to upload the edited map"
// while the /9 freshness gate is closed (it clears on re-upload or after 120 s).
// api/map exposes no /9 version, so we retry on a timer, not on live_frame_id.
export async function runQueue(edits, {
  api,
  report = () => {},
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  timeoutMs = 120000,
  retryDelayMs = 4000,
}) {
  const maxRetries = Math.max(1, Math.floor(timeoutMs / retryDelayMs));
  for (let index = 0; index < edits.length; index++) {
    const edit = edits[index];
    let attempt = 0;
    for (;;) {
      report({ index, total: edits.length, phase: attempt === 0 ? 'sending' : 'waiting', edit, attempt });
      try {
        await api.send(edit);
        break; // success -> next edit
      } catch (err) {
        if (err && err.status === 409 && attempt < maxRetries) {
          attempt++;
          await sleep(retryDelayMs);
          continue; // retry the same edit
        }
        report({ index, total: edits.length, phase: 'error', edit, error: err });
        return { done: false, failedIndex: index, error: err };
      }
    }
  }
  report({ index: edits.length, total: edits.length, phase: 'done' });
  return { done: true };
}
```

- [ ] **Step 4: Run to verify it passes** → PASS.

- [ ] **Step 5: Commit**

```bash
git add mova_local/ui/js/queue.js mova_local/ui/js/queue.test.js
git commit -m "feat(editor): apply queue with 409 wait-and-retry and tests"
```

---

## Milestone 2 — API client (contract tests)

### Task 7: `api.js` — endpoint client

**Files:**
- Create: `mova_local/ui/js/api.js`
- Test: `mova_local/ui/js/api.test.js`

**Interfaces:**
- Consumes: `docs/superpowers/reference/mova-endpoints.md` (Task 1, committed) for exact routes/bodies; an injected `fetch` for tests.
- Produces:
  - `class ApiError extends Error { status; message }`.
  - `createApi(fetchImpl, base='') -> api` with: `getMap()` (returns the raw body; callers detect #12 by `body.map === false` with its `reason`, HTTP 200), `requestMap()` (POST `api/map/request`, used by the destructive `freshFrame` path), `undo()`, and `send(edit)` dispatching `edit.kind` to its route and posting `edit.body`.
  - **No `waitForFrame`** — the queue retries on a timer (Task 6), and `api/map` has no `/9`/`live_frame_id` signal to wait on.
  - `ROUTE` must map **every** Phase-1 `edit.kind` to its path, taken from `mova-endpoints.md`: the ones below plus `carpet_cleanset`→`api/mapedit/carpets/cleanset`, `x_delete`→`api/mapedit/x/delete`, `x_temp`→`api/mapedit/x/temp`, `x_mapping`→`api/mapedit/x/mapping`, `x_restore`→`api/mapedit/x/restore`, `select`→`api/mapedit/select`, `map_rename`→`api/mapedit/map/rename`, `map_rotate`→`api/mapedit/map/rotate`, `backup`→`api/mapvault/backup`, `multi_floor`→`api/mapedit/x/multi_floor`.

- [ ] **Step 1: Write the failing test**

```js
// api.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi, ApiError } from './api.js';

function fakeFetch(routes) {
  return async (url, opts) => {
    const key = (opts?.method || 'GET') + ' ' + url;
    const r = routes[key];
    if (!r) throw new Error('unexpected ' + key);
    return { ok: r.status < 400, status: r.status, async json(){ return r.body; } };
  };
}

test('getMap returns parsed body', async () => {
  const api = createApi(fakeFetch({ 'GET api/map': { status: 200, body: { map_id: 7, live_frame_id: 3 } } }));
  const m = await api.getMap();
  assert.equal(m.map_id, 7);
});

test('send throws ApiError on 409', async () => {
  const api = createApi(fakeFetch({ 'POST api/mapedit/zones': { status: 409, body: { error: 'waiting' } } }));
  await assert.rejects(
    () => api.send({ kind: 'no_go', body: { map_id: 7, no_go: [] } }),
    (e) => e instanceof ApiError && e.status === 409
  );
});
```

- [ ] **Step 2: Run to verify it fails** → FAIL.

- [ ] **Step 3: Write minimal implementation**

```js
// api.js  (routes copied from docs/superpowers/reference/mova-endpoints.md)
export class ApiError extends Error {
  constructor(status, message) { super(message); this.name = 'ApiError'; this.status = status; }
}

const ROUTE = {
  no_go: 'api/mapedit/zones', no_mop: 'api/mapedit/zones', walls: 'api/mapedit/zones',
  passable: 'api/mapedit/thresholds', impassable: 'api/mapedit/thresholds', ramps: 'api/mapedit/thresholds',
  curtains: 'api/mapedit/curtains', low_lying: 'api/mapedit/low_lying',
  carpet: 'api/mapedit/carpets',
  furniture: 'api/mapedit/furniture',
  wall_move: 'api/mapedit/floor_plan/wall', wall_reset: 'api/mapedit/floor_plan/reset',
  room_rename: 'api/mapedit/room/rename', room_type: 'api/mapedit/room/type', room_hidden: 'api/mapedit/room/hidden',
  room_order: 'api/rooms/order', room_settings: 'api/rooms/settings', room_floor: 'api/rooms/floor',
  x_merge: 'api/mapedit/x/merge', x_split: 'api/mapedit/x/split',
};

export function createApi(fetchImpl, base = '') {
  async function call(method, path, body) {
    const res = await fetchImpl(base + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* empty body */ }
    if (!res.ok) throw new ApiError(res.status, (data && (data.error || data.message)) || res.statusText);
    return data;
  }
  const getMap = () => call('GET', 'api/map');
  const requestMap = () => call('POST', 'api/map/request', {});
  const undo = () => call('POST', 'api/mapedit/undo', {});
  function send(edit) {
    const path = ROUTE[edit.kind];
    if (!path) throw new ApiError(0, 'unknown edit kind ' + edit.kind);
    return call('POST', path, edit.body);
  }
  return { getMap, requestMap, undo, send };
}
```

Extend `ROUTE` with the remaining Phase-1 kinds listed in Interfaces above (carpet_cleanset, x_delete, x_temp, x_mapping, x_restore, select, map_rename, map_rotate, backup, multi_floor), each path verified against `docs/superpowers/reference/mova-endpoints.md`.

- [ ] **Step 4: Run to verify it passes** → PASS.

- [ ] **Step 5: Commit**

```bash
git add mova_local/ui/js/api.js mova_local/ui/js/api.test.js
git commit -m "feat(editor): api client with typed errors and route map"
```

---

## Milestone 3 — DOM modules (build + manual checklist)

> DOM modules have no unit tests (no build step, no DOM runner). Each ends with a manual checklist verified in the browser against the running add-on. Fold the design tokens and page skeleton from the approved mockup (artifact) into `map.html`/`map.css`.

### Task 8: `map.html` + `map.css` + `render.js` (map renders)

**Files:**
- Create: `mova_local/ui/map.html`, `mova_local/ui/map.css`, `mova_local/ui/js/render.js`
- Reference: the approved mockup (tool rail, map stage, right panel, theme tokens).

**Interfaces:**
- Consumes: `api.getMap()` result (`left, top, grid, height, scale`, `map_id`, `rooms`, zones/walls/carpets/furniture lists — **no** `calibration_points`), and `coords.makeTransform(map)`. The map image is loaded from `api/map/image?map=<map_id>&v=<ts>` (cache-bust `v`); there is no image URL field in the JSON.
- Produces:
  - `renderMap(container, map, transform)` — sets `<img>` src to the `api/map/image` URL and draws an SVG overlay of rooms, zones, walls, carpets, furniture.
  - `renderPending(overlay, stagedShape, transform)` — draws a pending (amber) shape while drawing.

- [ ] **Step 1: Build the page skeleton**

Create `map.html` with the tool rail, map stage (`<img id="map-img">` + `<svg id="overlay">`), and right panel containers, loading the ES modules with `<script type="module" src="js/main.js">`. Keep the CSP that `map.py` sets (no inline script/style) — put CSS in `map.css`, JS in `js/`.

- [ ] **Step 2: Implement `render.js`**

```js
// render.js — draws rooms/zones/walls/carpets/furniture into the SVG overlay.
export function renderMap(svg, map, t) {
  svg.innerHTML = '';
  for (const room of map.rooms || []) {
    const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    const pts = (room.box ? boxToPoints(room.box) : room.points || [])
      .map((p) => { const q = t.mmToPx(p); return `${q.x},${q.y}`; }).join(' ');
    poly.setAttribute('points', pts);
    poly.setAttribute('data-room', room.id);
    poly.setAttribute('class', 'ov-room');
    svg.appendChild(poly);
  }
  // zones, walls, carpets, furniture: same pattern, each with a class for styling
}
function boxToPoints([x0, y0, x1, y1]) {
  return [{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}];
}
export function renderPending(svg, shape, t) {
  // draw an amber rect/line from shape.box/points in mm via t.mmToPx
}
```

- [ ] **Step 3: Manual checklist**

Load `/map`. Expected: the map image shows; rooms/zones/walls/carpets/furniture overlay aligns with the image; theme toggle works light/dark; no console errors; no horizontal scroll at phone width.

- [ ] **Step 4: Commit**

```bash
git add mova_local/ui/map.html mova_local/ui/map.css mova_local/ui/js/render.js
git commit -m "feat(editor): new page skeleton + overlay renderer"
```

### Task 9: `tools.js` — tool state + drawing into staging

**Files:**
- Create: `mova_local/ui/js/tools.js`

**Interfaces:**
- Consumes: `coords` (pxToMm), `staging.add`, the overlay element.
- Produces:
  - `installTools(overlay, { coords, staging, onChange }) -> { setTool(kind), currentTool() }`.
  - One active tool stays selected; pointer drag builds a shape in mm and calls `staging.add` with the right `kind`/`payload`; `onChange` re-renders pending + list.

- [ ] **Step 1: Implement**

```js
// tools.js — one active tool; drag on overlay -> staged shape in mm.
export function installTools(overlay, { coords, staging, onChange }) {
  let tool = 'no_go';
  let start = null;
  const toMm = (ev) => {
    const r = overlay.getBoundingClientRect();
    return coords.pxToMm({ x: ev.clientX - r.left, y: ev.clientY - r.top });
  };
  overlay.addEventListener('pointerdown', (e) => { start = toMm(e); });
  overlay.addEventListener('pointerup', (e) => {
    if (!start) return;
    const end = toMm(e);
    const box = [Math.min(start.x,end.x), Math.min(start.y,end.y), Math.max(start.x,end.x), Math.max(start.y,end.y)];
    staging.add({ id: String(Date.now()), kind: tool, payload: { item: { box } }, label: labelFor(tool) });
    start = null; onChange();
  });
  function labelFor(k){ return ({no_go:'No-go zone', no_mop:'No-mop zone', walls:'Virtuele muur'})[k] || k; }
  return { setTool: (k) => { tool = k; }, currentTool: () => tool };
}
```

- [ ] **Step 2: Manual checklist**

Pick a tool, drag several zones without re-picking. Expected: each appears amber (pending) and lands in the staging list; switching tool keeps earlier shapes staged; nothing is sent to the robot yet.

- [ ] **Step 3: Commit**

```bash
git add mova_local/ui/js/tools.js
git commit -m "feat(editor): persistent tool state and drag-to-stage"
```

### Task 10: `panels.js` — room detail, map select, staging list, apply/status

**Files:**
- Create: `mova_local/ui/js/panels.js`

**Interfaces:**
- Consumes: `api`, `staging`, `queue.runQueue`, the room data from `api/map`/`api/rooms`, and the R1 finding (Task 2) for room identification (plus the `map_layout` selector fallback if R1 said auto-pick is unsafe).
- Produces:
  - `renderStaging(container, staging, onApply, onUndo)`.
  - `renderRoomPanel(container, room, staging)` — name/type/hide/order/settings/floor, each staged with the right `kind`.
  - `renderMapSelect(container, maps, onSelect)` — active vs saved; `onSelect` POSTs `api/mapedit/select` then reloads.
  - `renderStatus(container, state)` — the queue status bar.

- [ ] **Step 1: Implement the panels** (room detail controls each call `staging.add({kind:'room_rename'|'room_type'|...})`; destructive merge/split gated behind `map_destructive` + typed-name confirm; status bar driven by the `report` callback passed to `runQueue`).

- [ ] **Step 2: Manual checklist**

Rename a room → it stages (does not post immediately, fixing the old behaviour). Select an inactive map → robot switches + page reloads. Room-type edit shows the "does not persist after a clean" warning (spec §7).

- [ ] **Step 3: Commit**

```bash
git add mova_local/ui/js/panels.js
git commit -m "feat(editor): room detail, map select, staging list, status bar"
```

### Task 11: `main.js` — bootstrap, #12 + map states, apply flow

**Files:**
- Create: `mova_local/ui/js/main.js`

**Interfaces:**
- Consumes: every module above.
- Produces: the running page — loads `api/map`; if no `/9` shows the #12 state; builds transform, renders map, installs tools + panels; Apply runs `runQueue(staging.items()→bodies)`; on done reloads `api/map` and clears staging.

- [ ] **Step 1: Implement bootstrap**

```js
// main.js
import { createApi } from './api.js';
import { makeTransform } from './coords.js';
import { createStaging } from './staging.js';
import { runQueue } from './queue.js';
import { renderMap } from './render.js';
import { installTools } from './tools.js';
import * as panels from './panels.js';

const api = createApi(window.fetch.bind(window));
const overlay = document.getElementById('overlay');

async function boot() {
  const map = await api.getMap();
  if (!map || map.map === false) { panels.renderBlocked(document.body, map && map.reason); return; } // #12: no /9 yet (HTTP 200, map:false)
  const t = makeTransform(map); // from { left, top, grid, height, scale }
  const staging = createStaging(map);
  renderMap(overlay, map, t);
  const tools = installTools(overlay, { coords: t, staging, onChange: () => refresh(map, t, staging) });
  // wire tool rail buttons -> tools.setTool; wire Apply -> apply()
  async function apply() {
    const edits = buildEdits(staging); // kind -> { kind, body: staging.buildBody(kind) }
    const res = await runQueue(edits, { api, report: (s) => panels.renderStatus(document.getElementById('status'), s) });
    if (res.done) { location.reload(); }
    else { panels.renderError(document.getElementById('status'), res); }
  }
}
boot().catch((e) => panels.renderFatal(document.body, e));
```

- [ ] **Step 2: Manual checklist (end-to-end on the robot)**

Stage 2–3 zones + a room rename → Apply. Expected: status bar steps through them; on 409 it waits and retries; map reloads with the edits; staging clears. Trigger #12 (before `/9`): the blocked state shows with the clean/dock instruction instead of silent failure.

- [ ] **Step 3: Commit**

```bash
git add mova_local/ui/js/main.js
git commit -m "feat(editor): bootstrap, #12 state, apply flow wiring"
```

### Task 12: Swap the add-on to serve the new files; end-to-end acceptance

**Files:**
- Modify: `mova_local/ui/map.py` only if the served file set/paths changed (e.g. add a `/js/*` static route under the same ingress class + CSP). Do **not** touch robot-protocol modules.

**Interfaces:**
- Produces: the add-on serving the new editor at `/map`.

- [ ] **Step 1: Ensure `map.py` serves `js/*.js` and `map.css`** under the existing ingress peer class, keeping the CSP header (`default-src 'self'`). Add routes only for the new static files; leave `api/*` untouched.

- [ ] **Step 2: Rebuild + restart the local add-on**, open `/map`.

- [ ] **Step 3: Acceptance (spec §9 manual set):** `/9` present and absent (#12); edit active vs inactive map (select-first); one of each zone kind; a wall drag; a room rename + type; one destructive op (merge or split) with backup; each read back after apply.

- [ ] **Step 4: Commit + open PR to the fork**

```bash
git add mova_local/ui/map.py
git commit -m "feat(editor): serve new modular frontend at /map"
git push -u origin phase1-editor
```

---

## Self-Review

- **Spec coverage:** §2 delivery/scope → Task 0, phasing noted. §3 architecture/modules → Tasks 3–11 (one module each). §4 verified behaviour → queue (Task 6) uses 409+`live_frame_id`; staging (Task 5) full-list; undo pop (Task 5). §5 feature set Phase 1 → zones/thresholds/curtains/low-lying (Tasks 5,7,9), carpets/furniture (staging kinds + render), walls (snap Task 4 + wall_move route Task 7), rooms non-destructive + destructive (panels Task 10), map level + multi-floor (panels/main). §6 interaction → tools (9), panels (10), status (10/11). §7 existing maps → #12 state (11), select-first (10), R1 (Task 2). §8 risks → R1 (Task 2), bugs fixed (new map-select in panels Task 10, room-edit staging undo Task 5/10). §9 testing → unit Tasks 3–7, manual Tasks 8–12.
- **Placeholder scan:** logic modules (coords/snap/staging/queue/api) have complete code + tests. DOM modules give real code sketches + explicit manual checklists; their exact markup follows the approved mockup and the captured contracts — no "TBD". The one genuine external dependency (verbatim request bodies, layout) is captured in Milestone 0 tasks, not left vague in build tasks.
- **Type consistency:** `edit = {id, kind, payload, label, destructive}` used in staging (Task 5), tools (Task 9), queue consumes `{kind, body, prevFrameId}` built in `main.buildEdits` from `staging.buildBody` (Tasks 5,7,11); `makeTransform` → `{mmToPx, pxToMm}` used in render (8) and tools (9); `createApi` → `{getMap, requestMap, undo, waitForFrame, send}` used in queue (6) and main (11).

## Note on Phase 2

Shortcuts, cruise schedules and DND (spec §5 Phase 2) are a **separate plan**, written after Phase 1 ships and is in real use. They reuse `api.js` (add their routes) and the page shell, but are not map-drawing and carry their own data shapes.
