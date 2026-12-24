"""mova_local.plan: the plan the card draws. The reference below is the pre-move card/export_plan.py export(), frozen."""
import json
import subprocess
import sys
from pathlib import Path

from mova_local import plan

ROOT = Path(__file__).resolve().parent.parent


def reference_export(api_map, api_rooms):  # verbatim copy of the old card/export_plan.py logic
    def outline(walls):
        return [[w["x0"], w["y0"], (w.get("raw") or {}).get("type", 0)]
                for w in walls if (w["x0"], w["y0"]) != (w["x1"], w["y1"])]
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


def seg(x0, y0, x1, y1, t=None):
    return {"x0": x0, "y0": y0, "x1": x1, "y1": y1, **({"raw": {"type": t}} if t is not None else {})}


API_MAP = {
    "map_id": 3,
    "rooms": [{"id": 1, "name": "Hall", "type": 1, "hidden": False, "x": 5, "y": 6},
              {"id": 2, "name": "Gone", "type": 2, "hidden": True, "x": 1, "y": 1},
              {"id": 3, "name": "NoWalls", "type": 3, "hidden": False, "x": 2, "y": 2},
              {"id": 4, "name": "Den", "type": 4, "x": 50, "y": 60}],
    "floor_plan": {"rooms": [{"id": 1, "walls": [seg(0, 0, 10, 0, 1), seg(10, 0, 10, 0), seg(10, 0, 10, 10, 0),
                                                 seg(10, 10, 0, 0)]},
                             {"id": 2, "walls": [seg(0, 0, 1, 1, 1)]},
                             {"id": 4, "walls": [seg(20, 20, 30, 20, 1), seg(30, 20, 30, 30, 1)]}],
                   "doors": [seg(1, 2, 3, 4), seg(5, 6, 7, 8)]},
    "furniture": [{"id": 4, "type": 2, "name": "Bed", "room": 1, "x": 1, "y": 2, "w": 3, "h": 4, "angle": 90,
                   "hidden": False},
                  {"id": 5, "type": 2, "name": "Hid", "room": 1, "x": 1, "y": 2, "w": 3, "h": 4, "angle": 0,
                   "hidden": True}],
    "charger": {"x": 1, "y": 2, "a": 3, "extra": 9},
}
API_ROOMS = {"rooms": [{"id": 1, "material": 2, "direction": 0}, {"id": 4, "material": 1, "direction": 90}]}


def test_build_equals_old_export_byte_for_byte():
    new, old = plan.build(API_MAP, API_ROOMS), reference_export(API_MAP, API_ROOMS)
    assert new == old
    assert json.dumps(new, separators=(",", ":")) == json.dumps(old, separators=(",", ":"))
    assert [r["id"] for r in new["rooms"]] == [1, 4]


def test_build_minimal_map():
    m = {"map_id": 1, "rooms": [], "floor_plan": {"rooms": []}}
    assert plan.build(m, {}) == reference_export(m, {}) == {"map_id": 1, "rooms": [], "doors": [], "furniture": [],
                                                            "charger": None}


def test_cli_wrapper_output_identical(tmp_path):
    (tmp_path / "m.json").write_text(json.dumps(API_MAP))
    (tmp_path / "r.json").write_text(json.dumps(API_ROOMS))
    out = subprocess.run([sys.executable, str(ROOT / "card" / "export_plan.py"), str(tmp_path / "m.json"),
                          str(tmp_path / "r.json")], capture_output=True, text=True, check=True).stdout
    assert out == json.dumps(reference_export(API_MAP, API_ROOMS), separators=(",", ":")) + "\n"


def test_cli_self_check():
    out = subprocess.run([sys.executable, str(ROOT / "card" / "export_plan.py"), "--self-check"],
                         capture_output=True, text=True, check=True).stdout
    assert out.strip() == "self-check ok"


def test_map_doc_from_frame():
    from test_mapimg import make_frame
    tail = {"walls_info": {"room_walls": []}}
    f = make_frame(tail=tail)
    doc = plan.map_doc(f)
    assert doc is not None and doc["map_id"] == f.map_id and doc["rooms"]
    assert {"x", "y", "id", "name", "type", "hidden"} <= set(doc["rooms"][0])


def test_build_on_a_map_doc_from_a_frame():
    from test_mapimg import make_frame
    from test_mapimg import B_ID, seg_inf_default
    w = {"type": 1, "beg_pt_x": 0, "beg_pt_y": 0, "end_pt_x": 10, "end_pt_y": 0, "normal_x": 0.0, "normal_y": 1.0}
    tail = {"seg_inf": seg_inf_default(), "walls_info": {"storeys": [{"rooms": [{"room_id": B_ID, "walls": [w]}],
                                                                       "doors": []}]}}
    doc = plan.map_doc(make_frame(tail=tail))
    assert doc["floor_plan"] is not None
    out = plan.build(doc, {"rooms": []})
    assert out["rooms"] and out["rooms"][0]["material"] is None
    assert out["map_id"] == doc["map_id"] and out["doors"] == [] and out["charger"] is not None
