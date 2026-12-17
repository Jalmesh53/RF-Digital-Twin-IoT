"""Run from the project root with python -m unittest -v simulation.test_simulation."""
import contextlib
import csv
import io
import math
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

from simulation import simulate as sim


def check_paths(test, rays):
    errors = []
    for ray in rays:
        vertices = ray.vertices_m
        length = sum(map(math.dist, vertices, vertices[1:]))
        test.assertGreater(length, 0)
        test.assertGreaterEqual(length + 1e-5, math.dist(vertices[0], vertices[-1]))
        errors.append(abs(length / 0.299792458 - ray.delay_ns))
    test.assertLess(max(errors), .001)
    print(f"{len(rays)} rays, maximum delay discrepancy {max(errors):.8f} ns")


class SimulationTests(unittest.TestCase):
    def setUp(self):
        self.c = json.loads(sim.CONFIG.read_text())

    def test_friis_cuda(self):
        result = subprocess.run([sys.executable, sim.HERE / "smoke_test.py", "--backend", "cuda"],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertIn("PASS", result.stdout)

    def test_channels(self):
        for channel in range(1, 15):
            expected = 2484 if channel == 14 else 2407 + 5 * channel
            self.assertEqual(sim.frequency(self.c | {"channel": channel}), expected)

    def test_geometry(self):
        self.assertEqual(sim.validate(self.c), (24, 32))
        self.assertEqual(sim.frequency(self.c), 2437)
        self.assertTrue(sim.blocked(self.c, [4, 1, 1]))
        self.assertFalse(sim.blocked(self.c, [4, 3, 1]))
        self.assertTrue(sim.blocked(self.c, [4, 3, 2.5]))
        faces = sim.surfaces(self.c)
        self.assertEqual(len(faces["partition"]), 3)
        self.assertEqual(len(faces["cabinet"]), 10)
        self.assertNotIn("ceiling", sim.surfaces(self.c | {"ceiling": False}))
        for group in faces.values():
            for face in group:
                self.assertEqual(np.linalg.matrix_rank(np.subtract(face, face[0])), 2)

    def test_invalid_settings(self):
        for change in (dict(channel=15), dict(cell_m=.33), dict(rx_height_m=3),
                       dict(tx=self.c["tx"] | {"xyz_m": [4, 1, 1]}),
                       dict(rx_xy_m=[[1.5, 4.25]]), dict(rx_xy_m=[[9, 1]]),
                       dict(materials={}), dict(materials={"floor": ["invalid", .1]}),
                       dict(obstacles=self.c["obstacles"] * 2), dict(map_samples=0)):
            with self.subTest(change=change), self.assertRaises(ValueError):
                sim.validate(self.c | change)

    def test_missing_and_threshold(self):
        gain = sim.db([0, -1, np.inf, np.nan, 1e-8, 1])
        self.assertTrue(np.isnan(gain[:4]).all())
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "simulated.csv"
            sim.save_csv(path, self.c, "test", np.ones((6, 3)), gain)
            with path.open() as f:
                rows = list(csv.DictReader(f))
            self.assertEqual([r["weak"] for r in rows], [""] * 4 + ["True", "False"])
            self.assertEqual(float(rows[-1]["path_gain_db"]), 0)
            self.assertEqual(rows[0]["predicted_rx_power_dbm"], "")

    def test_cuda_outputs(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            with contextlib.redirect_stdout(io.StringIO()):
                sim.run(self.c, folder)
            self.assertEqual({p.name for p in folder.iterdir()},
                             {"simulated.csv", "simulation_metadata.json", "coverage.png", "paths.png", "simulation_paths.json"})
            for name in ("coverage.png", "paths.png"):
                self.assertTrue((folder / name).read_bytes().startswith(b"\x89PNG"))
            meta = json.loads((folder / "simulation_metadata.json").read_text())
            self.assertEqual(meta["config"], self.c)
            self.assertEqual(meta["source"], "simulation")
            self.assertEqual(meta["variant"], sim.VARIANT)
            from backend.simulation_api import decode, META, CSV, RAYS
            snapshot = decode(*[(folder / n).read_bytes() for n in (META, CSV, RAYS)])
            rays = snapshot.paths.paths
            check_paths(self, rays)
            self.assertEqual(len(rays), sum(p["paths"] for p in meta["results"]["points"]))
            self.assertTrue(any("refraction" in ray.interactions for ray in rays))
            self.assertTrue(any("specular_reflection" in ray.interactions for ray in rays))
            self.assertTrue(any(not ray.interactions for ray in rays))
            r = meta["results"]
            self.assertLessEqual(r["fixed_seed_change"]["max_db"], sim.TOL_DB)
            self.assertEqual(r["fixed_seed_change"]["changed_validity"], 0)
            self.assertLess(r["sampling_change"]["p95_db"], 2)
            self.assertEqual(len(r["points"]), 3)
            for point in r["points"]:
                self.assertGreater(point["paths"], 0)
                self.assertLess(abs(point["delta_db"]), 3)
            with (folder / "simulated.csv").open() as f:
                rows = list(csv.DictReader(f))
            self.assertEqual(len(rows), 768)
            self.assertNotIn("rssi_dbm", rows[0])
            self.assertEqual(r["valid"], 744)
            for i, row in enumerate(rows):
                self.assertEqual(row["simulation_run_id"], meta["simulation_run_id"])
                self.assertEqual(row["tx_config_id"], self.c["tx"]["id"])
                self.assertEqual(int(row["frequency_mhz"]), 2437)
                xyz = [float(row[k]) for k in ("x_m", "y_m", "z_m")]
                self.assertEqual(xyz, [(i % 32 + .5)/4, (i // 32 + .5)/4, 1.125])
                if sim.blocked(self.c, xyz):
                    self.assertEqual(row["path_loss_db"], "")
                    self.assertEqual(row["predicted_rx_power_dbm"], "")
                else:
                    loss = float(row["path_loss_db"])
                    self.assertTrue(np.isfinite(loss))
                    self.assertAlmostEqual(float(row["path_gain_db"]), -loss)
                    self.assertAlmostEqual(float(row["predicted_rx_power_dbm"]), 15-loss)


class HomeTests(unittest.TestCase):
    def setUp(self):
        self.c = json.loads((sim.HERE / "home_scene_config.json").read_text())

    def test_layout_and_access(self):
        c = self.c
        self.assertEqual(sim.validate(c), (38, 26))
        self.assertEqual(sim.frequency(c), 2427)
        sizes = [r["size_m"] for r in c["rooms"]]
        self.assertEqual(sizes, [[3.5,3.5],[3,3],[2.5,5.25],[1.5,2],[1.5,2]])
        self.assertEqual(sum(x*y for x,y in sizes), 40.375)
        self.assertEqual(c["tx"]["xyz_m"], [6.1, .4, 2])
        for p, (_, a, b, _, _) in zip(sim.receivers(c), sim.residential.bounds(c), strict=True):
            self.assertTrue(np.all(a < p[:2]) and np.all(p[:2] < b))
        # At ankle height even low furniture blocks walking.
        free = {(x,y) for x in range(26) for y in range(38)
                if not sim.blocked(c, [(x+.5)/4, (y+.5)/4, .1])}
        queue = [free.pop()]
        while queue:
            x,y = queue.pop()
            for p in ((x-1,y), (x+1,y), (x,y-1), (x,y+1)):
                if p in free:
                    free.remove(p)
                    queue.append(p)
        self.assertFalse(free)

    def test_aligned_exterior_and_windows(self):
        c = self.c
        hall, kitchen, bed, toilet, bath = c["rooms"]
        self.assertEqual([toilet["name"], bath["name"]], ["Toilet", "Bathroom"])
        self.assertLess(toilet["min_m"][0], bath["min_m"][0])
        thickness = c["materials"]["walls"][1]
        self.assertEqual(thickness, .25)
        self.assertEqual(bed["size_m"][1], kitchen["size_m"][1]+thickness+bath["size_m"][1])
        edges = {name: high + thickness for name, _, high, _, _ in sim.residential.bounds(c)}
        for name in ("Bedroom", "Toilet", "Bathroom"):
            self.assertEqual(edges[name][1], c["room_m"][1])
        for name in ("Hall", "Bedroom"):
            self.assertEqual(edges[name][0], c["room_m"][0])
        windows = {o["name"]: o for o in c["openings"] if o["material"] == "glass"}
        for name, y in (("Bedroom", 9.375), ("Kitchen", 3.875)):
            window = windows[name]
            self.assertEqual((window["axis"], window["at_m"]), (1, y))
        self.assertLess(windows["Kitchen"]["start_m"] + windows["Kitchen"]["width_m"],
                        hall["min_m"][0] - thickness)
        self.assertTrue(sim.blocked(c, [2.125, 2.125, 1]))
        self.assertFalse(sim.blocked(c, [5.125, 8.625, 1]))
        self.assertFalse(sim.blocked(c, [3.125, 3.875, 1]))

    def test_cutouts_and_masks(self):
        c = self.c
        self.assertTrue(sim.blocked(c, [.625, 2, 1]))
        self.assertTrue(sim.blocked(c, [5.875, 4.875, 1]))
        self.assertFalse(sim.blocked(c, [5, 7, 1]))
        self.assertFalse(sim.blocked(c, [3.625, 4.625, 1]))
        self.assertTrue(sim.blocked(c, [3.625, 6, 1]))
        self.assertEqual(len(sim.surfaces(c)["glass"]), 5)
        for o in c["openings"]:
            p = np.array(sim.residential.xy(o["axis"], o["at_m"], o["start_m"]+o["width_m"]/2)
                         + [o["sill_m"]+o["height_m"]/2])
            hits = [name for name, faces in sim.surfaces(c).items() for face in faces
                    if np.all(face[0] <= p) and np.all(p <= face[2])]
            self.assertEqual(hits, [] if o["state"] == "open" else [o["material"]])
        c["openings"][2]["state"] = "closed"
        self.assertTrue(sim.blocked(c, [3.625, 4.625, 1]))
        self.assertEqual(len(sim.surfaces(c)["door"]), 2)

    def test_bad_layouts(self):
        c = self.c
        for change in (dict(openings=c["openings"]*2),
                       dict(openings=c["openings"][2:]),
                       dict(rooms=c["rooms"] + [c["rooms"][0] | {"name":"duplicate"}]),
                       dict(rx_xy_m=[[.625, .625]])):
            with self.assertRaises(ValueError):
                sim.validate(c | change)

    def test_home_cuda_and_api(self):
        from backend.simulation_api import snapshot
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            # Observe every publication boundary, including the CSV-only interval.
            replace = Path.replace
            publication = []

            def observe(src, dest):
                result = replace(src, dest)
                publication.append((dest.name, snapshot(folder)[0]))
                return result

            with patch.object(Path, "replace", observe), contextlib.redirect_stdout(io.StringIO()):
                meta = sim.run(self.c, folder)
            self.assertEqual(publication[-1], ("simulation_metadata.json", "ready"))
            self.assertTrue(all(state != "ready" for _, state in publication[:-1]))
            state, data = snapshot(folder)
            self.assertEqual(state, "ready")
            check_paths(self, data.paths.paths)
            self.assertEqual(len(data.points.points), 5)
            self.assertEqual(len(data.coverage.cells), 988)
            self.assertEqual(meta["results"]["masked"], 348)
            self.assertTrue((folder/"home_floorplan.png").read_bytes().startswith(b"\x89PNG"))
            self.assertEqual(data.csv_bytes, (folder/"simulated.csv").read_bytes())
            for cell in data.coverage.cells:
                if sim.blocked(self.c, [cell.x_m, cell.y_m, cell.z_m]):
                    self.assertIsNone(cell.predicted_rx_power_dbm)
            self.assertFalse((folder/"measured.csv").exists())


if __name__ == "__main__":
    unittest.main()
