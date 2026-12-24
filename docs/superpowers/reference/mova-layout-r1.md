# R1 — Layout A/B/C detection (resolved by code read)

Source: `mova_local/mapimg.py` @ v0.3.20 (branch `phase1-editor`). Read in full.

## Finding

Layout auto-pick is **shipped and deterministic**, not a design stub. `layout_for(tail)` (mapimg.py:75–81):

```python
def layout_for(tail):
    if tail.get("fsm") == 1:
        return "B"
    if any(k in tail for k in ("saveMapId", "cover", "diff", "curtain")):
        return "C"
    return "A"
```

Pixel decoding per layout is `_cell(p, layout)` (mapimg.py:29–54), with per-layout translation tables. Logic is ported from Tasshack dreame-vacuum v2.0.3 `dreame/map.py` (`decode_map_data_from_partial`, `get_segments`) — a mature upstream.

The `map_layout` add-on option overrides it: `""` = auto (`layout_for`), or `A`/`B`/`C` forced.

## Impact on the redesign

- **Room identification depends on the layout.** Room ids, boxes, names come from `rooms(frame, layout)` → `decode_cells`. A wrong layout gives wrong room ids/boxes, and a room edit to a wrong id is refused ("room not on this map").
- **Zones and walls are layout-independent.** They use robot millimetres from the tail JSON (`vw`, `walls_info`, etc.), not the decoded pixels. Safe regardless of layout.
- **The coords transform is validated.** `calibration(left, top, grid, height, scale)` (mapimg.py:256–260) returns three robot points mapped to image pixels:
  - `map.x = int((vx − left) / grid × scale)`
  - `map.y = int((top + height × grid − vy) / grid × scale)` (image flipped vertically)
  for `(vx,vy) ∈ {(0,0),(1000,0),(0,1000)}`.
  This is a pure affine, so `coords.js` built as an affine from the camera's `calibration_points` reproduces it exactly. No dependence on the layout. (Plan Task 3 is correct as written.)

## Residual risk (small) and the one remaining check

The heuristic is implemented and derived from a mature integration, but only MOVA V50 Ultra fw 4.3.9 is marked tested upstream. The remaining check is a **read-only** verification on the user's real map (needs the user's OK, no changes):

1. `GET api/map` and `GET api/rooms` on the running add-on.
2. Confirm every room has a sensible id and name, and that the `rooms` list matches what the user sees in the vendor app / old editor (no "Room N" placeholders where a named room is expected, no missing rooms).
3. If wrong, the fix is to expose `map_layout` (A/B/C) in the new UI and let the user pick; the decode is otherwise unchanged.

**Decision:** proceed with the build. Room-editing tasks assume `layout_for` is correct and add a `map_layout` override control as the documented fallback.

## Live result (2026-12-24, read-only via Supervisor core API)

Read `camera.drame_l40s_ultra_pro_map` attributes on the user's running robot (device slug `drame_l40s_ultra_pro`, map_id 309, state idle). Layout decode is correct:

- room 1: Living Room (type 1, color_index 0)
- room 2: Dining Hall (type 5, color_index 1)

Valid ids, sensible type-based names, no "Room N" placeholders, no errors. `layout_for` works for this robot (MOVA/Dreame L40s Ultra Pro). R1 is resolved in practice; a `map_layout` override is not needed unless re-mapping changes this.

Open items:
- Only 2 segmented rooms exist; confirm this matches the home (robot segmentation, not a decode bug) before assuming more.
- The camera entity exposes `calibration_points`; the `api/map` web endpoint (per Task-1) exposes `left/top/grid/height/scale` instead, which `coords.js` consumes. VERIFY `api/map`'s actual JSON shape at the start of the DOM phase; if it returns `calibration_points` rather than those fields, extend `coords.makeTransform` to accept calibration points (3-point affine). Live calibration_points for reference: (0,0)->(92,1444), (1000,0)->(172,1444), (0,1000)->(92,1364).
