# RF Digital Twin for 2.4 GHz IoT

Where does a residential Wi-Fi model predict a stronger signal than an IoT device actually receives? This project connects an ESP32-CAM receiver, a FastAPI telemetry collector and an NVIDIA Sionna RT indoor propagation model. A React dashboard lets an operator inspect paths, record position-labelled samples and compare the model with device RSSI.

**Finding:** At all five measured locations the model overestimated received power. Mean signed error was **+17.04 dB**. This is a preliminary 2.4 GHz Wi-Fi experiment. It establishes neither whole-home prediction accuracy nor 6G performance.

**Project closed.** All seven development modules are complete. The project owner confirmed all four hardware acceptance checks. See the [final verification record](docs/module7b-final-verification.md).

---

## Working Demonstration

Watch the RF Digital Twin for Intelligent IoT Connectivity's working prototype, featuring RF simulation, real-time ESP32 wireless telemetry and experimental validation.

[<img src="RF%20Digital%20Twin%20IoT%20Prototype%20Video/RF%20twin%20IoT-Cover.jpg" width="450" alt="RF Digital Twin for Intelligent IoT Connectivity Working Prototype">](https://youtu.be/sOvPctgLBO4)

[Watch the Complete Demonstration on YouTube](https://youtu.be/sOvPctgLBO4)

---

## Architecture and objectives

```mermaid
flowchart LR
    AP[2.4 GHz access point] -->|Wi-Fi| ESP[ESP32-CAM]
    ESP <-->|UDP probes and echo| API[FastAPI collector]
    ESP -->|UDP telemetry| API
    UI[React and Plotly] <-->|HTTP polling and session controls| API
    API -->|Recorded samples| M[(measured.csv)]
    Scene[Residential geometry and radio settings] --> RT[Sionna RT on CUDA]
    RT --> S[(Grid, paths and run manifest)]
    S --> API
    M --> V[Location comparison]
    S --> V
    V --> R[(Report, paired CSV and plots)]
    R -->|Verified report| API
```

- Measure radio strength and UDP behaviour separately. Network round-trip time includes processing and queuing. Ray delay describes propagation.
- Predict a floor-level coverage map at a fixed receiver height and inspect individual propagation paths.
- Compare recorded positions with the same frequency and grid coordinates. Reject mixed simulation runs and hide stale comparisons.

## Hardware and software

| Component       | Reference setup                                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Receiver        | AI-Thinker ESP32-CAM target, classic ESP32, 4 MB flash configuration, ESP32-CAM-MB USB programmer. Camera and PSRAM are unused. |
| Radio           | Reported TP-Link TL-WR840N, channel 4 at 2427 MHz. Model assumes 15 dBm input, isotropic antennas and a 2 m AP height.          |
| Host            | Windows 11 x64, Core i5-13420H, 16 GiB RAM, NVIDIA RTX 2050 with 4 GiB VRAM and CUDA-capable driver                             |
| Embedded        | C, FreeRTOS, ESP-IDF 5.5.6, separate Python 3.11 toolchain                                                                      |
| Simulation      | Python 3.13.7, Sionna RT 2.2.1, Mitsuba 3.9.1, Dr.Jit 1.5.0, Matplotlib                                                         |
| Services and UI | FastAPI, Pydantic, Uvicorn, React 18, Vite 6, Plotly.js, Node.js 26.13.0 and npm 11.20.0                                        |

## Repository

| Directory                 | Contents                                                                          |
| ------------------------- | --------------------------------------------------------------------------------- |
| [firmware](firmware/)     | Station, probe timing, telemetry and host C tests                                 |
| [backend](backend/)       | UDP collector, HTTP APIs and integration checks                                   |
| [simulation](simulation/) | Scene configurations, CUDA solver, validation and tests                           |
| [dashboard](dashboard/)   | Seven-page React application and Chrome exercise                                  |
| data/                     | Local measurements and generated artifacts. Only the directory marker is tracked. |
| [docs](docs/)             | Setup guides, API contract, methodology and verification records                  |

## Run on Windows

Use PowerShell from the repository root. Install x64 Python 3.13 with the Windows launcher, Node.js with npm and an NVIDIA driver compatible with the reference stack. Use the [environment guide](docs/module1-setup.md) for toolchain setup. Sionna RT installs from PyPI. The workflow requires no NVIDIA Developer Program membership.

### 1. Install dependencies on a fresh checkout

```powershell
py -3.13 -m venv .venv
$py = '.\.venv\Scripts\python.exe'
& $py -m pip install --only-binary=:all: -r simulation\requirements-windows-py313.txt -r backend\requirements.txt
& $py -m pip check
npm.cmd --prefix dashboard ci
New-Item -ItemType Directory -Force .tools\optix-cache, .tools\temp\matplotlib | Out-Null
```

### 2. Generate the residential simulation

The simulation writes into data/. Archive any existing run and its validation files privately before replacing it. Omitting the configuration selects a different demonstration scene.

```powershell
$py = '.\.venv\Scripts\python.exe'
$env:OPTIX_CACHE_PATH = (Resolve-Path .tools\optix-cache).Path
$env:MPLCONFIGDIR = (Resolve-Path .tools\temp\matplotlib).Path
nvidia-smi
& $py simulation\smoke_test.py --backend cuda
& $py simulation\simulate.py --config simulation\home_scene_config.json
```

The [residential model](docs/module5a-home-scene.md) uses a 6.5 × 9.5 m envelope and 0.25 m cells at 1 m height. The reference run produced 640 predicted and 348 masked cells. Missing power remains empty. The backend checks simulated.csv and simulation_paths.json against simulation_metadata.json before serving the run. Completed files can be served without an active solver.

### 3. Start the application

In one terminal run a single backend worker. Keep HTTP on loopback and use a trusted LAN for device traffic. The collector listens on UDP 5005 by default. These protocols lack authentication.

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

In a second terminal from the repository root run the development server.

```powershell
npm.cmd --prefix dashboard run dev -- --host 127.0.0.1
```

Open [the dashboard](http://127.0.0.1:5173) or [API documentation](http://127.0.0.1:8000/docs). Vite proxies /api to the backend. See the [API contract](docs/dashboard-api.md).

| Page                    | Operator workflow                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| Overview                | Check device and simulation state and preview coverage                                    |
| RF Coverage             | Inspect received power or path loss, adjust the weak-signal threshold and export the grid |
| Propagation Analysis    | Select receivers and inspect paths in 2D and 3D                                           |
| Live Telemetry          | Monitor RSSI, probe timing, loss and stale reports                                        |
| Measurements            | Start or stop recording, assign coordinates and export private CSV data                   |
| Experimental Validation | Review matched samples, measured spread, predictions and signed errors                    |
| Configuration           | Inspect scene and radio settings                                                          |

### 4. Configure a board if collecting telemetry

Simulation and report viewing work without a connected board. For a new device install ESP-IDF and Python 3.11 using [Module 1](docs/module1-setup.md). Open the exported Command Prompt as described in [Module 2](docs/module2-firmware.md). Connect the programmer with a data cable. Verify the port, ESP32 target and flash capacity before writing.

```bat
python -m serial.tools.list_ports -v
set /p PORT=Enter board COM port:
python -m esptool --chip esp32 --port %PORT% flash_id
idf.py -C firmware menuconfig
idf.py -C firmware build
```

Under **RF diagnostics**, enter the 2.4 GHz SSID, password, laptop LAN IPv4 address and matching UDP port. Empty defaults intentionally prevent network startup. Allow UDP from the device on the trusted network. Flash only when ready to replace the installed application.

```bat
idf.py -C firmware -p %PORT% flash
idf.py -C firmware -p %PORT% monitor
```

Exit the monitor with Ctrl+]. Check Live Telemetry. For a new experiment start a session in Measurements, assign a stable position ID and exact grid coordinates, then stop recording to drain pending writes. Recording appends to data/measured.csv. Keep previous datasets separate. Never publish sdkconfig, build products, raw exports, device identifiers or network credentials.

### 5. Compare an existing recording

The private measurements are excluded from Git. A fresh checkout can run the simulation and synthetic checks. Reproducing these experimental values requires the original local recording and corresponding residential run. With recording stopped, run the following from PowerShell.

```powershell
.\.venv\Scripts\python.exe -m simulation.validate
```

This reads both CSVs and writes validation_results.json, validation_results.csv, validation_comparison.png and validation_error.png under data/. Regenerate after either source changes. Without matching inputs the dashboard withholds metrics.

## Experimental results

Five sessions yielded 187 rows at 2427 MHz. Twelve had no position assignment. The remaining 175 matched exact x, y, z and frequency. The comparison uses map power at each cell and the arithmetic mean of its recorded RSSI values. Positive error means the model predicted a stronger signal.

| Location | Samples | Mean RSSI (dBm) | Simulated (dBm) | Error (dB) |
| -------- | ------: | --------------: | --------------: | ---------: |
| Hall     |      35 |          −56.00 |          −32.19 |     +23.81 |
| Kitchen  |      34 |          −62.88 |          −41.02 |     +21.87 |
| Bedroom  |      37 |          −55.84 |          −43.53 |     +12.30 |
| Toilet   |      34 |          −76.97 |          −57.77 |     +19.20 |
| Bathroom |      35 |          −70.26 |          −62.25 |      +8.00 |

Each location contributes equally. Using unrounded errors, **MAE was 17.036136 dB, RMSE 18.049789 dB and mean bias +17.036136 dB**. MAE and bias coincide because all five errors are positive. No calibration was applied. See [methodology and filters](docs/module5b-experimental-validation.md).

## Verification

### Automated software checks

```powershell
$py = '.\.venv\Scripts\python.exe'
& $py firmware\test_host.py
& $py -m unittest -v backend.test_backend backend.test_validation simulation.test_simulation
& $py -m backend.stability_check
npm.cmd --prefix dashboard run build
```

The host harness needs GCC on PATH. The simulation tests use CUDA. Follow [the isolated build and Chrome procedure](docs/module7a-system-testing.md) for image checks and browser integration. The [final verification record](docs/module7b-final-verification.md) separates hardware evidence from automated tests. All 26 Python tests passed. The one-minute synthetic run echoed 600 probes and saved and exported 530 reports.

### Owner-confirmed hardware acceptance

The owner confirmed ESP32-D0WDQ6 identification, 4 MB flash, successful flashing and hash verification. The board supplied live telemetry and recorded measurements while powered by a power bank.

Changing the router from channel 3 to 4 triggered automatic Wi-Fi reconnection. The counter reached 1 and the boot ID stayed unchanged. In a separate backend restart test, the ESP32 stayed powered and resumed RSSI and RTT reporting automatically. Wi-Fi reconnects were zero during that test and rolling packet loss returned to 0%. These observations establish recovery in the tested scenarios. Battery endurance was not measured.

## Limitations and next steps

Five locations at a single height and frequency cannot establish whole-home accuracy. Orientation was unrecorded. Approximate construction, antenna patterns, transmit power and device RSSI response remain sources of uncertainty. Sampling affects weak-cell classification. The observed overestimation makes uncorrected predictions unsuitable for guaranteeing coverage.

Future work could measure antenna and material properties, compare independent held-out locations, evaluate multiple heights and channels, and characterize longer portable operation and recovery. See [progress](PROGRESS.md) and the [project plan](PROJECT_PLAN.md).
