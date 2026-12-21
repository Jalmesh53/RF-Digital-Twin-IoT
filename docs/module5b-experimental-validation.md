# Module 5B — Preliminary experimental validation

Run from the repository root in the existing simulation and backend environment. Stop recording before generating the snapshot.

```powershell
.venv\Scripts\python.exe -m simulation.validate
.venv\Scripts\python.exe -m unittest backend.test_validation backend.test_backend simulation.test_simulation
```

The analysis reads data/measured.csv and data/simulated.csv without writing either source. No solver run or calibration is needed. It replaces validation_results.json, validation_results.csv, validation_comparison.png and validation_error.png under data/. JSON includes totals, exclusions, metrics, source SHA-256 digests and individual locations. CSV carries the simulation run ID and one row per location. Keep data/ ignored, including raw device identifiers and local outputs. Use neutral position labels because they appear in reports. Never commit network credentials or private configuration.

## Pairing and statistics

The map must contain one run, one frequency and unique finite coordinates. Each measurement receives the first applicable exclusion in this order.

1. Blank or unassigned position ID.
2. RSSI outside the analysis range −127 through strictly below 0 dBm, including missing and nonfinite readings.
3. Missing, nonfinite or unmatched x, y or z in metres. Matching uses exact numeric grid coordinates without interpolation.
4. Missing or mismatched frequency in MHz.
5. Missing or nonfinite power at the cell.

Conflicting matched coordinates for one ID or zero usable pairs stop generation. Each position has a count, arithmetic mean in dBm, extrema, sample standard deviation (n − 1 denominator, undefined for one sample), grid power and signed error. Error equals simulated dBm minus measured mean dBm. MAE averages absolute errors, RMSE takes the square root of the average squared error and bias averages signed errors. Each location counts once regardless of sample count.

## Recorded experiment

At 2427 MHz, 175 of 187 rows matched and 12 were unassigned. All five predictions exceeded measured means. MAE was 17.036136 dB, RMSE 18.049789 dB and bias +17.036136 dB. Overprediction ranged from 8.00 dB in the bathroom to 23.81 dB in the hall.

These five locations provide preliminary evidence of overprediction. Repeated samples do not increase spatial coverage. Orientation, device RSSI response, model geometry, materials and changing indoor conditions may contribute. This experiment cannot establish their individual effects, whole-home coverage, dead-zone agreement or general prediction accuracy. No offset was fitted.

## Dashboard and API

Open Experimental Validation with the existing backend and dashboard running. Error bars show one sample standard deviation. GET /api/validation/status returns state and, when ready, run ID and metrics. GET /api/validation/results includes the complete verified report. Both accept an optional run_id query parameter. The simulation-only endpoints retain their original contract.

Only ready responses carry metrics. Missing reports return missing, failed simulation snapshot checks return simulation_unavailable, unreadable or unusable inputs return invalid and inconsistent reports or requested run IDs return stale. The backend compares the saved JSON with a fresh calculation from the measured file and checksum-verified simulation snapshot. The page checks the active run on each simulation poll. Regenerate after either CSV changes and ensure the simulation metadata and paths belong to the same run.
