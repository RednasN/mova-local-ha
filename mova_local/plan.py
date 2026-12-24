"""The map `plan` the mova-glass-card draws (rooms, doors, furniture, charger) from a saved map's /api/map document.

Pure: no I/O, standard library only (map_doc reuses mapdata and mapimg).

build(api_map: dict, api_rooms: dict) -> dict
    api_map: the GET /api/map document (map_id, rooms [{id, name, type, hidden, x, y}], floor_plan, furniture,
    charger). api_rooms: the GET /api/rooms document (rooms [{id, material, direction}]). Returns, as one dict:
    map_id, rooms [{id, name, type, material, direction, poly [[x, y, wall_type]...], label [x, y]}],
    doors [[x0, y0, x1, y1]], furniture [{id, type, name, room, x, y, w, h, angle}], charger {x, y, a} or None.
    All coordinates are robot millimetres. wall_type is the type of the wall from that vertex to the next one
    (1 = outer wall, 0 = inner wall), as the robot reports it in floor_plan.

map_doc(frame) -> dict | None
    The api_map subset build() reads, for a decoded saved-map frame (mapdata.from_frame + mapimg.build), so a plan
    can be made per saved map without the selected-map machinery. None when the frame has no cells.
"""
from . import mapdata, mapimg


def outline(walls):
    """floor_plan walls -> polygon [[x, y, type]]; zero-length walls (the robot's corner markers) are dropped."""
    return [[w["x0"], w["y0"], (w.get("raw") or {}).get("type", 0)]
            for w in walls if (w["x0"], w["y0"]) != (w["x1"], w["y1"])]


def build(api_map, api_rooms):
    settings = {r["id"]: r for r in api_rooms.get("rooms", [])}
    walls = {r["id"]: r["walls"] for r in api_map["floor_plan"]["rooms"]}
    rooms = []
    for r in api_map["rooms"]:
        if r.get("hidden") or r["id"] not in walls:
            continue
        s = settings.get(r["id"], {})
        rooms.append({"id": r["id"], "name": r["name"], "type": r["type"], "material": s.get("material"),
                      "direction": s.get("direction"), "poly": outline(walls[r["id"]]), "label": [r["x"], r["y"]]})
    doors = [[d["x0"], d["y0"], d["x1"], d["y1"]] for d in api_map["floor_plan"].get("doors", [])]
    furniture = [{k: f[k] for k in ("id", "type", "name", "room", "x", "y", "w", "h", "angle")}
                 for f in api_map.get("furniture", []) if not f.get("hidden")]
    ch = api_map.get("charger") or {}
    return {"map_id": api_map["map_id"], "rooms": rooms, "doors": doors, "furniture": furniture,
            "charger": {k: ch.get(k) for k in ("x", "y", "a")} if ch else None}


def map_doc(frame):
    built = mapimg.build(frame)
    if built is None:
        return None
    model = mapdata.from_frame(frame)
    rooms = []
    for rid, r in model["rooms"].items():
        b = built.rooms.get(rid, {})
        rooms.append({"id": r["id"], "name": r["name"], "type": r["type"], "hidden": r["hidden"],
                      "x": b.get("x"), "y": b.get("y")})
    doc = {"map_id": frame.map_id, "rooms": rooms, "floor_plan": model["floor_plan"], "charger": built.charger}
    if model.get("furniture") is not None:
        doc["furniture"] = model["furniture"]
    return doc
