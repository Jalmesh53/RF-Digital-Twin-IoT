"""Provisional indoor predictions on native Windows CUDA."""
import argparse
import csv
from hashlib import sha256
from datetime import UTC, datetime
from importlib.metadata import version
import json
from pathlib import Path
import platform
import subprocess
import shutil
import tempfile
import time
from uuid import uuid4
import xml.etree.ElementTree as ET

import numpy as np

if __package__:
    from . import residential
else:
    import residential

HERE = Path(__file__).resolve().parent
CONFIG = HERE / "scene_config.json"
DATA = HERE.parent / "data"
VARIANT = "cuda_ad_mono_polarized"
OPTIONS = dict(los=True, specular_reflection=True, refraction=True,
               diffuse_reflection=False, diffraction=False)
TOL_DB = 0.05
INTERACTIONS = {1: "specular_reflection", 2: "diffuse_reflection", 4: "refraction", 8: "diffraction"}


def frequency(c):
    return 2484 if c["channel"] == 14 else 2407 + 5 * c["channel"]


def receivers(c):
    return [[x, y, c["rx_height_m"]] for x, y in c["rx_xy_m"]]


def blocked(c, xyz):
    if "rooms" in c and not residential.indoor(c, xyz):
        return True
    x, y, z = xyz
    for wall in c["partitions"]:
        a, b = wall["door_y_m"]
        if np.isclose(x, wall["x_m"]) and not (a < y < b and z < wall["door_height_m"]):
            return True
    for box in c["obstacles"]:
        start = np.array(box["min_m"])
        if np.all(start <= xyz) and np.all(xyz <= start + box["size_m"]):
            return True
    return False


def validate(c):
    def require(condition, message):
        if not condition:
            raise ValueError(message)

    json.dumps(c, allow_nan=False)
    w, h, height = room = np.asarray(c["room_m"], float)
    cell = c["cell_m"]
    require(np.all(room > 0) and cell > 0, "Invalid room or resolution")
    shape = room[:2] / cell
    require(np.allclose(shape, np.rint(shape), rtol=0, atol=1e-6)
            and np.all(shape >= 1), "Use whole cells along both axes")
    for k in ("channel", "map_samples", "path_samples", "max_paths", "max_depth", "seed"):
        require(type(c[k]) is int and 0 <= c[k] < 2**32, k)
    require(1 <= c["channel"] <= 14 and c["map_samples"] >= 2
            and min(c["max_paths"], c["path_samples"]) > 0, "Invalid channel or sampling")
    require(type(c["ceiling"]) is bool, "ceiling")
    for kind, thickness in c["materials"].values():
        require(kind in {"concrete", "wood", "plasterboard", "glass", "brick"}
                and thickness > 0, "Unsupported material or thickness")
    require(len({p["x_m"] for p in c["partitions"]}) == len(c["partitions"]), "Duplicate wall")
    for wall in c["partitions"]:
        a, b = wall["door_y_m"]
        require(0 < wall["x_m"] < w and 0 < a < b < h
                and 0 < wall["door_height_m"] < height, "Invalid partition or opening")
    bounds = []
    for box in c["obstacles"]:
        start, size = np.array(box["min_m"]), np.array(box["size_m"])
        require(np.all(start >= 0) and np.all(size > 0)
                and np.all(start + size <= room), "Obstacle outside room")
        end = start + size
        for lo, hi in bounds:
            require(not (np.all(start < hi) and np.all(end > lo)), "Overlapping obstacles")
        bounds.append((start, end))
        for wall in c["partitions"]:
            require(not start[0] <= wall["x_m"] <= end[0], "Obstacle intersects partition")
    tx = c["tx"]
    require(tx["id"] and tx["pattern"] in ("iso", "dipole", "hw_dipole")
            and tx["polarization"] in ("V", "H") and np.isfinite(tx["power_dbm"])
            and np.isfinite(c["weak_dbm"]), "Invalid antenna or power")
    require(c["rx_xy_m"], "Select at least one receiver")
    for p in [tx["xyz_m"], *receivers(c)]:
        require(len(p) == 3 and np.all(np.array(p) > 0) and np.all(p < room)
                and not blocked(c, p), f"Invalid radio position {p}")
    require(tx["xyz_m"] not in receivers(c), "Coincident radios")
    faces = surfaces(c)
    require(faces.keys() <= c["materials"].keys(), "Missing material assignment")
    return tuple(np.rint(shape[::-1]).astype(int))


def surfaces(c):
    """Group axis-aligned rectangular sheets by material, without double walls."""
    faces = {}

    def sheet(name, lo, hi):
        axes = np.diag(np.subtract(hi, lo))
        u, v = axes[np.any(axes, axis=1)]
        faces.setdefault(name, []).append([lo, lo + u, hi, lo + v])

    w, h, z = c["room_m"]
    if "rooms" in c:
        residential.add_surfaces(c, sheet)
    else:
        sheet("floor", [0, 0, 0], [w, h, 0])
        if c["ceiling"]:
            sheet("ceiling", [0, 0, z], [w, h, z])
        for x in (0, w):
            sheet("walls", [x, 0, 0], [x, h, z])
        for y in (0, h):
            sheet("walls", [0, y, 0], [w, y, z])
        for wall in c["partitions"]:
            x, (a, b) = wall["x_m"], wall["door_y_m"]
            sheet(wall["material"], [x, 0, 0], [x, a, z])
            sheet(wall["material"], [x, b, 0], [x, h, z])
            sheet(wall["material"], [x, a, wall["door_height_m"]], [x, b, z])
    for box in c["obstacles"]:
        lo = np.asarray(box["min_m"], float)
        hi = lo + box["size_m"]
        for axis in range(3):
            for side in (lo, hi):
                if side[axis] in (0, c["room_m"][axis]):
                    continue
                a, b = lo.copy(), hi.copy()
                a[axis] = b[axis] = side[axis]
                sheet(box["material"], a, b)
    return faces


def build(c, rt):
    root = ET.Element("scene", version="3.0.0")
    with tempfile.TemporaryDirectory() as folder:
        for i, (name, faces) in enumerate(surfaces(c).items()):
            mesh = Path(folder) / f"surface{i}.obj"
            with mesh.open("w") as out:
                for j, face in enumerate(faces):
                    for p in face:
                        print("v", *p, file=out)
                    k = j * 4 + 1
                    print("f", k, k+1, k+2, file=out)
                    print("f", k, k+2, k+3, file=out)
            kind, thickness = c["materials"][name]
            mat = ET.SubElement(root, "bsdf", type="itu-radio-material", id="mat-" + name)
            ET.SubElement(mat, "string", name="type", value=kind)
            ET.SubElement(mat, "float", name="thickness", value=str(thickness))
            shape = ET.SubElement(root, "shape", type="obj", id="mesh-panel_" + name)
            ET.SubElement(shape, "string", name="filename", value=mesh.as_posix())
            ET.SubElement(shape, "ref", id="mat-" + name)
        scene = rt.load_scene_from_string(ET.tostring(root, encoding="unicode"), merge_shapes=False)
    scene.frequency = frequency(c) * 1e6
    for name in surfaces(c):
        material = scene.objects["panel_" + name].radio_material
        kind, thickness = c["materials"][name]
        if (material.name != name or material.itu_type != kind
                or not np.isclose(float(material.thickness[0]), thickness)):
            raise ValueError("Unexpected material " + name)
    tx = c["tx"]
    scene.tx_array = rt.PlanarArray(num_rows=1, num_cols=1, pattern=tx["pattern"],
                                    polarization=tx["polarization"])
    scene.rx_array = rt.PlanarArray(num_rows=1, num_cols=1, pattern="iso", polarization="V")
    scene.add(rt.Transmitter(name="ap", position=tx["xyz_m"], power_dbm=tx["power_dbm"]))
    for i, p in enumerate(receivers(c)):
        scene.add(rt.Receiver(name=f"rx{i}", position=p))
    return scene


def db(gain):
    gain = np.asarray(gain, float)
    return 10 * np.log10(np.where(np.isfinite(gain) & (gain > 0), gain, np.nan))


def solve(c):
    import mitsuba as mi
    mi.set_variant(VARIANT)
    import sionna.rt as rt
    if mi.variant() != VARIANT:
        raise RuntimeError("CUDA variant required")
    shape = validate(c)
    scene = build(c, rt)
    w, h, _ = c["room_m"]
    cell = c["cell_m"]
    options = dict(OPTIONS, max_depth=c["max_depth"], seed=c["seed"])
    solver = rt.RadioMapSolver()
    maps, seconds = [], []
    for n in (c["map_samples"] // 2, c["map_samples"], c["map_samples"]):
        start = time.perf_counter()
        rm = solver(scene, center=[w/2, h/2, c["rx_height_m"]], orientation=[0, 0, 0],
                    size=[w, h], cell_size=[cell, cell], samples_per_tx=n, **options)
        grid = rm.cell_centers.numpy()
        gain = db(rm.path_gain.numpy()[0])
        if gain.shape != shape or grid.shape != shape + (3,):
            raise ValueError("Unexpected map shape")
        y, x = np.indices(shape)
        if not (np.allclose(grid[..., 0], (x+.5)*cell) and np.allclose(grid[..., 1], (y+.5)*cell)
                and np.allclose(grid[..., 2], c["rx_height_m"])):
            raise ValueError("Grid coordinates mismatch")
        maps.append(gain)
        seconds.append(time.perf_counter()-start)
    start = time.perf_counter()
    paths = rt.PathSolver()(scene, samples_per_src=c["path_samples"],
                            max_num_paths_per_src=c["max_paths"], synthetic_array=False, **options)
    a, tau = paths.cir(normalize_delays=False, out_type="numpy")
    vertices, interactions = paths.vertices.numpy(), paths.interactions.numpy()
    return grid, maps, a[..., 0], tau, vertices, interactions, seconds, time.perf_counter()-start


def compare(first, second):
    common = np.isfinite(first) & np.isfinite(second)
    if not common.any():
        raise ValueError("No common valid cells")
    delta = abs(first[common] - second[common])
    return dict(common=int(common.sum()), changed_validity=int(np.sum(np.isfinite(first) != np.isfinite(second))),
                median_db=float(np.median(delta)), p95_db=float(np.percentile(delta, 95)),
                max_db=float(delta.max()))


def value(v):
    return float(v) if np.isfinite(v) else None


def summarize(c, result):
    grid, maps, a, tau, vertices, interactions, times, path_time = result
    tx = c["tx"]
    mask = np.array([[blocked(c, p) or np.allclose(p, tx["xyz_m"]) for p in row] for row in grid])
    for gain in maps:
        gain[mask] = np.nan
    gain = maps[1]
    power = gain + tx["power_dbm"]
    repeat = compare(gain, maps[2])
    if repeat["max_db"] > TOL_DB or repeat["changed_validity"]:
        raise ValueError(f"Fixed-seed repeat failed: {repeat}")
    stats = dict(grid_yx=list(power.shape), map_seconds=times, path_seconds=path_time,
                 sampling_change=compare(maps[0], gain), fixed_seed_change=repeat,
                 masked=int(mask.sum()), valid=int(np.isfinite(power).sum()),
                 weak=int((power < c["weak_dbm"]).sum()),
                 range_dbm=[float(np.nanmin(power)), float(np.nanmax(power))], points=[])
    lines = []
    paths = []
    for i, p in enumerate(receivers(c)):
        valid = tau[i, 0, 0, 0] >= 0
        weights = np.abs(a[i, 0, 0, 0]).astype(float)**2
        estimate = db(weights[valid].sum()) + tx["power_dbm"]
        x, y = (np.array(p[:2]) / c["cell_m"]).astype(int)
        indices = np.flatnonzero(valid)
        rays = []
        for j in indices[np.argsort(-weights[indices])]:
            kinds = interactions[:, i, 0, 0, 0, j]
            hits = vertices[:, i, 0, 0, 0, j][kinds != 0]
            ray = np.vstack([tx["xyz_m"], hits, p])
            paths.append(dict(receiver_id=i+1, vertices_m=ray.tolist(),
                              interactions=[INTERACTIONS[int(k)] for k in kinds if k],
                              delay_ns=float(tau[i, 0, 0, 0, j]) * 1e9,
                              path_gain_db=value(db(weights[j]))))
            if len(rays) < 5:
                rays.append(ray)
        lines.append(rays)
        stats["points"].append(dict(receiver_id=i+1, xyz_m=p, paths=len(indices), point_dbm=value(estimate),
                                    map_dbm=value(power[y, x]), delta_db=value(estimate-power[y, x]),
                                    cell_xyz_m=grid[y, x].tolist()))
    return stats, gain, power, lines, paths


def save_csv(path, c, run_id, grid, gain):
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["x_m", "y_m", "z_m", "frequency_mhz", "predicted_rx_power_dbm",
                         "path_gain_db", "path_loss_db", "tx_config_id", "simulation_run_id", "weak"])
        for p, g in zip(grid.reshape(-1, 3), gain.flat):
            power = g + c["tx"]["power_dbm"]
            writer.writerow([*p, frequency(c), value(power), value(g), value(-g), c["tx"]["id"],
                             run_id, bool(power < c["weak_dbm"]) if np.isfinite(power) else None])


def plots(folder, c, power, lines):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.patches import Rectangle
    w, h, _ = c["room_m"]
    tx = c["tx"]["xyz_m"]
    for coverage in (True, False):
        fig, ax = plt.subplots(figsize=(9, 6), layout="constrained")
        ax.set(xlim=(0, w), ylim=(0, h), xlabel="X (m)", ylabel="Y (m)", aspect="equal")
        ax.set_facecolor("#edf1f6")
        if coverage:
            im = ax.imshow(power, origin="lower", extent=(0, w, 0, h), cmap="viridis",
                           interpolation="nearest")
            fig.colorbar(im, ax=ax, label="Predicted received power (dBm)", shrink=.85)
            y, x = np.where(power < c["weak_dbm"])
            ax.scatter((x+.5)*c["cell_m"], (y+.5)*c["cell_m"], s=9, color="#ff8070",
                       label=f"Below {c['weak_dbm']} dBm")
            title = f"Predicted coverage   /   {frequency(c)} MHz   /   z = {c['rx_height_m']} m"
        else:
            title = "Strongest paths   /   plan projection, up to five per receiver"
            for rays, color in zip(lines, plt.cm.tab10(np.arange(len(lines)) % 10)):
                for j, ray in reversed(list(enumerate(rays))):
                    ax.plot(*ray[:, :2].T, ".-", color=color, lw=2 if j == 0 else 1,
                            alpha=1 if j == 0 else .55)
        if "rooms" in c:
            residential.draw(c, ax)
        for wall in c["partitions"]:
            a, b = wall["door_y_m"]
            ax.vlines([wall["x_m"]]*2, [0, b], [a, h], color="#172234", lw=5)
        for box in c["obstacles"]:
            ax.add_patch(Rectangle(box["min_m"][:2], *box["size_m"][:2], edgecolor="#172234",
                                   facecolor="none", hatch="///"))
        ax.scatter(*tx[:2], marker="*", s=260, c="#ffbb38", edgecolors="black", zorder=5, label="AP")
        for i, p in enumerate(receivers(c)):
            ax.text(*p[:2], str(i+1), ha="center", va="center", weight="bold",
                    bbox=dict(boxstyle="circle", fc="white", ec="#172234"))
        ax.legend(loc="lower center", bbox_to_anchor=(.5, 1), ncol=2, frameon=False)
        label = "1BHK   /   APPROXIMATE   /   SIMULATED" if "rooms" in c else "DEMO ROOM   /   SIMULATED"
        ax.set_title(label + "\n" + title, loc="left", pad=32)
        fig.savefig(folder / ("coverage.png" if coverage else "paths.png"), dpi=150)
        plt.close(fig)


def run(c, folder=DATA):
    validate(c)
    start = time.perf_counter()
    stamp = datetime.now(UTC).isoformat()
    run_id = uuid4().hex
    with tempfile.TemporaryFile() as log:
        monitor = subprocess.Popen(["nvidia-smi", "-i", "0", "--query-gpu=memory.used",
                                    "--format=csv,noheader,nounits", "-lms", "200"], stdout=log)
        try:
            result = solve(c)
        finally:
            monitor.terminate()
            monitor.wait()
        log.seek(0)
        samples = [int(v) for v in log.readlines() if v.strip().isdigit()]
    stats, gain, power, lines, paths = summarize(c, result)
    folder.mkdir(parents=True, exist_ok=True)
    meta = dict(map_samples_per_tx=[c["map_samples"] // 2, c["map_samples"], c["map_samples"]],
                simulation_run_id=run_id, started_utc=stamp, config=c,
                source="simulation", frequency_mhz=frequency(c), variant=VARIANT,
                material_model="ITU-R P.2040-4, thickness in metres", rx="1x1 iso V",
                options=OPTIONS, synthetic_array=False, repeat_tolerance_db=TOL_DB,
                versions={k: version(k) for k in ("sionna-rt", "drjit", "mitsuba", "numpy", "matplotlib")},
                python=platform.python_version(), results=stats,
                gpu_used_mib=dict(device_index=0, poll_ms=200, samples=len(samples), initial=samples[0] if samples else None,
                                  peak=max(samples, default=None)), runtime_s=time.perf_counter()-start)
    # Publish on the same volume. Only the final metadata replacement commits a run.
    # A private TemporaryDirectory on Windows can leave renamed outputs owner-only.
    # Use normal project directory inheritance for these published artifacts.
    stage = folder / (".staging-" + run_id)
    stage.mkdir()
    try:
        plots(stage, c, power, lines)
        extra = []
        if "rooms" in c:
            residential.floorplan(c, stage)
            extra.append("home_floorplan.png")
        save_csv(stage / "simulated.csv", c, run_id, result[0], gain)
        (stage / "simulation_paths.json").write_text(json.dumps(
            dict(simulation_run_id=run_id, paths=paths), allow_nan=False, separators=(",", ":")))
        meta["sha256"] = {name: sha256((stage / name).read_bytes()).hexdigest()
                          for name in ("simulated.csv", "simulation_paths.json")}
        meta.update(complete=True, runtime_s=time.perf_counter()-start)
        (stage / "simulation_metadata.json").write_text(json.dumps(meta, indent=2, allow_nan=False))
        for name in ("coverage.png", "paths.png", *extra, *meta["sha256"], "simulation_metadata.json"):
            (stage / name).replace(folder / name)
    finally:
        shutil.rmtree(stage)
    print(json.dumps(meta, indent=2))
    return meta


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=CONFIG)
    args = parser.parse_args()
    run(json.loads(args.config.read_text(encoding="utf-8-sig")))
