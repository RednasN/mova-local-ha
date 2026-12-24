"""The map page (PHASE2 §E F8): serves map.html, map.css and map.js to the ingress proxy only, and the read-only
geometry the page draws (GET /api/map, GET /api/map/image).

The page is plain HTML, CSS and vanilla JS with relative URLs only (ingress prefixes the path), served at the ingress
root depth like the setup page: "/map", "/map.css", "/map.js". Loading it only reads; every change is a button press.
It calls the routes of mapedit.MapEdit (class R incl. thresholds, curtains, low_lying, carpets, carpets/cleanset,
furniture, floor_plan/wall, floor_plan/reset and GET multi_floor; vault; class X incl. x/multi_floor, which takes no typed name),
rooms.Rooms (never order/clear's route), shortcuts.Shortcuts (delete with the typed name; no run route: running stays the
start_shortcut send_command), cruise.Cruise, settings.Settings' DND routes (never time_zone), the two GET routes
below, and one route slice W adds. The robot-reading lists (shortcuts, cruise, DND) are read at page load and after
their own actions only; 6.7 only on the "Read state" button.
    POST /api/map/request   {} -> sends 6/1 (the request_map payload) through ctx.call even when docked, and feeds
                            the reply's frame (out piid 1, or the upload named by piid 3, as extras._iframe reads it)
                            into forward.live, so MapEdit's class X preflight sees a live frame. 404 is tolerated.

GET /api/map (peer "ha"), the selected saved map of upload /9, the map MapEdit edits and takes inverses from:
    {"map": bool, "reason": str | None, "destructive_enabled": bool, "maps": [{"map_id", "name", "selected"}],
     "map_id", "name", "rotation",                       # name: saved name, else "Map <id>" (F5's confirm rule)
     "left", "top", "grid", "width", "height", "scale",  # image pixel = ((x - left) / grid * scale,
                                                         #                (top + height * grid - y) / grid * scale)
     "rooms": [{"id", "name", "type", "hidden", "x0", "y0", "x1", "y1", "x", "y"}],  # mapdata names, mapimg boxes
                                                         # (a room without pixels has no box: null coordinates)
     "room_types": {str type: name}, "walls" | "no_go" | "no_mop": [[x0, y0, x1, y1], ...],
     "charger": {"x", "y", "a"} | None, "robot": {"x", "y", "a"} | None, "live_frame_id": int | None,
     "lists": {kind: [{"box": [x0, y0, x1, y1] | None, "raw": item as read}] | None},
         # kind: walls, no_go, no_mop (vw), passable, impassable, ramps (vws), curtains, low_lying (asa quads).
         # Taken from mapdata.inverse, so every item the robot holds is listed verbatim (none skipped): the page
         # posts `raw` for an item it keeps, and mapedit's full-list routes send it back unchanged (PLAN3 A).
         # None: the current value is unknown, so the kind cannot be edited.
     "carpets": [{"id", "shape", "type", "box", "raw"}] | None,   # vw.addcpt as mapdata reads it
     "carpet_cleanset": [[from, id, type, bits], ...] | None,     # the saved map's, else the live frame's (same map)
     "furniture": [Furniture] | None,  # mapdata's model key as it is (slice F); None: the map has no
                                         # funiture_info, so the page hides its furniture section
     "floor_plan": {"rooms": [{"id", "walls": [Segment]}], "doors": [Segment]} | None}  # mapdata's model key
                                         # (walls_info); None hides the walls-and-doors section
    With "map" false only "reason", "destructive_enabled" and "maps" are filled.
GET /api/map/image (peer "ha"): the PNG of the same mapimg.build, so the numbers above match its pixels.
GET /api/map/path (peer "ha"): the robot's path and obstacles of the current or last clean (forward.path_view), or
    of a past clean from its history map (gallery.Gallery.history, forward.history_track); shape in ENTITIES §6.7.
    Query: `since` (int) and `id` (the path id the caller holds) for the new points only; `track` (the record's
    start time, epoch s) for a past clean, 404 with the reason when its map is encrypted, not stored or has no path.
    It answers from what the add-on holds (memory, map_path.txt, the stored uploads) and never calls the robot.

Wiring (slice W, __main__.py), one line in the provider list (edit = the mapedit.MapEdit instance):
    providers = [..., ui.map.MapPage(forward.saved_map_file, lambda: forward.live, lambda: edit.destructive_enabled,
                                    forward, gallery)]
"""
import re
import urllib.parse
from pathlib import Path

from .. import entities, mapdata, mapimg, plan
from ..forward import history_track

_DIR = Path(__file__).parent
_CSP = "default-src 'self'; object-src 'none'; base-uri 'none'"  # the page has no inline script or style
_TYPES = {"html": "text/html", "css": "text/css", "js": "text/javascript"}
ROOM_TYPES = {str(k): v for k, v in mapimg.ROOM_TYPE_NAMES.items() if k}


def _file(name):
    body = (_DIR / name).read_bytes()
    headers = {"Content-Type": f"{_TYPES[name.rsplit('.', 1)[1]]}; charset=utf-8", "Cache-Control": "no-store",
               "X-Content-Type-Options": "nosniff", "Content-Security-Policy": _CSP}

    async def handler(ctx, req, body_):
        return 200, body, headers
    return handler


def _boxes(items):
    return [[i["x0"], i["y0"], i["x1"], i["y1"]] for i in items or ()]


def _box(item, sort):
    """The first four values as a box (sorted corners for an area), or the bounding box of an 8-value quad."""
    if not (isinstance(item, list) and len(item) >= 4 and all(type(v) in (int, float) for v in item[:4])):
        return None
    if len(item) == 8 and all(type(v) in (int, float) for v in item):
        xs, ys = item[0::2], item[1::2]
        return [min(xs), min(ys), max(xs), max(ys)]
    x0, y0, x1, y1 = item[:4]
    return [min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)] if sort else [x0, y0, x1, y1]


def _list(raw, sort):
    return None if raw is None else [{"box": _box(i, sort), "raw": i} for i in raw]


def lists(model):
    """{kind: [{"box", "raw"}] | None} of every full-list kind the page edits, from mapdata.inverse (verbatim)."""
    inv = {k: mapdata.inverse(model, k) for k in ("vw", "vws", "curtain", "asa")}
    vw, vws = (inv[k][k] if inv[k] else {} for k in ("vw", "vws"))
    out = {name: _list(vw.get(key) if inv["vw"] else None, sort)
           for name, key, sort in (("walls", "line", False), ("no_go", "rect", True), ("no_mop", "mop", True))}
    out.update({name: _list(vws.get(key) if inv["vws"] else None, sort)
                for name, key, sort in (("passable", "vwsl", False), ("impassable", "npthrsd", False),
                                        ("ramps", "ramp", True))})
    out["curtains"] = _list(inv["curtain"]["curtain"]["line"] if inv["curtain"] else None, False)
    out["low_lying"] = _list(inv["asa"]["asa"] if inv["asa"] else None, True)
    return out


def _carpets(model):
    added = model["carpets"]["added"]
    return None if added is None else [{"id": c["id"], "shape": c["shape"], "type": c["carpet_type"],
                                        "box": [c["x0"], c["y0"], c["x1"], c["y1"]], "raw": c["raw"]} for c in added]


class MapPage:
    name = "map_page"
    poll = ()
    commands = {}
    send_commands = {}

    def __init__(self, saved_file, live_frame, destructive_enabled=lambda: False, forward=None, gallery=None):
        """saved_file(): path of upload /9 or None. live_frame(): newest live frames.Frame or None. forward: the
        forward.Forward whose path GET /api/map/path serves; gallery: the gallery.Gallery whose history maps it reads."""
        self._saved_file, self._live_frame, self._destructive = saved_file, live_frame, destructive_enabled
        self._forward, self._gallery = forward, gallery
        self._cache = None  # (/9 stat key, (saved list, selected entry, SavedMap or None, model or None))
        self._plan_cache = None  # (/9 stat key, {map_id: plan dict}) for the saved maps that have a floor plan
        self.routes = {("GET", "/map"): (_file("map.html"), "ingress"),
                       ("GET", "/map.css"): (_file("map.css"), "ingress"),
                       ("GET", "/map.js"): (_file("map.js"), "ingress"),
                       ("GET", "/api/map"): (self._map, "ha"),
                       ("GET", "/api/map/image"): (self._image, "ha"),
                       ("GET", "/api/map/path"): (self._path, "ha"),
                       ("GET", "/api/map/plan"): (self._plan, "ha"),
                       ("GET", "/api/map/plans"): (self._plans, "ha"),
                       ("GET", "/api/map/active"): (self._active, "ha")}
        # serve every ES module under /js/ (not the *.test.js files) so a new module never 404s
        for _p in sorted((_DIR / "js").glob("*.js")):
            if not _p.name.endswith(".test.js"):
                self.routes[("GET", f"/js/{_p.name}")] = (_file(f"js/{_p.name}"), "ingress")

    def configs(self, ctx):
        return ()

    def states(self, ctx):
        return {}

    def _selected(self):
        """(saved list or None, selected entry or None, SavedMap or None, model or None), cached by the /9 stat."""
        path = self._saved_file()
        try:
            st = path.stat()
            key = (st.st_mtime_ns, st.st_size)
            if self._cache is None or self._cache[0] != key:
                saved = mapdata.saved_maps(path.read_bytes())
                entry = next((m for m in saved["maps"] if m["selected"]), None)
                frame = entry["frame"] if entry else None
                built = mapimg.build(frame) if frame is not None else None
                self._cache = key, (saved, entry, built, mapdata.from_frame(frame) if built else None)
        except (AttributeError, OSError):
            return None, None, None, None
        return self._cache[1]

    def _plan_set(self):
        """{map_id: plan} for every saved map with a floor plan, cached by the /9 stat. A map without cells or without
        walls_info (floor_plan None) has no plan and is left out. The per-room material/direction are robot state this
        page does not hold, so they are None in every plan."""
        try:
            st = self._saved_file().stat()
            key = (st.st_mtime_ns, st.st_size)
        except (AttributeError, OSError):
            return {}
        if self._plan_cache is None or self._plan_cache[0] != key:
            plans = {}
            saved = self._selected()[0]
            for m in saved["maps"] if saved else ():
                try:
                    doc = plan.map_doc(m["frame"]) if m["frame"] is not None and m["map_id"] is not None else None
                    if doc is not None and doc.get("floor_plan") is not None:
                        plans[m["map_id"]] = plan.build(doc, {"rooms": []})
                except Exception:  # one corrupt saved map must not 500 /plan and /plans for every map
                    continue
            self._plan_cache = key, plans
        return self._plan_cache[1]

    async def _plan(self, ctx, req, body):
        q = urllib.parse.parse_qs(req.query or "")
        want = (q.get("map_id") or [""])[0]
        saved, entry = self._selected()[:2]
        if want:
            if not re.fullmatch(r"[0-9]{1,12}", want):
                return 400, {"ok": False, "error": "bad map_id"}, {}
            map_id = int(want)
        elif entry is not None:
            map_id = entry["map_id"]
        else:
            return 404, {"ok": False, "error": "no selected saved map"}, {}
        found = self._plan_set().get(map_id)
        if found is None:
            return 404, {"ok": False, "error": "no plan for this map"}, {}
        return 200, found, {}

    async def _plans(self, ctx, req, body):
        entry = self._selected()[1]
        return 200, {"selected": entry["map_id"] if entry else None, "plans": self._plan_set()}, {}

    async def _active(self, ctx, req, body):
        saved, entry = self._selected()[:2]
        try:
            updated = self._saved_file().stat().st_mtime
        except (AttributeError, OSError):
            updated = 0
        return 200, {"selected": entry["map_id"] if entry else None,
                     "name": (entry["name"] or f"Map {entry['map_id']}") if entry else "", "updated_at": updated,
                     "maps": [{"map_id": m["map_id"], "name": m["name"] or f"Map {m['map_id']}",
                               "selected": m["selected"]}
                              for m in (saved or {}).get("maps", ()) if m["map_id"] is not None]}, {}

    async def _map(self, ctx, req, body):
        saved, entry, built, model = self._selected()
        out = {"map": False, "reason": None, "destructive_enabled": bool(self._destructive()),
               "maps": [{"map_id": m["map_id"], "name": m["name"] or f"Map {m['map_id']}", "selected": m["selected"]}
                        for m in (saved or {}).get("maps", ()) if m["map_id"] is not None]}
        if built is None:
            out["reason"] = ("no saved map list yet (upload /9)" if saved is None else "no map is selected" if entry
                             is None else "the selected map cannot be decoded")
            return 200, out, {}
        live = self._live_frame()
        boxes = built.rooms
        rooms = []
        for rid, r in model["rooms"].items():
            b = boxes.get(rid, {})
            rooms.append({"id": r["id"], "name": r["name"], "type": r["type"], "hidden": r["hidden"],
                          **{k: b.get(k) for k in ("x0", "y0", "x1", "y1", "x", "y")}})
        out.update(map=True, map_id=entry["map_id"], name=entry["name"] or f"Map {entry['map_id']}",
                   rotation=entry["rotation"], left=built.left, top=built.top, grid=built.grid, width=built.width,
                   height=built.height, scale=built.scale, rooms=rooms, room_types=ROOM_TYPES,
                   walls=_boxes(model["walls"]), no_go=_boxes(model["no_go"]), no_mop=_boxes(model["no_mop"]),
                   charger=built.charger, robot=mapimg.vacuum_position(built, live, entities.on_dock(ctx.cache)),
                   live_frame_id=live.frame_id if live is not None else None, lists=lists(model),
                   carpets=_carpets(model), carpet_cleanset=self._cleanset(model, entry, live),
                   floor_plan=model["floor_plan"])
        if "furniture" in model:  # slice F's key (absent before F is merged); None or absent hides the section
            out["furniture"] = model["furniture"]
        return 200, out, {}

    @staticmethod
    def _cleanset(model, entry, live):
        """The saved map's carpetcleanset, else the live frame's of the same map (as mapedit's route reads it)."""
        cs = model["carpet_cleanset"]
        if cs is None and live is not None:
            cs = mapdata.live_carpet_cleanset(live, entry["map_id"])
        return cs if isinstance(cs, list) else None

    async def _image(self, ctx, req, body):
        built = self._selected()[2]
        if built is None:
            return 404, {"ok": False, "error": "no selected saved map"}, {}
        return 200, built.png, {"Content-Type": "image/png", "Cache-Control": "no-store"}

    async def _path(self, ctx, req, body):
        q = {k: v[0] for k, v in urllib.parse.parse_qs(req.query or "").items()}
        f = self._forward
        if f is None:
            return 404, {"ok": False, "error": "no path"}, {}
        history = self._gallery.history() if self._gallery is not None else []
        track = q.get("track", "")
        if track:
            return self._track(int(track) if re.fullmatch(r"[0-9]{1,12}", track) else None, history)
        since = q.get("since", "")
        view = f.path_view(int(since) if re.fullmatch(r"[0-9]{1,9}", since) else 0, q.get("id"))
        return 200, {**view, "tracks": [start for start, _item, stored in history if stored]}, {}

    def _track(self, start, history):
        """A past clean from its history map: the path_view shape plus the record's basics, else 404 with the reason."""
        item = next((item for s, item, _stored in history if s == start), None)
        frame, reason = self._gallery._history_frame(item) if item else (None, "no such clean")
        found = history_track(frame) if frame is not None else None
        if found is None:
            return 404, {"available": False, "reason": reason or "no path in its history map"}, {}
        points, k, obstacles = found
        args = item[3]
        area, minutes = (args.get(p) if type(args.get(p)) is int else None for p in (3, 2))
        return 200, {"id": f"t{start}", "from": 0, "n": len(points), "k": k, "points": points, "obstacles": obstacles,
                     "start": start, "map_id": frame.map_id, "area": area, "minutes": minutes,
                     "completed": args.get(13) == 1 or args.get(13) is True}, {}
