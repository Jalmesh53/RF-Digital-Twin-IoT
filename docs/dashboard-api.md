# Dashboard API contract

The React dashboard polls separate simulation, telemetry, recording and experimental validation resources.

## Start and connect

Run from the project root in PowerShell with the existing virtual environment.

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Use one worker. The API listens at http://127.0.0.1:8000/api and exposes [Swagger UI](http://127.0.0.1:8000/docs) and [OpenAPI](http://127.0.0.1:8000/openapi.json). The collector binds UDP port 5005 by default. See [backend setup](module3-backend.md) for environment variables. No connected ESP32 or running CUDA process is required to serve completed simulation files. CORS accepts http://localhost:5173 and http://127.0.0.1:5173. Keep this unauthenticated service on a trusted network.

All paths below include /api. Use GET unless specified. Responses are JSON with HTTP 200 except for CSV downloads, session creation and errors. Send JSON bodies with Content-Type application/json. Omitted query parameters use defaults. Numeric zero is valid. Preserve JSON null and empty CSV cells as unavailable.

## Experimental validation

GET /api/validation/status returns state and, when ready, run ID and metrics. GET /api/validation/results includes the verified per-location report. Both accept an optional run_id. A different active run or changed CSV yields a stale state. Missing, invalid and simulation_unavailable states also withhold metrics. These states use HTTP 200. See [the pairing rules](module5b-experimental-validation.md). The simulation endpoints retain their null validation_metrics field.

## Simulation polling

1. Poll GET /api/simulation/status. If state is ready, read simulation_run_id and fetch the desired resources with ?run_id=<simulation_run_id>. Use the identical ID for all five resources. Cache by run ID.
2. If the ID changes or a request returns 409, discard the mixed set and retry from status. If the state is unavailable, display that state without substituting zeroes, live measurements or previous results as current.
3. Simulation data changes only when a run is published. Poll status less often than live data, for example every five seconds. Do not request large maps on every telemetry update.

All simulation JSON responses include source (always "simulation"), simulation_run_id (32 lowercase hexadecimal characters, null for unavailable status) and validation_metrics (always null). The optional run_id query on data routes pins the current run. There is no historical run lookup. These routes accept no request body and cannot start a simulation.

| GET route | Additional response fields or download |
| --- | --- |
| /api/simulation/status | state is ready, missing, incomplete, invalid or unreadable. Always HTTP 200 for these states. No query parameters. |
| /api/simulation/metadata | metadata holds the original run manifest. walls_m contains four perimeter quads for the demo or a variable number of brick panels for the residential layout. Each has four XYZ vertices. receivers_m lists XYZ positions in receiver ID order. |
| /api/simulation/coverage | grid_yx is [row count, column count]. cells is the full flat array of Cell objects, X increasing fastest, starting from minimum Y. |
| /api/simulation/points | points is an array of Point objects in receiver order. |
| /api/simulation/paths | paths is an array of Ray objects grouped by receiver, strongest first within each group. Includes all valid rays. |
| /api/simulation/export | Original simulated.csv bytes as text/csv, attachment filename simulated.csv, X-Simulation-Run-ID header. Columns match Cell. |

### Geometry and run metadata

All XYZ arrays use metres from the lower-left floor corner. X increases right and Y increases up in plan view. Z increases vertically. Do not invert Y when plotting a heatmap. Use the same aspect ratio for both horizontal axes.

- metadata.config contains scene (demo label), room_m [width, length, height], ceiling (boolean), materials mapping each surface name to [ITU type, thickness in metres], partitions and obstacles. The floor is at zero and the optional ceiling is at room height.
- For [residential scenes](module5a-home-scene.md), room_m is the map envelope. Draw walls_m instead of an outer rectangle. rooms supplies name, min_m, size_m and optional label_m in XY. openings uses axis (0 fixes X, 1 fixes Y), at_m, start_m, width_m, sill_m, height_m, material and state. Render these in the cutouts. The legacy partitions list is empty.
- Each demo partition spans the room at x_m. Cut out the opening between the two door_y_m values from floor to door_height_m. Each obstacle has min_m and size_m XYZ arrays. Both include material keys into materials.
- config.tx contains id, xyz_m, power_dbm, pattern and polarization. config.channel, rx_height_m, rx_xy_m, cell_m, weak_dbm, map_samples, path_samples, max_paths, max_depth and seed define radio and solver settings.
- metadata includes frequency_mhz, started_utc, runtime_s, variant, versions, python, material_model, rx, options, synthetic_array, repeat_tolerance_db, map_samples_per_tx, gpu_used_mib, complete and sha256 plus the run ID and source. results contains grid_yx, valid, masked, weak, range_dbm, map_seconds, path_seconds, sampling_change, fixed_seed_change and points. Sampling and repeat differences describe numerical behavior only.

### Simulation records

| Record | Fields and units |
| --- | --- |
| Cell | x_m, y_m, z_m, frequency_mhz, tx_config_id (string), simulation_run_id, predicted_rx_power_dbm, path_gain_db, path_loss_db and weak (boolean). The final four prediction fields are null together for unavailable cells. CSV booleans use True and False. |
| Point | receiver_id (one-based integer), xyz_m, paths (valid ray count), point_dbm, map_dbm, delta_db (point minus containing cell) and cell_xyz_m. Unavailable powers or differences are null. |
| Ray | receiver_id, vertices_m (ordered XYZ arrays from AP to receiver), interactions (ordered strings), delay_ns and path_gain_db (nullable). Interaction i occurs at vertex i+1. An empty interaction list and two vertices describe a direct ray. |

Interaction labels are specular_reflection, refraction (transmission through a slab), diffuse_reflection and diffraction. The latter two mechanisms are disabled in the demonstration. In the plan view, height changes may project onto the same XY segment. The PNG illustrates only the strongest five paths per receiver.

Gain is a power ratio in dB. Loss is its negative. Predicted power is assumed transmitter dBm plus gain dB. A flag of true indicates power strictly below the configured threshold. Never label point-to-map differences as ESP32 prediction error. Never populate RSSI or device status from simulated data.

### Publication and failure behavior

The [simulator](module4-simulation.md) stages output on the same volume and replaces simulation_metadata.json last. The previous complete run remains available during computation. The API checks the completion flag, run IDs, SHA-256 of simulated.csv and simulation_paths.json, grid order and size, power relationships, point associations and ray counts and endpoints. Both CSV download and JSON use the checked bytes. The two PNGs are independent illustrations. Regenerate older runs without the path file or completion manifest.

- missing means all three required files are absent. Data routes return 404.
- incomplete means files are absent from a partial set, empty or changing during read. invalid covers parse errors, incomplete manifests, checksum failures and inconsistent data. unreadable covers filesystem access failures. Data routes return 503 for these states.
- 409 indicates a different current run. 422 indicates malformed query parameters. Errors have a detail string or a FastAPI validation error array. Unsupported methods return 405.

## Live telemetry and recorded measurements

Optional device filters use exactly 12 lowercase hexadecimal characters identifying the station MAC. Optional limit is an integer from 1 to 1,000, default 100. Filtered lists return [] when empty. History and measurement lists return the newest matching rows in chronological order. A one-second polling interval matches the default firmware reporting period.

| Method and route | Query or body | Response |
| --- | --- | --- |
| GET /api/health | None | running (collector thread health), udp_port, queued and process counters probes, accepted, saved, invalid, duplicates, out_of_order, storage_errors, dropped and socket_errors |
| GET /api/devices | device | Array of DeviceStatus, latest per device, most recently updated first |
| GET /api/telemetry/latest | device | DeviceStatus for the newest matching report, 404 if none |
| GET /api/telemetry/history | device, limit | Array of Sample from bounded in-memory history |
| GET /api/measurements | device, limit | Array of Sample from recorded sessions across restarts |
| GET /api/measurements/export | device | All matching saved samples as text/csv, attachment measured.csv, header only when empty |
| GET /api/session | None | Session |
| POST /api/session/start | No body | 201 Session with generated session_id and null position |
| POST /api/position | Position JSON | Session with updated position for subsequent reports |
| POST /api/session/stop | No body | Inactive Session after pending writes have been attempted |

### Telemetry records

- Sample has received_utc (ISO 8601 UTC), device, boot (unsigned boot ID), uptime_ms, free_heap_bytes, connected (last reported IPv4 readiness), reconnects, probe_errors (local socket errors), rssi_dbm, channel, frequency_mhz, seq, window_count, lost, rtt_ms, jitter_ms, loss_pct, session_id, position_id, x_m, y_m, z_m and orientation_deg.
- Radio values, sequence, RTT, jitter, loss percentage and session or position fields may be null. RTT and jitter are milliseconds. Loss is 100 times lost divided by window_count over at most 20 completed probes. It is null for an empty window. Local probe errors are excluded.
- DeviceStatus adds reachable, a boolean based on the time since the last accepted report (default timeout five seconds). A stale report may still have connected=true. An empty device list means no reports are available.
- Session has session_id (string or null) and position (Position or null). Position requires position_id (1-64 ASCII letters, digits, dots, underscores or hyphens, starting with a letter or digit), finite numeric x_m, y_m and z_m and optional orientation_deg in [0, 360). The operator assigns this location for all reporting devices in the session. No location is inferred.

Only active sessions append measurements. Starting twice or stopping or assigning a position while inactive returns 409. Invalid input returns 422. CSV read errors and stop queue or drain failures return 503. Read detail and refresh session state after a failed stop. Check saved and storage_errors for write failures. No simulation request changes these counters, sessions or files.
