import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from backend.validation_api import router
from simulation.validate import analyze, generate

GRID = b"""x_m,y_m,z_m,frequency_mhz,predicted_rx_power_dbm,simulation_run_id
1,2,1,2412,-50,run
2,2,1,2412,-70,run
3,2,1,2412,,run
"""
DATA = b"""position_id,x_m,y_m,z_m,frequency_mhz,rssi_dbm,device
A,1,2,1,2412,-60,private
A,1,2,1,2412,-64,private
B,2,2,1,2412,-66,private
,,,,2412,-40,private
C,1,2,1,2412,NaN,private
C,1,2,1,2412,0,private
C,1,2,1,2412,-128,private
C,1,2,1,2422,-40,private
C,inf,2,1,2412,-40,private
C,1,2,1.01,2412,-40,private
C,3,2,1,2412,-40,private
"""


class ValidationTests(unittest.TestCase):
    def test_filter_and_equal_weight(self):
        report = analyze(DATA, GRID)
        self.assertEqual((report["raw_rows"], report["valid_rows"]), (11, 3))
        self.assertEqual(report["excluded"], dict(unassigned=1, invalid_rssi=3,
                         frequency_mismatch=1, invalid_coordinates=2, missing_prediction=1))
        a, b = report["locations"]
        self.assertEqual(a["sample_std_db"], 8**.5)
        self.assertIsNone(b["sample_std_db"])
        self.assertEqual((a["min_rssi_dbm"], a["max_rssi_dbm"]), (-64, -60))
        self.assertEqual(report["metrics"], dict(mae_db=8, mean_bias_db=4, rmse_db=80**.5))

    def test_mixed_runs_or_no_matches(self):
        with self.assertRaises(ValueError):
            analyze(DATA, GRID.replace(b"run", b"old", 1))
        with self.assertRaises(ValueError):
            analyze(DATA.replace(b"2412", b"2452"), GRID)

    @patch("backend.validation_api.snapshot")
    def test_artifacts_and_api(self, snapshot):
        snapshot.return_value = "ready", SimpleNamespace(
            metadata=SimpleNamespace(simulation_run_id="run"), csv_bytes=GRID)
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            path = folder / "measured.csv"
            path.write_bytes(DATA)
            (folder / "simulated.csv").write_bytes(GRID)
            api = {route.name: route.endpoint for route in router(path).routes}
            self.assertEqual(api["results"](), {"state": "missing"})
            report = generate(folder)
            self.assertEqual(path.read_bytes(), DATA)
            for suffix in ("csv", "json"):
                self.assertNotIn(b"private", (folder / f"validation_results.{suffix}").read_bytes())
            self.assertEqual(api["results"]("run"), dict(state="ready", **report))
            self.assertEqual(api["status"]("old"), {"state": "stale"})
            path.write_bytes(DATA + b"\n")
            self.assertEqual(api["results"](), {"state": "stale"})
            path.write_bytes(DATA)
            report["simulation_run_id"] = "old"
            (folder / "validation_results.json").write_text(json.dumps(report))
            self.assertEqual(api["results"](), {"state": "stale"})
