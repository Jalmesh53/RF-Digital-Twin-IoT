"""Run from the project root with python -m unittest -v simulation.test_simulation."""
import contextlib
import csv
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import numpy as np

from simulation import simulate as sim


class SimulationTests(unittest.TestCase):
    def setUp(self):
        self.c = json.loads(sim.CONFIG.read_text())

    def test_friis_cuda(self):
        result = subprocess.run([sys.executable, sim.HERE / "smoke_test.py", "--backend", "cuda"],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertIn("PASS", result.stdout)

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


if __name__ == "__main__":
    unittest.main()
