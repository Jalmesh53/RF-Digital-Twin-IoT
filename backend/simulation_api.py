"""Read-only snapshots of the simulation files. No GPU or live device required."""
import csv
from collections import Counter
from datetime import datetime
from functools import lru_cache
from hashlib import sha256
from io import StringIO
import json
from math import isclose
from typing import Annotated, Literal, NamedTuple

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, FiniteFloat

CSV = "simulated.csv"
RAYS = "simulation_paths.json"
META = "simulation_metadata.json"
XYZ = Annotated[list[FiniteFloat], Field(min_length=3, max_length=3)]
RunID = Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")]


class Cell(BaseModel):
    x_m: FiniteFloat
    y_m: FiniteFloat
    z_m: FiniteFloat
    frequency_mhz: int
    predicted_rx_power_dbm: FiniteFloat | None
    path_gain_db: FiniteFloat | None
    path_loss_db: FiniteFloat | None
    tx_config_id: str
    simulation_run_id: RunID
    weak: bool | None


class Point(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    receiver_id: int
    xyz_m: XYZ
    paths: int = Field(ge=0)
    point_dbm: FiniteFloat | None
    map_dbm: FiniteFloat | None
    delta_db: FiniteFloat | None
    cell_xyz_m: XYZ


class Ray(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    receiver_id: int = Field(gt=0)
    vertices_m: list[XYZ]
    interactions: list[Literal["specular_reflection", "diffuse_reflection", "refraction", "diffraction"]]
    delay_ns: FiniteFloat = Field(ge=0)
    path_gain_db: FiniteFloat | None


class SimulationStatus(BaseModel):
    state: Literal["ready", "missing", "incomplete", "invalid", "unreadable"]
    simulation_run_id: RunID | None = None
    validation_metrics: None = None
    source: Literal["simulation"] = "simulation"


class Result(BaseModel):
    simulation_run_id: RunID
    source: Literal["simulation"] = "simulation"
    validation_metrics: None = None


class Coverage(Result):
    grid_yx: list[int]
    cells: list[Cell]


class Points(Result):
    points: list[Point]


class Paths(Result):
    paths: list[Ray]


class Metadata(Result):
    metadata: dict
    walls_m: list[list[XYZ]]
    receivers_m: list[XYZ]


class Snapshot(NamedTuple):
    metadata: Metadata
    coverage: Coverage
    points: Points
    paths: Paths
    csv_bytes: bytes


def check(condition):
    if not condition:
        raise ValueError("Inconsistent simulation output")


def unique(pairs):
    obj = dict(pairs)
    check(len(obj) == len(pairs))
    return obj


def close(a, b):
    return a == b or (a is not None and b is not None and isclose(a, b, abs_tol=1e-5))


@lru_cache(maxsize=1)
def decode(metadata, csv_bytes, path_bytes):
    # Cache by exact file contents, never by timestamp or the previous good run.
    from simulation.simulate import frequency, receivers, surfaces, validate

    meta = json.loads(metadata.decode(), object_pairs_hook=unique)
    json.dumps(meta, allow_nan=False, ensure_ascii=False).encode()
    check(meta["complete"] is True and meta["source"] == "simulation")
    for name, data in ((CSV, csv_bytes), (RAYS, path_bytes)):
        check(meta["sha256"][name] == sha256(data).hexdigest())
    run = meta["simulation_run_id"]
    c, stats = meta["config"], meta["results"]
    ny, nx = map(int, validate(c))
    check(stats["grid_yx"] == [ny, nx] and frequency(c) == meta["frequency_mhz"])
    check(type(meta["runtime_s"]) in (float, int) and meta["runtime_s"] >= 0)
    check(datetime.fromisoformat(meta["started_utc"]).tzinfo is not None)
    check(meta["versions"]["sionna-rt"] and meta["variant"] == "cuda_ad_mono_polarized")
    check(meta["material_model"] and meta["rx"] and isinstance(meta["options"], dict))
    check(isinstance(c["tx"]["id"], str) and isinstance(c["scene"], str))
    tx, step = c["tx"], c["cell_m"]
    reader = csv.DictReader(StringIO(csv_bytes.decode()), strict=True)
    check(reader.fieldnames == list(Cell.model_fields))
    cells = []
    powers = []
    for i, row in enumerate(reader):
        check(None not in row and None not in row.values() and row["weak"] in ("True", "False", ""))
        cell = Cell.model_validate({k: None if v == "" else v for k, v in row.items()})
        check(cell.simulation_run_id == run and cell.tx_config_id == tx["id"]
              and cell.frequency_mhz == meta["frequency_mhz"])
        check(close(cell.x_m, (i % nx + .5)*step) and close(cell.y_m, (i // nx + .5)*step)
              and close(cell.z_m, c["rx_height_m"]))
        p, g = cell.predicted_rx_power_dbm, cell.path_gain_db
        if p is None:
            check(g is None and cell.path_loss_db is None and cell.weak is None)
        else:
            check(g is not None and close(cell.path_loss_db, -g)
                  and close(p, tx["power_dbm"] + g) and cell.weak == (p < c["weak_dbm"]))
            powers.append(p)
        cells.append(cell)
    check(len(cells) == nx * ny and len(powers) == stats["valid"] and powers)
    check(sum(bool(v.weak) for v in cells) == stats["weak"])
    check(stats["range_dbm"] == [min(powers), max(powers)])

    points = Points(simulation_run_id=run, points=stats["points"])
    rx = receivers(c)
    check(len(points.points) == len(rx))
    for i, point in enumerate(points.points, 1):
        check(point.receiver_id == i and point.xyz_m == rx[i-1])
        x, y, _ = point.xyz_m
        cell = cells[int(y / step)*nx + int(x / step)]
        check(all(close(a, b) for a, b in zip(point.cell_xyz_m, (cell.x_m, cell.y_m, cell.z_m))))
        check(close(point.map_dbm, cell.predicted_rx_power_dbm))
        delta = None if None in (point.point_dbm, point.map_dbm) else point.point_dbm - point.map_dbm
        check(close(point.delta_db, delta))
    bundle = json.loads(path_bytes.decode(), object_pairs_hook=unique)
    check(bundle["simulation_run_id"] == run)
    paths = Paths(simulation_run_id=run, paths=bundle["paths"])
    counts = Counter(ray.receiver_id for ray in paths.paths)
    check(all(counts[p.receiver_id] == p.paths for p in points.points))
    for ray in paths.paths:
        v = ray.vertices_m
        check(len(v) == len(ray.interactions)+2 and len(ray.interactions) <= c["max_depth"])
        check(v[0] == tx["xyz_m"] and v[-1] == rx[ray.receiver_id-1])
    walls = [[list(p) for p in face] for face in surfaces(c)["walls"]]
    check(len(walls) >= 4 if "rooms" in c else len(walls) == 4)
    return Snapshot(Metadata(simulation_run_id=run, metadata=meta, walls_m=walls, receivers_m=rx),
            Coverage(simulation_run_id=run, grid_yx=[ny, nx], cells=cells), points, paths, csv_bytes)


def snapshot(folder):
    try:
        files = [folder / name for name in (META, CSV, RAYS)]
        present = [p.exists() for p in files]
        if not all(present):
            return ("incomplete" if any(present) else "missing"), None
        meta, data, rays = (p.read_bytes() for p in files)
        if not all((meta, data, rays)) or meta != files[0].read_bytes():
            return "incomplete", None
        return "ready", decode(meta, data, rays)
    except OSError:
        return "unreadable", None
    except (ValueError, TypeError, LookupError, AttributeError, ArithmeticError, RecursionError, csv.Error):
        return "invalid", None


def router(folder):
    api = APIRouter(prefix="/api/simulation", tags=["Simulation"])

    @api.get("/status")
    def status() -> SimulationStatus:
        state, data = snapshot(folder)
        return SimulationStatus(state=state, simulation_run_id=data.metadata.simulation_run_id if data else None)

    def ready(run_id: RunID | None = None):
        state, data = snapshot(folder)
        if not data:
            raise HTTPException(404 if state == "missing" else 503, state)
        if run_id and run_id != data.metadata.simulation_run_id:
            raise HTTPException(409, "Simulation run changed")
        return data

    @api.get("/metadata")
    def metadata(data=Depends(ready)) -> Metadata:
        return data.metadata

    @api.get("/coverage")
    def coverage(data=Depends(ready)) -> Coverage:
        return data.coverage

    @api.get("/points")
    def points(data=Depends(ready)) -> Points:
        return data.points

    @api.get("/paths")
    def paths(data=Depends(ready)) -> Paths:
        return data.paths

    @api.get("/export", response_class=Response, responses={200: {"content": {"text/csv": {}}}})
    def export(data=Depends(ready)):
        return Response(data.csv_bytes, media_type="text/csv", headers={
            "Content-Disposition": 'attachment; filename="simulated.csv"',
            "X-Simulation-Run-ID": data.metadata.simulation_run_id})

    return api
