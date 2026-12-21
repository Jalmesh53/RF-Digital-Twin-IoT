# Module 6 Part B. React Engineering Dashboard

The React dashboard provides an engineering workstation for the **RF Digital Twin** (`Indoor RF & IoT Connectivity Analysis`) system. It connects to the existing FastAPI backend at `http://127.0.0.1:8000/api` over HTTP polling and renders NVIDIA Sionna RT simulation outputs, live ESP32-CAM UDP telemetry, manual measurement session controls, and read-only configuration metadata.

## Setup and Run

### 1. Start the FastAPI Backend

From the repository root:

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Use one worker. No connected ESP32-CAM or running CUDA process is required to serve completed simulation files under `data/`.

### 2. Install Dashboard Dependencies and Start Vite

From the repository root:

```powershell
cd dashboard
npm.cmd ci
npm.cmd run dev -- --host 127.0.0.1
```

The development server listens at `http://127.0.0.1:5173`.

### 3. Production Build from the repository root

```powershell
cd dashboard
npm.cmd run build
```

Build output is written to `dashboard/dist/`.

Optional environment variable (in `dashboard/.env`):

- `VITE_API_BASE_URL`: Overrides the default `http://127.0.0.1:8000/api` backend URL.

## Architecture Overview

```text
dashboard/src/
├── services/api.js                 # Fetch wrapper, ApiError (404/409/422/503/network), CSV export helpers
├── hooks/
│   ├── useSimulationData.js        # 5 s status polling, run_id pinning, in-memory cache, 409 recovery
│   └── useTelemetryData.js         # 1 s health/devices/history/session polling, sample deduplication
├── utils/
│   ├── format.js                   # Null-preserving numeric, duration, byte, MAC, and UTC formatters
│   └── rfGeometry.js               # Shared 2D/3D room, partition, obstacle, TX/RX, and matrix builders
├── components/
│   ├── Sidebar.jsx                 # Collapsible 7-page navigation sidebar
│   ├── TopBar.jsx                  # Compact status bar (Backend, Sim, Hardware, Sim Freq, Last Sync)
│   ├── PlotlyChart.jsx             # Reusable Plotly.js wrapper with ResizeObserver and cleanup
│   ├── SimulationGuard.jsx         # Handles missing/incomplete/invalid/unreadable/loading/offline states
│   ├── Panel.jsx, MetricCard.jsx, StatusBadge.jsx, StateBanner.jsx
├── pages/
│   ├── OverviewPage.jsx            # System state strip, KPI summary, coverage preview
│   ├── RFCoveragePage.jsx          # Interactive 2D heatmap, metric toggle, weak threshold, cell inspector
│   ├── PropagationAnalysisPage.jsx # 3D/2D ray trajectories, mechanism filters, solver comparison table
│   ├── LiveTelemetryPage.jsx       # Device selector, reachability vs. Wi-Fi state, 4 time-series plots
│   ├── MeasurementsPage.jsx        # Session start/stop, floor-plan coordinate picker, CSV export
│   ├── ExperimentalValidationPage.jsx # Verified location statistics, comparison and error charts
│   └── ConfigurationPage.jsx       # Read-only manifest, materials, solver options, GPU & convergence stats
└── App.jsx                         # Hash-routed shell connecting polling hooks to all 7 pages
```

## API Integration & Polling Strategy

- **Simulation (`useSimulationData.js`)**:
  - Polls `GET /api/simulation/status` every `5000 ms` with an in-flight guard and `AbortController`.
  - When `state === "ready"`, checks an in-memory `Map` keyed by `simulation_run_id`. If not cached, fetches `metadata`, `coverage`, `points`, and `paths` in parallel using `?run_id=<simulation_run_id>`.
  - If any request returns `HTTP 409` or a mismatched `simulation_run_id`, partial results are discarded and status polling is immediately retried.
  - Non-ready states (`missing`, `incomplete`, `invalid`, `unreadable`) clear the active simulation dataset without substituting zeros or stale results.
- **Telemetry & Sessions (`useTelemetryData.js`)**:
  - Polls `GET /api/health`, `GET /api/devices`, `GET /api/telemetry/history?limit=200`, and `GET /api/session` every `1000 ms`.
  - Deduplicates historical samples by `(device, boot, uptime_ms, received_utc)` so repeated HTTP responses do not duplicate chart points.
  - Distinguishes backend unavailability, empty device lists, device reachability (`reachable`), stale devices, and last reported Wi-Fi IPv4 connection state (`connected`).
  - Session control errors (`409`, `422`, `503`) trigger an immediate refresh of `/api/session` and `/api/health`.
- **Null vs. Zero Preservation**:
  - Unobstructed `0` dB or `0` ms values are displayed numerically; `null` values (such as masked obstacle cells or unavailable RTT/jitter) are preserved as `—` / `null` and rendered as transparent gaps in Plotly heatmaps.

## Experimental validation

The validation page requests /api/validation/results for the active run on simulation refresh. It hides the charts when results are missing, stale or inconsistent. See [Module 5B](module5b-experimental-validation.md).

## Refinements and historical demo verification

- **Overview**: Improved secondary/muted text contrast (`#b8c2d1` / `#8b97ab`), constrained coverage preview height (`clamp(310px, 44vh, 410px)`), renamed GPU memory label to `Observed GPU Memory Peak`, directed readers to Experimental Validation for current results, and clarified that weak coverage percentage uses valid coverage cells as its denominator.
- **RF Coverage**: Added `constrain: 'domain'` with equal aspect scaling (`scaleanchor: 'x', scaleratio: 1`) and responsive height (`clamp(380px, calc(100vh - 235px), 580px)`), added dark-backed Plotly annotations for TX and R1–R3 labels, removed redundant Plotly modebar zoom/pan/reset buttons, and refined the selected-cell outline.
- **Propagation Analysis**: Tuned initial 3D camera framing (`eye: { x: 1.38, y: -1.48, z: 0.92 }`), highlighted the selected ray while dimming unselected rays, added a doorway frame in 3D, and computed total ray path length (sum of Euclidean distances between consecutive `vertices_m` points) in both the Ray Inspector and Strongest Paths table.
- **Verified**: `npm run build` (`dist/index.html`, `dist/assets/index-DcXqsIfk.css`, `dist/assets/index-soo-NQho.js` in `22.91 s`), live `GET http://127.0.0.1:5173/` (`200`), `GET /api/simulation/*` (`ready`, `run_id=47e449a86e8c488490f311ffa4398763`, `768` cells with `24` nulls, `101` paths including `25` mixed reflection+refraction paths, `99,099`-byte CSV export), and measurement session start/position/stop (`0` rows in `data/measured.csv`).
