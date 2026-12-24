# mova-local-ha Phase-1 endpoint contracts

Captured from `mova_local/mapedit.py`, `mova_local/rooms.py`, `mova_local/ui/map.py`, `mova_local/ui/map.js`, plus
`mova_local/__main__.py` (`/api/map/request`) and `mova_local/provider.py` (seam rules). `api.js` is written from this
file. Paths are relative (`api/...`, no leading slash) because ingress prefixes the path. Anything marked
**[unverified]** was not confirmed in the code read.

## Conventions (all routes)

- **Request.** POST needs `Content-Type: application/json` (seam: 415 otherwise) and a JSON object (400 otherwise).
  Unknown or missing keys: `400 {"ok": false, "error": "unknown or missing keys"}` (mapedit `_keys`) or, in rooms.py,
  `400 {"ok": false, "error": "body keys: [required] required, [optional] optional"}` (sorted lists, Python repr).
  GET has no body.
- **Success.** `200 {"ok": true, ...}`. Fields per endpoint below. (Exceptions: `GET api/map`, `GET api/map/image`.)
- **Error.** `{"ok": false, "error": "<text>"}` with the status. The client's `why()` reads `data.error`. `rooms.py`
  502 errors add `"code"` (and `"value"`).
- **Robot refusal.** non-zero robot code: `502 "the robot refused it (code N)"`. For 6/2 edits also
  `502 "the robot refused the edit (value N)"` (out piid 6 > 0). Rooms: `502 "robot refused the edit"` + `code`.
- **Seam exceptions from robot calls (any route that calls the robot):** 403 Denied, 429 RateLimited, 503 RobotOffline,
  504 TimeoutError, 502 RobotError, otherwise 500 (provider.py docstring). Bodies of these are not specified in the
  code read **[unverified]**.
- **Peer classes.** "ha" = loopback, HA core and ingress proxy. "ingress" = ingress proxy only (never loopback).
  All class X routes (`x/*`) and `api/map/request` are "ingress". Everything else covered here is "ha". Status/body
  for a wrong peer class is not in the code read **[unverified]**.
- **Class R freshness gate (409).** See "The 409s" next. It is the main thing a queue must handle.

## The 409s (exact strings)

1. **Too soon after an edit** (mapedit `_r_edit`):
   `409 {"ok": false, "error": "waiting for the robot to upload the edited map; try again in a moment"}`
   - Raised when the previous class R edit (or undo) in this process saw the same `/9` file stat key
     `(st_mtime_ns, st_size)` as now AND less than `STALE_AFTER = 120.0` s have passed. It clears when the robot
     uploads `/9` again (file changes) or after 120 s.
   - Applies to: `room/rename`, `room/type`, `room/hidden`, `zones`, `thresholds`, `curtains`, `low_lying`, `carpets`,
     `carpets/masks`, `carpets/cleanset`, `furniture`, `floor_plan/wall`, `floor_plan/reset`, `router`, `map/rename`,
     `map/rotate`, `map/select` (all go through `_r_edit`).
   - Does NOT apply to: `api/mapedit/undo` (never checks it, but it sets the gate afterward), `api/mapedit/select`,
     `api/mapvault/backup`, any `x/*`, `api/rooms/*`.
   - **The gate is keyed on `/9`, not on the live frame.** `GET api/map` exposes no `/9` version/mtime field, only
     `live_frame_id` (live frame). Whether `live_frame_id` changes when `/9` is re-uploaded is not shown in the code
     **[unverified]**. A reliable queue should retry with backoff up to ~120 s, and may also treat a change in the
     `GET api/map` payload (lists/rooms) as "uploaded".
   - `low_lying` is special: the robot does not re-upload `/9` after it; the server sends a follow-up unchanged `vws`
     write ("nudge") to force an upload. The nudge never fails the edit.
2. **No saved map list** (mapedit `_saved`, no `/9` file yet):
   `409 {"ok": false, "error": "no saved map list yet (upload /9)"}`
   - Raised by every tail edit (`room/*`, `zones`, `thresholds`, `curtains`, `low_lying`, `carpets*`, `furniture`,
     `floor_plan/*`, `router`), list edits (`map/rename|rotate|select`), `select`, `mapvault/backup`, `x/merge|split|
     delete|restore`, `x/temp` with action `replace`, and `x/multi_floor` with `on:false`.
   - Not raised (handled): `x/temp` save|discard and `x/mapping` (no `/9` is treated as "a map may exist"; for
     mapping the multi-floor-on requirement applies), `GET api/mapedit/multi_floor` (returns `maps: null`).
   - Same text appears as `reason` (HTTP 200) in `GET api/map`.
3. **Rooms no-map 409** (`rooms.py _model`): `409 {"ok": false, "error": "no map yet"}` for every `api/rooms/*` POST
   when the live map model (`ctx.map`) is absent. Note: this is the LIVE model, not `/9`.
4. **Other 409s used by the Phase-1 routes** are listed under each endpoint.
5. Destructive gate: `409 "destructive map edits are off: turn on the map_destructive option"` for class X routes
   (not `x/multi_floor`).

## Common validation order for class R "tail edits" (mapedit `_tail_edit`)

`room/rename`, `room/type`, `room/hidden`, `zones`, `thresholds`, `curtains`, `low_lying`, `carpets`, `carpets/masks`,
`carpets/cleanset`, `furniture`, `floor_plan/wall`, `floor_plan/reset`, `router`:

1. (`room/hidden`, `furniture`, `floor_plan/wall`, `floor_plan/reset`, `router` only, BEFORE key check)
   `409 "not while a task is open"`.
2. keys: `400 "unknown or missing keys"`.
3. `/9` present: `409 "no saved map list yet (upload /9)"`.
4. `map_id` int: `400 "map_id must be an int"`; in saved list: `400 "map is not in the saved list"`; selected:
   `409 "only the selected map can be edited this way: select it first"`.
5. map decodes: `409 "the saved map cannot be decoded"`.
6. builder-specific 400/409 (per endpoint).
7. `409 "the current value is unknown, so this edit could not be undone"` (inverse unavailable).
8. `409 "a temporary map is open"` (only when the newest live frame says temporary; no live frame = passes).
9. the "waiting for the robot..." gate (above).
10. send; non-zero code 502.

**Success:** `200 {"ok": true, "id": <int journal id>, "result": <robot reply>}`.
`map_id` is an int (bool rejected) >= 0.

---

## GET api/map

- Peer "ha". No body.
- **Always 200** (even without a map; NOT 409). Shape:
  - `map` bool, `reason` str|null, `destructive_enabled` bool, `maps`: `[{"map_id", "name" (saved name or "Map <id>"),
    "selected"}]` (entries with null map_id skipped). Only these three plus `reason` are filled when `map` is false.
  - `reason` values: `"no saved map list yet (upload /9)"`, `"no map is selected"`,
    `"the selected map cannot be decoded"`.
  - When `map` is true: `map_id`, `name`, `rotation`, `left`, `top`, `grid`, `width`, `height`, `scale`,
    `rooms: [{id, name, type, hidden, x0, y0, x1, y1, x, y}]` (pixel-box fields may be null), `room_types: {"<type>": name}`,
    `walls|no_go|no_mop: [[x0,y0,x1,y1],...]` (legacy), `charger: {x,y,a}|null`, `robot: {x,y,a}|null`,
    `live_frame_id: int|null`,
    `lists: {walls, no_go, no_mop, passable, impassable, ramps, curtains, low_lying: [{box:[x0,y0,x1,y1]|null, raw}] | null}`
    (null = current value unknown, not editable; `raw` = the item exactly as the robot holds it),
    `carpets: [{id, shape (0 rect|1 ellipse), type, box, raw}] | null`, `carpet_cleanset: [[from,id,type,bits],...] | null`,
    `furniture: [Furniture] | null` (key absent if model lacks it; each has `id,type,name,x,y,w,h,angle,edit_type,x0,y0,x1,y1,raw`
    per mapdata.py:107-111, 363-365), `floor_plan: {rooms:[{id, walls:[Segment]}], doors:[Segment]} | null`
    (Segment `{x0,y0,x1,y1,orig:[4],raw}`).
- Pixel transform (map.py docstring, used by `toPx`): `px = (x - left) / grid * scale`,
  `py = (top + height * grid - y) / grid * scale`. Image is `width*scale` by `height*scale` px.
- **No `calibration_points` field.** See mismatch M1. `calibration_points` exists only as a camera entity attribute
  (`mapimg.camera_attributes`: three entries for robot points (0,0), (1000,0), (0,1000)). It can be derived exactly
  from `left, top, grid, height, scale` with `mapimg.calibration`: `map.x = int((vx-left)/grid*scale)`,
  `map.y = int((top+height*grid-vy)/grid*scale)` (note Python `int()` truncates toward zero).
- **Map image reference: no URL field.** The image is `GET api/map/image` (below); the client builds
  `api/map/image?map=<map_id>&v=<Date.now()>` (query is ignored by the server; used only to bust caches).
- Notes: cached on the `/9` stat key; `robot` position uses the live frame; `map_id` here is the selected saved map.

## GET api/map/image

- Peer "ha". 200 PNG bytes `Content-Type: image/png`, `Cache-Control: no-store`.
- 404 `{"ok": false, "error": "no selected saved map"}`.

## POST api/map/request

- Peer **"ingress"**. Body must be empty object `{}`; any non-empty body: `400 {"ok": false, "error": "send {}"}`.
- Sends robot 6/1 (request map), also when docked; the reply's frame becomes `forward.live`/`ctx.map`.
- Success: `200 {"ok": true, "map_id": <int>, "frame_id": <int>}`.
- Errors: `502 {"ok": false, "error": "the robot sent no map frame"}`; seam 403/429/503/504/502.
- Notes: Used by `freshFrame()`: client posts `{}`, returns if status != 200, then polls `GET api/map` up to 10 times at
  1 s until `live_frame_id` is non-null and differs from the value before. `frame_id` here is presumably the same
  numbering as `live_frame_id` **[unverified: both come from the frame object, `frame.frame_id`]**. map.py
  docstring says "404 is tolerated" (the route may be absent in older builds); client ignores any non-200.

---

## POST api/mapedit/zones

- Body: `{"map_id": int, "walls"?: [[x0,y0,x1,y1]], "no_go"?: [[x0,y0,x1,y1(,angle)]], "no_mop"?: [[x0,y0,x1,y1(,angle)]]}`
  (>= 1 list; `walls` = virtual lines, `no_go` = `rect`, `no_mop` = `mop`).
- Full replacement of each named list. An item equal to the first values of a currently held item (rect/mop compared
  by sorted corners) is sent as that raw item (keeps angle etc.); other items must be 4 (rect/mop: 4 or 5) ints in
  +-100000, padded with 0 to 4/5. Max 50 items per list. Every other `vw` key is echoed.
- Success: tail-edit success (id, result).
- Errors: common validation order; builder: `400 "nothing to change"` (no list keys but map_id... note `_keys` allows only
  map_id then, so this triggers), `400 "<list>: a list of at most 50 items"`, `400 "<list>: items are lists of ints"`,
  `400 "<list>: items are 4 ints"` / `"4 or 5 ints"` (list names are internal: `line`, `rect`, `mop`);
  `409 "the current value is unknown..."` if `vw` unreadable.
- Client: `listBody("zones", ...)` posts `{map_id, walls?, no_go?, no_mop?}` where each item is `raw` for a kept item
  or the `box` for a new one. **Matches server.**

## POST api/mapedit/thresholds

- Body: `{"map_id", "passable"?: [[4 ints]], "impassable"?: [[4 ints]], "ramps"?: [[4 or 5 ints]]}` (>= 1 list; `vwsl`,
  `npthrsd`, `ramp`). Max 20 per list. Other `vws` keys echoed.
- Success/errors as zones (list names in messages: `vwsl`, `npthrsd`, `ramp`). Client matches.

## POST api/mapedit/curtains

- Body: `{"map_id", "lines": [[4 ints]]}` (max 10). Errors: `400 "lines: a list of at most 10 items"`,
  `"lines: items are lists of ints"`, `"lines: items are 4 ints"`. Client matches (`KINDS.curtains[5] = "lines"`).

## POST api/mapedit/low_lying

- Body: `{"map_id", "areas": [[8 ints]]}` (max 20; quads). `hide_sneak` echoed as read.
- Client sends `quad(box)` = `[x0,y0,x1,y0,x1,y1,x0,y1]` for a new area, else raw. Matches.
- After success the server sends an extra unchanged `vws` write ("nudge") because the robot does not re-upload `/9`.
  Errors `400 "areas: a list of at most 20 items"`, `"areas: items are 8 ints"`.

## POST api/mapedit/carpets

- Body: `{"map_id", "add"?: [{"shape": "rect"|"ellipse", "coords": [4 ints], "type": 5|6|7, "tassels"?: [4 x 0|1],
  "tassel_length"?: 0|2|5}], "remove"?: [int ids of added carpets]}`; at least one of add/remove non-empty.
  Ellipse coords are `cx, cy, rx, ry` (rx, ry > 0); rect coords `x0,y0,x1,y1`. Max 20 added carpets in total.
- Errors (400): `"a carpet is {shape, coords, type, tassels?, tassel_length?}"`, `"shape must be rect or ellipse"`,
  `"coords: 4 ints (ellipse: cx, cy, rx, ry with rx, ry > 0)"`, `"type must be 5, 6 or 7"`,
  `"tassels: 4 values, 0 or 1"`, `"tassel_length must be 0, 2 or 5"`, `"remove: ids of added carpets"`,
  `"nothing to change"`, `"at most 20 added carpets"`. 409 `"the current value is unknown, so this edit could not be undone"`.
- Client `carpetBody` matches (always sends `tassels` and `tassel_length`).

## POST api/mapedit/carpets/cleanset

- Body: `{"map_id", "carpets": [[from 0|1|2, id, type 1|2|3|6|7, bits -1..31]]}` (changed carpets only; each must already
  exist in the current list by `[from, id]`). Max 70 items.
- Errors: `409 "the carpet settings of this map are unknown (not in the saved or live map)"`,
  `400 "carpets: a list of items"`, `400 "items are [from 0-2, id, type 1/2/3/6/7, bits 0-31]"` (message says 0-31 but code
  accepts -1..31), `400 "carpet <from>/<id> has no settings on this map"`.
- Client: single item `[[c[0], c[1], type, bits]]`, bits -1 when "default" ticked. Matches.

## POST api/mapedit/furniture

- Body: `{"map_id", "add"?: [{"type": 1-25, "x", "y", "w"?, "h"?, "angle"?: 0|90|180|270}],
  "move"?: [{"id": int index into funiture_info, "x", "y", "w"?, "h"?, "angle"?}], "remove"?: [int ids],
  "read"?: [funiture_info rows]}`. `read` is required with `move`/`remove` and must equal the saved rows.
- Errors: `409 "not while a task is open"` (before key check), `409 "this map has no funiture_info: the app's v1 furniture
  form is not supported"`, `409 "the furniture list cannot be read"`,
  `409 "the robot's furniture list changed since the page read it: press \"Discard furniture changes\", then make them again"`,
  `400 "move and remove need read: the funiture_info list their ids index"`, `400 "nothing to change"`,
  `400 "no furniture row <id>"`, `400 "furniture row <i> cannot be edited"`,
  `409 "furniture row <i> has an angle the app never sends"`, `400 "each id may be moved or removed once"`,
  `400 "type must be 1 to 25"`, `400 "x and y must be numbers"`, `400 "angle must be 0, 90, 180 or 270"`,
  `400 "w: 0.5x to 2x the catalogue size"` (or `h`), `400 "at most 30 furniture rows, delete rows included"`.
- Client `furnitureBody`: add `{type,x,y}`, move `{id,x,y,angle}`, remove `[ids]`, `read` = raw rows (`S.furnRead`) only
  when move/remove present. Matches. Note: client drops `w,h` on purpose (server swaps on a quarter turn).
- Notes: undo for furniture is rebuilt from the robot's current rows; `409 "the robot's furniture list does not match this
  edit (not uploaded yet, or changed since): wait for /9, or restore from the vault"`.

## POST api/mapedit/floor_plan/wall

- Body: `{"map_id", "room": int, "wall": [4 ints, the wall's stored `orig` coords], "position": int}` (new x of a vertical wall or new y
  of a horizontal one).
- Errors: `409 "not while a task is open"`, `409 "this map has no readable floor plan (walls_info)"`,
  `400 "room is not on the floor plan, or is hidden"`, `400 "wall: its 4 stored coordinates"`, `400 "wall is not in this room"`,
  `400 "only a straight horizontal or vertical wall can move"`, `400 "position must be an int from <low> to <high>"`,
  `400 "the wall is already there"`, `400 "the app moves a wall in 100 mm steps from where it is or where it was stored"`.
- Client `wallMoveBody` = `{map_id, room, wall: seg.orig, position}`. Matches.

## POST api/mapedit/floor_plan/reset

- Body: `{"map_id"}`. Errors: `409 "not while a task is open"`, `409 "this map has no readable floor plan (walls_info)"`,
  `409 "no wall or door is moved"`. Client posts `{map_id}`. Matches.

## POST api/mapedit/room/rename

- Body: `{"map_id", "room": int (1..255, on map), "name": str 1..40 printable chars}`.
- Errors: `400 "room is not on this map"`, `400 "name must be 1 to 40 printable characters"`. Client sends `name` raw from the input.

## POST api/mapedit/room/type

- Body: `{"map_id", "room", "type": int}`; type must be a known non-zero type (`room_types` keys from `GET api/map`).
- Errors: `400 "room is not on this map"`, `400 "unknown room type"` (also when the client sends null for "?").

## POST api/mapedit/room/hidden

- Body: `{"map_id", "room", "hidden": bool}`. Errors: `409 "not while a task is open"` (first),
  `400 "hidden must be true or false"`, `400 "room is not on this map"`. Journal kind `hide_room` / `show_room`.

## POST api/rooms/order

- Peer "ha". Body: `{"order": [int ids]}` (non-empty, distinct, visible). Others appended in current order.
- Success: `200 {"ok": true, "sent": {"cleanareaorder": [{"<id>": n},...]} | {"cleanOrder": [ids]}}`.
- Errors: `409 "no map yet"`; `400 "order must be a non-empty list of distinct room ids"`; `404 "unknown room"`;
  `400 "a hidden room cannot be ordered"`; `409 "the map has no cleaning order data"`; 400 keys message.
- Client: `{order}` from `S.rooms.order` with the room swapped one step. Matches. (Not on the mapedit journal: not undoable
  through `api/mapedit/undo`; rooms.py keeps `room_edits.jsonl` **[journal consumers unverified]**.)

## POST api/rooms/settings

- Body: `{"room": int, <at least one of> "suction": 0..3, "water": 1..3 | "wetness": 1..32 (not both), "times": 1..3,
  "mode": 0..2, "route": 0..15, "mop_water": 0..15, "mop_effect": 0..3, "mop_temp": 0..1}`.
- Success: `200 {"ok": true, "sent": {"customeClean": [[...rows for every room]]}}`.
- Errors: `409 "no map yet"`; `400 "at least one of suction 0..3, water 1..3 or wetness 1..32, times 1..3, mode 0..2, route 0..15, mop_water 0..15, mop_effect 0..3, mop_temp 0..1"`;
  `400 "room must be an int"`; `404 "unknown room"`; `409 "customised cleaning (4.26) is off"`;
  `409 "a room has no settings in the map yet"`; `409 "room settings not readable"`;
  `409 "the robot keeps no settings value <i> for this room"`; 502 `"robot refused the edit"` (+`code`).
- Client posts only the controls that have a value. Matches.

## POST api/rooms/floor

- Body (one): `{"room": int, "material": 0|1|2, "direction"?: 0|90 (only with material 1)}` or `{"rooms": [that, distinct rooms]}`.
- Success: `200 {"ok": true, "sent": {"nsm": {"<id>": {material[, direction]}}, "mapid"?: int}}`.
- Errors: `409 "no map yet"`; `400 "rooms must be a non-empty list of objects with distinct rooms"`;
  `400 "material 0 none, 1 wood, 2 tile; direction 0 or 90, wood only"`; `404 "unknown room"`;
  `409 "floor material unknown: no saved map with materials yet"`.
- Client: `doRoomFloor` sends `{room, material[, direction]}`; `doFloorsAll` sends `{rooms: [...]}`. Matches.

## POST api/mapedit/x/merge

- Peer "ingress". Body: `{"map_id", "rooms": [2..20 distinct ints, first = target], "confirm": <name of first room>, "no_backup"?: bool}`.
- Success: `200 {"ok": true, "backup": <vault name|null>, "result": <robot reply>}`.
- Errors in order: `409 "destructive map edits are off: turn on the map_destructive option"`; `400 "unknown or missing keys"`;
  `409 "no saved map list yet (upload /9)"`; `400 "map is not in the saved list"`;
  `409 "only the selected map can be edited this way: select it first"`; `409 "the saved map cannot be decoded"`;
  `400 "rooms must be 2 to 20 distinct room ids"`; `400 "room is not on this map"`; `400 "no_backup must be true or false"`;
  `400 "confirm does not match the name"`; then preflight 409s (below); `409 "backup failed: <reason>"` (unless `no_backup`);
  502 robot refusal.
- Preflight 409s (all x routes except `x/multi_floor`): `"could not read <s.p, ...>"`, `"the robot must be on the dock"`,
  `"a task is open"`, `"a map restore is running"`, `"a map backup is running"`, multi-floor text (below),
  `"temporary map state unknown: no live map frame since the add-on started. A docked robot sends one only after a map edit: make a small one (add and undo a no-go zone) or start a clean, then try again"`,
  `"this needs a temporary map"` / `"a temporary map is open"`. Preflight runs twice (before and after the backup).
- Client: `freshFrame()` first, then `{map_id, rooms: mergeRooms(first, ticked), [no_backup: true], confirm}`. Matches.
  The confirm string is the typed room name (the server compares exactly).

## POST api/mapedit/x/split

- Body: `{"map_id", "room": int, "line": [4 ints], "confirm": <room name>, "no_backup"?: bool}`. Errors as merge plus
  `400 "line must be 4 ints"`. Client matches.

## POST api/mapedit/x/delete

- Body: `{"map_id", "confirm": <map name, or "Map <id>" if unnamed>}`. Extra 409:
  `"multi-floor maps are off: deleting one map would delete all of them"`. Client matches.

## POST api/mapedit/x/temp

- Body: `{"action": "save"|"discard"|"replace", "confirm": str, "map_id"?: int (replace only, required for it)}`.
  confirm = `"temporary map"` (save, discard) or the replaced map's name.
- Errors: 409 off-switch; `400 "unknown or missing keys"`; `400 "action must be save, discard or replace (replace takes map_id)"`;
  `400 "confirm does not match the name"`; preflight needs a temporary map (`"this needs a temporary map"`). Client matches.

## POST api/mapedit/x/mapping

- Body: `{"mode": "fast"|"clean", "confirm": <selected map name | "new map">}`. Errors: `400 "mode must be fast or clean"`,
  extra 409 `"multi-floor maps are off: a new map could replace the saved one (turn multi-floor on first)"` (when a map may exist).
  Client matches.

## POST api/mapedit/x/restore

- Body: `{"map_id", "name": <vault archive name>, "confirm": <map name>}`. Errors: `400 "no such archive in the vault for this map"`.
  Client matches (name from the vault list, `kind === "archive"`).

## POST api/mapedit/x/multi_floor

- Peer "ingress" but NOT behind `map_destructive`, no `confirm`. Body: `{"on": bool}`.
- Success: `200 {"ok": true, "result": <robot reply>}`.
- Errors: `400 "unknown or missing keys"`; `400 "on must be true or false"`;
  `409 "no saved map list yet (upload /9)"` (off only);
  `409 "multi-floor can be turned off only while the robot holds exactly one saved map"`; 502 robot refusal.

## GET api/mapedit/multi_floor

- Peer "ha". Success: `200 {"ok": true, "on": bool|null (unread), "maps": int|null (no /9)}`. No 409s.

## POST api/mapedit/select

- Body: `{"map_id": int}`. Success: `200 {"ok": true, "result": <robot reply>}` (no `id`, not journaled, not undoable).
- Errors: `400 "unknown or missing keys"`; `409 "no saved map list yet (upload /9)"`; `404 "no saved map with this id"`;
  `409 "not while a task is open"`; 502. No freshness gate.
- Client: `doSelectMap` (the later of two definitions, see M2) posts `{map_id: int}` from `#map-pick`.

## POST api/mapedit/map/select

- Body `{"map_id"}`. Goes through `_list_edit`: journaled, undoable, freshness gate applies. Errors: `400 "map is not in the saved list"`,
  `409 "the current value is unknown..."`, gate 409. Not called by the effective client (see M2).

## POST api/mapedit/map/rename

- Body: `{"map_id", "name": str 1..40 printable}`. Success: `{"ok": true, "id", "result"}`.
- Errors: `400 "name must be 1 to 40 printable characters"`, `400 "map is not in the saved list"`, `409` gate / unknown inverse.
  Does not require the selected map. Client matches.

## POST api/mapedit/map/rotate

- Body: `{"rotation": 0|90|180|270, "map_id"?: int}` (`map_id` defaults to the selected map: `400 "no map is selected"` if none).
- Errors: `400 "rotation must be 0, 90, 180 or 270"`. Client sends both. Matches.

## POST api/mapedit/undo

- Body: `{}` or `{"id": <newest edit id>}`. Success: `200 {"ok": true, "id": <undone id>, "result": <robot reply>}`.
- Errors: `400 "unknown or missing keys"`; `409 "nothing to undo"`; `409 "only the newest edit can be undone"`;
  `409 "this edit has no inverse"`; `409 "a temporary map is open"`; furniture: `409 "the robot's furniture list does not match this edit (not uploaded yet, or changed since): wait for /9, or restore from the vault"`;
  502 `"the robot refused it (code N)"` (not marked done). Edits before a class X op are "sealed" (not undoable, no error text beyond "nothing to undo").
- No freshness gate; but it arms the gate for the next edit. Client posts `{}`. Matches.

## GET api/mapedit/edits (for reference)

- `200 {"ok": true, "edits": [{id, t, kind, map_id, sent, inverse, undone: bool, sealed: bool}, ...]}` newest first.

## POST api/mapvault/backup

- Body: `{"map_id"}` (selected map only). Success: `200 {"ok": true, "name": <archive name>}`. Slow (client says up to a minute).
- Errors: `400 "unknown or missing keys"`; `409 "no saved map list yet (upload /9)"`; `400 "map is not in the saved list"`;
  `409 "only the selected map can be edited this way: select it first"`; `409 "backup failed: <reason>"`. Client matches.

## GET api/mapvault (for reference)

- `200 {"ok": true, "entries": [{time, map_id, kind: "archive"|"list", size, kept, name?}]}` (shape of entries per client use
  `e.time, e.map_id, e.kind, e.size, e.kept, e.name`; mapvault.py not read **[unverified]**).

## GET api/rooms (for reference)

- See rooms.py docstring: `{"map": bool, "pending": [...], "customized_cleaning": bool|null, "order_form", "order": [ids],
  "rooms": [{id, name, hidden, order, suction, water, water_level, times, extra, mode, route, mop_water, mop_effect,
  mop_temp, material, direction}], "unpinned": [...]}`. Always 200 (`map: false` without a live model).

---

## Mismatches and surprises

- **M1.** `calibration_points` is NOT in `GET api/map` (the plan assumes it). Derive it from `left, top, grid, height,
  scale` (formula above), or build the transform directly from those numbers. Also no image-URL field.
- **M2.** `map.js` defines `doSelectMap` twice (lines ~1315 and ~1492). The later one wins at runtime: it posts to
  `api/mapedit/select`, not `api/mapedit/map/select`. Both server routes exist and behave differently (journal/undo/
  freshness gate only on `map/select`). The new `api.js` should pick one deliberately; `select` is the app's own map-list
  route and has no 409 gate.
- **M3.** The 409 gate is keyed on the `/9` file, while the client exposes only `live_frame_id`. Retry-on-409 keyed to
  `live_frame_id` is not guaranteed to match. Use a time-bounded retry (<= 120 s) and treat a changed `GET api/map` as success.
- **M4.** `api/map/request` and all `x/*` are ingress-only; `api/map` etc. are "ha". `x/multi_floor` is exempt from
  `map_destructive`.
- **M5.** Message vs code: `carpets/cleanset` says "bits 0-31" but accepts -1..31.
- **M6.** `GET api/map` without a map is 200, not 409; callers must read `map`/`reason`.
