# Module 3. Backend & Telemetry Acquisition

## Run on Windows

From the repository root, use the existing Python 3.13 environment. FastAPI, Pydantic and Uvicorn are pinned in [backend/requirements.txt](../backend/requirements.txt) and already installed here.

```powershell
$python = '.\.venv\Scripts\python.exe'
& $python -m pip check
$env:RF_UDP_HOST = '0.0.0.0'
$env:RF_UDP_PORT = '5005'
$env:RF_TIMEOUT_S = '5'
& $python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Use one process and one worker. Ctrl+C stops reception and drains the queue. The three environment variables above show the defaults. Set RF_UDP_HOST to 127.0.0.1 for local-only operation or the laptop's LAN IPv4 address for a specific interface. The API stays on loopback. CORS permits http://localhost:5173 and http://127.0.0.1:5173. Use a trusted network. The UDP and HTTP protocols have no authentication.

## Data flow and timing

The FastAPI lifespan owns a standard-library IPv4 UDP listener and a single processing thread. A bind failure stops startup. The listener echoes exactly 12 bytes matching network-order !4sII (RFP1, boot, sequence) to the sender from the listening port. It never echoes JSON. See the [firmware contract](module2-firmware.md) for fields and units. The updated firmware includes the required probe_errors field. Rebuild older images before collecting.

The listener captures UTC receipt time, monotonic time and the active session snapshot before queuing JSON. The queue holds 1,024 reports. Overflow drops the incoming report and increments dropped. The worker accepts a UTF-8 object of at most 639 bytes with unique keys, exact types and version 1. It rejects unknown fields, inconsistent radio readings, impossible window counts, inconsistent rounded loss and missing or unexpected timing values. A local probe error never adds a network loss.

The latest 1,000 accepted reports are retained globally. For up to 256 recently reporting devices the collector remembers the current boot and eight prior boots. Equal uptime on the current boot counts as a duplicate. Lower uptime or a retired boot counts as out of order. A new boot may restart uptime at zero. Neither rejected case refreshes reachability. These checks reset on service restart or device eviction. A previously unseen delayed boot cannot be distinguished from a new boot.

A device becomes unreachable after RF_TIMEOUT_S without an accepted report. The connected value remains the device's last reported IPv4 state. A disconnected board normally cannot transmit its new state. Set the timeout longer than the configured reporting period.

## Polling API

Open [interactive schemas](http://127.0.0.1:8000/docs) or [OpenAPI JSON](http://127.0.0.1:8000/openapi.json) while running. All paths below start with /api. GET requests return 200 unless noted. Supply device as a 12-character lowercase hexadecimal station ID. The limit parameter accepts 1 through 1,000 and defaults to 100. Lists of samples return the most recent matching rows in chronological order.

| Method and path | Parameters or JSON body | Result |
| --- | --- | --- |
| GET /health | None | running, udp_port, queued and cumulative counters for probes, accepted, saved, invalid, duplicates, out_of_order, dropped, socket_errors and storage_errors |
| GET /devices | Optional device | Latest status per known device, most recently updated first |
| GET /telemetry/latest | Optional device | Latest status, 404 when no matching live history exists |
| GET /telemetry/history | Optional device and limit | Recent live samples, including outside sessions |
| GET /measurements | Optional device and limit | Persisted samples across restarts, empty list before recording |
| GET /measurements/export | Optional device | CSV attachment of all matching saved rows, including a header for empty data |
| GET /session | None | Current session object |
| POST /session/start | No body | 201 with generated session_id and null position |
| POST /position | Position object | Updated session object |
| POST /session/stop | No body | Inactive session after queued writes have been attempted |

A session object contains session_id and position, both null when inactive. A position requires position_id (1-64 letters, digits, dots, underscores or hyphens, starting with a letter or digit) and finite numeric x_m, y_m, z_m in metres. Optional orientation_deg is in [0, 360). Use a consistent measured origin, axes and orientation reference. Each assignment applies to all subsequent reports from all devices until changed or stopped. No coordinates are inferred.

Invalid query or body values return 422. Starting twice, stopping without a session or assigning a position while inactive returns 409. An unreadable dataset returns 503. A full queue can prevent stopping (503, retry). A ten-second drain timeout returns 503 with recording already stopped. Inspect storage_errors and saved before accepting a run. Failed writes are counted and not retried.

## Recording and CSV schema

Live polling and probe echoes work immediately. Only reports received during a session are appended to data/measured.csv. Recording before assigning a position leaves coordinates empty. Stop recording before moving if transitional samples would contaminate the experiment. Session state and live history reset on restart. The append-only CSV remains available through measurements and export.

Each sample and CSV row contains the following fields. Status adds the live boolean reachable. Missing values are JSON null or empty CSV cells. Numeric zero remains zero.

- received_utc (ISO 8601 UTC), device, boot, uptime_ms, session_id
- position_id, x_m, y_m, z_m, orientation_deg
- connected, reconnects, free_heap_bytes, probe_errors
- rssi_dbm, channel, frequency_mhz, seq
- rtt_ms and jitter_ms (firmware microseconds divided by 1,000)
- window_count, lost and loss_pct (100 times lost divided by window_count, null for an empty window). The API computes from counts independently of the firmware's rounded display value.

One writer checks the header and closes the file after every row. Readers snapshot its byte length under a lock and scan that prefix without blocking new appends. Use the export endpoint for analysis. Avoid editing or locking the live file. Large historical queries scan the CSV, so poll live history for dashboard updates.

## Future hardware integration

1. Connect the laptop and ESP32-CAM to the same trusted network with client communication enabled. Use ipconfig to find the laptop LAN address. Check local policy for inbound UDP 5005. No firewall changes are made by this service.
2. Follow [Module 2](module2-firmware.md) to configure that IPv4 address, matching port and 2.4 GHz credentials, then rebuild, verify, flash and monitor the updated firmware using the ESP32-CAM-MB programmer.
3. Start the service before collecting. Confirm probes and accepted increase, inspect live telemetry and verify that the station MAC matches. Investigate invalid, dropped or storage_errors before recording.
4. In a second PowerShell window, use the following commands interactively. Supply measured values only. Repeat the position request after updating the values at each new location.

```powershell
$api = 'http://127.0.0.1:8000/api'
Invoke-RestMethod "$api/health"
Invoke-RestMethod "$api/devices"
Invoke-RestMethod "$api/telemetry/latest"
$position = @{
    position_id = Read-Host 'Position ID'
    x_m = [double](Read-Host 'Measured X in metres')
    y_m = [double](Read-Host 'Measured Y in metres')
    z_m = [double](Read-Host 'Measured Z in metres')
}
Invoke-RestMethod "$api/session/start" -Method Post
Invoke-RestMethod "$api/position" -Method Post -ContentType 'application/json' -Body ($position | ConvertTo-Json)
Invoke-RestMethod "$api/session"
```

After the observation period, stop and verify the recorded samples.

```powershell
Invoke-RestMethod "$api/session/stop" -Method Post
Invoke-RestMethod "$api/health"
Invoke-RestMethod "$api/measurements?limit=10"
```

5. Check real echo timing, controlled loss, reconnects, stale detection and recovery. Compare serial and API readings and confirm position labels against the exported CSV.

## Reproducible offline checks

```powershell
.\.venv\Scripts\python.exe firmware\test_host.py
.\.venv\Scripts\python.exe -m unittest -v backend.test_backend
```

On 2026-12-17 the host C assertions passed using GCC and mocked timing and sockets. The ESP32 image rebuilt successfully at 764,128 bytes with valid checksum and validation hash. Eight backend tests passed using real loopback HTTP and UDP with temporary CSV directories. They covered echo integrity, telemetry silence, malformed packets, ordering, nulls, units, loss, timeout recovery, positions, restart persistence, failure counting, CORS, concurrency, session draining and port release. No physical measurements were taken.
