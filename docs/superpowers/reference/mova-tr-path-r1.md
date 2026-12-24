# R1 — `tr` cleaning-path decode on the Dreame L40s

Date: 2026-12-24
Milestone: 0 (R1 gate) of the glass-card multi-floor + path plan.
Robot: Dreame L40s Ultra Pro, map_id 309 (fork running as the local add-on).
Reference decoder: upstream PR #60 (`JustAnotherPU/mova-local-ha`), tested there on a MOVA S70 (fw 4.3.9) + V50.

## Decision

**Adopt PR #60's `tr` path decoder as-is on the L40s.** Units and the step-letters observed on this
robot match PR #60's parser exactly. No adaptation needed. One caveat (mop passes) is listed below and
is low risk.

## How the sample was captured

A temporary read-only route `GET /api/map/_trspike` was added to `mova_local/ui/map.py` (returns the live
frame's raw `tr` + `laser_obstacle` tail keys + the saved map's mm bbox; reverted after, not committed). The
fork was deployed + rebuilt. The robot ran a short clean (mop detached → sweep-only). A poller sampled the
route over SSH (`127.0.0.1:8099`, reachable from the SSH add-on — the fork uses host networking) every ~2 s;
50 of 90 samples carried a `tr`, 36 unique values across frames 4–~40.

## Raw `tr` samples

```
frame 4  : S10,2191L53,0
frame 5  : l123,2190L53,0L56,0L56,1L55,1L52,0L61,1L55,0L57,0
frame 6  : l618,2193L51,0L51,0L55,0L57,-1L50,0L51,0L51,0L51,0L51,0L51,0
...
mid      : l3026,4323
```

Each live frame restates its own segment: it **starts with an absolute `l<x>,<y>`** (re-anchor) then a run of
relative `L<dx>,<dy>` steps. The very first frame of the clean opened with a piece-start `S<x>,<y>`.

## What matched PR #60

- **Token grammar** `([MWSLlP])(-?\d+),(-?\d+)` — letters seen on the L40s: **`S`** (sweep piece-start),
  **`l`** (absolute line, continues the line, also across frames), **`L`** (relative line). All three behave
  exactly as PR #60's `parse_path` assumes (S in `STARTS`; `l` absolute; `L` relative to the previous point).
- **Cross-frame accumulation.** Feeding each frame's `tr` to `parse_path(text, last, kind)` with `last` = the
  previous point reconstructs one continuous route; the leading absolute `l` re-anchors each frame correctly.
- **Units = mm, scale factor = 1.** Decoded 172 points spanned x∈[10, 4101], y∈[2190, 6571]. Saved-map bbox
  (from the frame): x∈[-1150, 4800], y∈[-1550, 18050] (left −1150, top −1550, grid 50, width 119, height 392).
  `path_scale`: **172/172 points inside at k=1, 0 inside at k=10 → picks k=1.** So the robot sends the path in
  the same mm units the map uses; no ×10 needed on this model.
- **`laser_obstacle`** is a tail key on these frames (none fired during this short clean, so no entries to
  decode; the key's presence matches PR #60).

## Caveat (verify later, does not block)

- **`M` (mop) / `W` (sweep+mop) piece-starts were not observed** — the mop pad was detached, so this was a
  sweep-only run and only `S` appeared. `M`/`W` are piece-starts handled by the *same* code path as `S`
  (they're in `STARTS`), so the risk is low, but the mop-pass behaviour (the two-task "mopping after
  sweeping" split, the `P` pass-mark logic in `_watch_task`) is **unverified on the L40s**. Re-check with the
  mop attached during M5 manual testing; nothing in M1–M4 depends on it.
- `P` (the add-on's own pass-mark) and history-map tracks (`history_track`) were not exercised here — they're
  internal to the add-on, verified by PR #60's own tests, adopted in M1.

## Tail keys seen on the L40s live frame (for reference)

`tr`, `laser_obstacle`, `robot`, `charger`, `fsm`, `curid`, `mtid`, `cleanset`, `carpetcleanset`, `moptype`,
`sneak_areas`, `MaintenanceTaskType`, `completeFlag`, `cleaningProcess`, `iscleanlog`, `timestamp_ms` (+ ~50
more property keys). The path lives in `tr`; obstacles in `laser_obstacle` — same keys PR #60 reads.
