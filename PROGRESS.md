# Progress

**Project closed. All seven development modules are complete.**

| Module | Status |
| --- | --- |
| Module 1. Environment Setup & Feasibility | Complete. Host and CUDA checks passed. Owner confirmed chip identification and flash capacity. |
| Module 2. Embedded Firmware Development | Complete. Firmware images verified. Owner confirmed flashing and automatic Wi-Fi recovery. |
| Module 3. Backend & Telemetry Acquisition | Complete. Telemetry recorded. Owner confirmed recovery after backend restart. |
| Module 4. NVIDIA RF Simulation | Complete. Residential Sionna RT simulation verified on CUDA. |
| Module 5. Experimental Validation & Analysis | Complete. Residential reconstruction and preliminary five-location comparison complete. |
| Module 6. Professional Dashboard Development | Complete. API, production builds and seven-page browser checks passed. |
| Module 7. System Testing & Documentation | Complete. Automated verification, documentation and all four owner-confirmed hardware checks complete. |

Earlier entries below describe their original test dates. The [Module 7B record](docs/module7b-final-verification.md) gives the current status.

## Module 1. Environment Setup & Feasibility

### Host verification on 2026-12-11

**Validated.** The ESP32 example built and its image passed integrity checks. The 2.4 GHz smoke test passed on native CUDA. LLVM failed during RF execution. Native Windows CUDA is the selected backend.

### Host inventory

| Check | Observed |
| --- | --- |
| Laptop and OS | Acer Aspire A715-79G, Windows 11 26H2 build 26300.10075 |
| CPU and RAM | Intel Core i5-13420H, 16 GiB physical RAM |
| NVIDIA | GeForce RTX 2050, 4,096 MiB VRAM, compute capability 8.6, driver 621.01, WDDM |
| CUDA driver API | `nvidia-smi` reported CUDA UMD 13.5. A CUDA development toolkit was not verified. |
| Python | Installed CPython 3.13.7 and 3.11.9. Both ran after read access outside the initial sandbox was approved. |
| Conda | No existing `conda` command or installation in the common locations checked. Micromamba 2.10.0 was downloaded into `.tools` solely to provision local LLVM runtimes. |
| ESP-IDF | No existing `idf.py`, exported IDF variables, or SDK in the common locations checked. Installed v5.5.6 under `.tools` and verified an ESP32 build. |
| WSL | Windows reported WSL absent. |
| Serial | The Windows COM port query returned no ports. Board communication and flashing remain untested. |
| Other tools | Git 2.52.0.windows.1, Node.js 26.13.0, npm 11.20.0 |

### Simulation and backend results

`.venv` uses Python 3.13.7 with system site packages disabled. Sionna RT 2.2.1, Mitsuba 3.9.1, and Dr.Jit 1.5.0 installed from Windows wheels or platform-independent wheels. `pip check` passed and the dependency snapshot matches the installed packages.

| Native Windows test | Result |
| --- | --- |
| CUDA | **PASS**. The smoke test forced `cuda_ad_mono_polarized` and found one path on a 5 m, 2.4 GHz simulated free-space link. |
| Propagation delay | 16.678204 ns simulated, 16.678205 ns analytical |
| Free-space path loss | 54.031408 dB simulated and analytical |
| LLVM as found | Dr.Jit reported unavailable and logged `LLVM API initialization failed`. |
| LLVM 20.1.8 and 22.1.8 | Both workspace-local runtimes enabled the backend, but the RF test aborted during JIT symbol materialization. A separate LLVM 22 vector calculation returned `[2, 4, 6, 8]`. |

The first CUDA run reached the solver but failed during result extraction because synthetic antenna arrays use different delay tensor axes. Keeping the single antenna per radio explicit aligned the coefficient and delay tensors. The corrected run passed. Reproduction steps and the Linux alternatives are recorded in [Module 1 setup](docs/module1-setup.md).

### ESP-IDF verification

Installed Espressif's v5.5.6 release archive, tag commit `880a203a`, with its classic ESP32 tools and separate Python 3.11 environment. Windows tar failed to create 16 Unix symbolic links, so I copied their verified targets within the SDK to the missing paths. The image metadata reports `v5.5.6-dirty`. Git shows executable-bit differences from Windows extraction and the materialized links.

Xtensa GCC 14.2.0 built the stock `hello_world` example for `esp32` with exit code 0. The build produced the bootloader, partition table, ELF, and 136,992-byte application image under `.tools/idf-hello/build`. Esptool 4.14.0 confirmed the ESP32 image header, checksum, and validation hash from the file. This test did not access board flash.

The workspace has directories for firmware, backend, simulation and scenes, dashboard, data, and documentation. Module 2 had not started at the time of this host check.

## Module 2. Embedded Firmware Development

### Software verification on 2026-12-17

Implemented [ESP32 station diagnostics](firmware/main/main.c) with three FreeRTOS tasks for radio monitoring, sequenced UDP probes and JSON reporting. See the [configuration, packet contract and board checks](docs/module2-firmware.md).

- The workspace ESP-IDF v5.5.6 toolchain (image metadata v5.5.6-dirty) and Xtensa GCC 14.2.0 built rf_diag for classic ESP32 with exit code 0. No compiler warnings were found. The linker map includes all three tasks.
- The unconfigured application image at firmware/build/rf_diag.bin is 763,984 bytes. The 1 MiB application partition has 284,592 bytes free. Esptool 4.14.0 identified ESP32, 4 MB DIO at 40 MHz, valid checksum 0xac and a valid validation hash.
- A temporary host C harness exercised the probe and window functions with mocked socket calls, timing and locking. Assertions passed for zero RTT, loss, jitter across losses, window eviction, old connection results, sequence mismatch, oversized replies, expiration and send failure.
- Reviewed mutex ownership, connection changes, bounded packet buffers, socket closure and deadline handling. Checked that sdkconfig, its backup and build products are ignored. The default SSID and password are empty. Configure locally and rebuild before use.
- No device was accessed or flashed. Physical communication, association, reconnection, radio readings, real UDP exchanges, loss under controlled drops, telemetry delivery and sustained stack and heap behavior remain unverified. Module 3 had not started at this checkpoint.

## Module 3. Backend & Telemetry Acquisition

### Software verification on 2026-12-17

- Firmware now reuses the reporting socket within each connection epoch and reports cumulative probe_errors separately from network loss. The [host regression harness](firmware/test_host.py) passed against the production probe and window functions using GCC, mocked timing and mocked sockets.
- The workspace ESP-IDF build exited 0. Esptool 4.14.0 identified a 764,128-byte ESP32 image, checksum 0xed and valid validation hash. No board was flashed.
- Added FastAPI 0.168.1, Uvicorn 0.58.0 and Pydantic 2.14.4 to the existing Python 3.13 environment with their dependencies. pip check passed. Simulation requirements and the previous feasibility results are unchanged.
- Implemented UDP echo and validation, bounded live history, device status, manual position and session controls, session-only CSV recording and ten HTTP endpoints. See the [Module 3 guide](docs/module3-backend.md) for schemas and commands.
- Eight automated tests passed with real loopback UDP and HTTP and temporary CSV directories. Coverage includes rejection, ordering, units, loss, stale recovery, session metadata, storage failures, persistence, concurrent polling, shutdown and port release. No synthetic data was written to data/measured.csv.
- Pending hardware work includes serial verification, flashing the revised firmware, real LAN echo and telemetry, controlled drop and reconnect checks, and operator-labelled measurements. Indoor simulation had not started at this checkpoint.

## Module 4. NVIDIA RF Simulation

### Native CUDA demonstration on 2026-12-17

- Added the configurable [demonstration scene](simulation/scene_config.json), [simulation](simulation/simulate.py), [CUDA tests](simulation/test_simulation.py) and [Module 4 guide](docs/module4-simulation.md). The geometry and AP parameters are provisional.
- Repeated the 5 m free-space baseline. Simulated and analytical loss both equalled 54.031408 dB. All five automated tests passed in 7.678 s.
- Run 36817215efec4e27bc113cc80f724a3b generated data/simulated.csv, data/simulation_metadata.json, data/coverage.png and data/paths.png. At 2437 MHz the 32 by 24 grid had 744 valid predictions and 24 masked cells. The range was -51.60 to -25.47 dBm. No cell was below -60 dBm.
- Raising map samples from 800,000 to 1,600,000 changed the median cell by 0.105 dB and the 95th percentile of absolute differences was 1.369 dB. Maximum change remained 3.098 dB. The fixed-seed repeat agreed within 0.00000126 dB. Three point estimates differed from map cells by at most 0.594 dB.
- Warm-cache run time was 5.51 s. The highest GPU-wide reading sampled at 200 ms intervals was 157 MiB on the RTX 2050. Brief allocation peaks may be missed.
- The ESP32-CAM was intentionally left on its other project. No physical data was collected or modified. Actual room dimensions, material properties, AP settings and prediction accuracy remain unverified. Module 5 has not started.

## Module 6 Part A. Dashboard Backend Integration

### Verification on 2026-12-17

Module 5 remains deferred because the ESP32-CAM is unavailable. The [dashboard API contract](docs/dashboard-api.md) covers the ten existing routes and six new read-only simulation routes. Part B is reserved for Antigravity.

- Re-ran the provisional CUDA scene to capture all ray vertices and interactions. Run 47e449a86e8c488490f311ffa4398763 took 5.90 s with a sampled GPU-wide peak of 157 MiB. The simulator stages five files and publishes metadata last with the run ID, completion flag and hashes of both API data files.
- Exercised all six routes over localhost on an isolated copy of this run. Verified four walls, 768 cells including 24 null predictions, three receivers with 57, 30 and 14 paths, two direct rays and 222 specular reflection and 30 refraction events. The exported CSV matched the source byte for byte.
- Firmware host assertions passed. Eleven backend tests and five simulation tests passed in 14.430 s together, including real CUDA execution and temporary-file API failure cases. The prior LLVM initialization diagnostic remains unchanged.
- No physical measurements, comparison dataset or validation metrics are available. No frontend implementation or Module 5 work was started.

## Module 6 Part B. React Dashboard (Antigravity)

### Implementation and build verification on 2026-12-17

- Implemented the React + Vite + Plotly.js engineering workstation under `dashboard/` with seven pages: Overview, RF Coverage, Propagation Analysis, Live Telemetry, Measurements, Experimental Validation, and Configuration. See [Module 6 dashboard guide](docs/module6-dashboard.md).
- Implemented `dashboard/src/services/api.js`, `useSimulationData.js` (5 s status polling, `run_id` pinning, in-memory run caching, HTTP 409 recovery), and `useTelemetryData.js` (1 s polling, `received_utc` deduplication, offline/stale/Wi-Fi state separation).
- `npm install` (68 packages, 0 vulnerabilities) and `npm run build` succeeded in `dashboard/` (`dist/index.html`, `dist/assets/index-DcXqsIfk.css`, `dist/assets/index-soo-NQho.js` built in 22.91 s after UI refinements).
- Verified live FastAPI (`http://127.0.0.1:8000`) and Vite (`http://localhost:5173`): Vite returned HTTP 200; `/api/simulation/status` returned `ready` (`run_id=47e449a86e8c488490f311ffa4398763`) with 768 cells (24 null), 3 receivers, 101 paths (including 25 mixed reflection+refraction paths), and a 99,099-byte `/api/simulation/export` CSV; `/api/health` returned `running=True`, `udp_port=5005`; and the session lifecycle (`POST /api/session/start`, `POST /api/position`, `POST /api/session/stop`, `GET /api/measurements`) returned 0 rows with no synthetic data written.
- Refined Overview (contrast, preview height, `Observed GPU Memory Peak`, `Awaiting physical measurements`, valid-cell denominator), RF Coverage (`constrain: 'domain'` fit, high-contrast TX/RX annotation boxes, removed redundant Plotly toolbar buttons, subtle selected-cell outline), and Propagation Analysis (3D camera framing, doorway visibility, selected-ray highlight/dimming, Euclidean path length in metres).
- Remaining verification: Automated Chrome DevTools browser inspection could not connect (`DevToolsActivePort` not found / remote debugging not enabled), so interactive 1920×1080 and 1366×768 visual checks and console inspection in Chrome remain for manual confirmation; physical ESP32-CAM hardware testing and Module 5 remain pending.

## Module 5A. Residential RF Scene Reconstruction

### Software verification on 2026-12-18

- Added the [first-floor home configuration](simulation/home_scene_config.json) and [reconstruction guide](docs/module5a-home-scene.md). Five rooms retain 37.25 square metres of nominal clear area. Placement, openings, materials and the 15 dBm isotropic AP remain provisional. Channel 4 (2427 MHz) was reported by the user.
- CUDA run c31c37157f9d4928b55a5f547d203660 took 6.99 s. The 26 by 38 map has 592 valid and 396 masked cells. The predicted range is -63.30 to -24.88 dBm. Six cells were below -60 dBm. The 1.6 to 3.2 million sample comparison changed individual cells by up to 9.86 dB. Fixed-seed repeat difference was below 0.000002 dB.
- Host firmware assertions and 20 automated backend and simulation tests passed in the regression run (30.545 s for unittest). The original demo and CUDA Friis tests passed. All six simulation routes returned consistent home results on localhost, including 120 paths. Export matched the generated CSV byte for byte.
- Vite production build passed with a bundle size advisory. Headless Chrome at 1600 by 1000 displayed the residential coverage and 3D paths. The normal Windows account read all six generated outputs after staging was changed to inherit directory access. No NTFS permissions were edited.
- No hardware was accessed. Physical dimensions, radiated power, sampling-sensitive weak cells and real RSSI remain unverified. Module 5B has not started.

### Module 5A geometry correction on 2026-12-18

- Superseded the 4 m bedroom estimate with an inferred 5.25 m depth (3 + 0.25 + 2 m). Aligned the north and east walls, placed the toilet left of the bathroom and moved the bedroom and kitchen windows to the north and exposed south walls. Clear area is now 40.375 square metres.
- Shifted the hall and contents east by 1.50 m to preserve router corner offsets. AP coordinates are now (6.10, 0.40, 2.00) m. The inferred kitchen opening is 0.75 m wide. See the [corrected reconstruction](docs/module5a-home-scene.md).
- CUDA run a5a80d69df394e698edb76a0fee3f494 took 10.05 s on channel 4 at 2427 MHz. The unchanged 6.5 by 9.5 m envelope contains 26 by 38 cells. The bedroom adds 50 centers and the narrower passage removes two. Of 988 cells, 640 have predictions and 348 are masked.
- Predicted power ranged from -65.08 to -24.88 dBm. Seventeen cells fell below -60 dBm, 15 in the bathroom and two in the toilet. The weakest center was (3.125, 8.125, 1) m.
- From 1.6 to 3.2 million samples the absolute change was 0.221 dB median, 2.488 dB at the 95th percentile and 7.432 dB maximum. No cells changed availability. Fixed-seed maximum change was below 0.000002 dB. Threshold flags remain sampling-sensitive. The device-wide sampled memory peak was 157 MiB.
- Firmware host assertions and all 21 regression tests passed (16.740 s for unittest). All six simulation API routes passed a localhost check including byte-identical CSV export. The run contains 43 wall panels and 105 paths with two direct rays, 224 reflections and 43 refractions. Chrome rendered the corrected coverage and 3D geometry. All six files were readable by the normal Windows account.
- No physical data was collected. Module 5B remains deferred.

## Module 7A. Software System Testing and Technical Documentation

### Software verification on 2026-12-18

- See the [verification record and reproduction commands](docs/module7a-system-testing.md). No project README was present. Final portfolio documentation remains deferred.
- A clean ESP-IDF build with blank defaults produced a 764,160-byte application with 284,416 bytes free. Both application and bootloader integrity checks passed with no compiler warnings. Unified the synchronous failure and event-based retry schedules. Host C tests passed including retry delays and synthetic firmware JSON validated by the backend.
- All 23 automated tests passed in 40.301 s. Coverage included 1,024-slot saturation, recovery after a storage fault, publication boundaries and all 206 demo and home ray delays. The first saturation fixture timeout was extended for disk drain only. The home reference still shows sampling changes up to 7.43 dB.
- Isolated synthetic loopback ran 60.017 s with 600 echoes, 530 reports saved and exported, zero unexpected errors or drops and stale-to-reachable recovery. Combined server and test resident memory moved from 53.65 to 58.99 MiB.
- The production dashboard built successfully with a large-chunk advisory. Headless Chrome verified seven pages at 1920 by 1080 and 1366 by 768 against a fresh temporary CUDA run. Both CSV downloads, session controls, empty physical validation, API outage and recovery passed with zero final page errors.
- No board was accessed and no physical dataset was created. Modules 5B and 7B remain deferred.

## Module 5B ? Experimental validation

- [Reproduction and limitations](docs/module5b-experimental-validation.md). Paired 175 samples at five locations at 2427 MHz and excluded 12 unassigned rows. The measured CSV hash stayed unchanged.
- Simulated power exceeded all five measured means. Location-weighted MAE 17.036136 dB, RMSE 18.049789 dB and bias +17.036136 dB. No calibration or comprehensive coverage claim.
- Verified JSON, CSV, both PNGs, both API routes and 26 automated tests. The production build passed. Headless Chrome checked the results at 1920 and 1366 pixels wide and removed charts for a stale report.

## Module 7B. Final verification on 2026-12-21

- Clean ESP32 images passed integrity and size checks. Host assertions, CUDA smoke test, all 26 regressions and the 60-second synthetic stability check passed.
- Verified run consistency, both CSV exports, error handling and recorded results. Corrected the obsolete Overview labels. Both dashboard builds and Chrome checks passed.
- The five-location comparison remains preliminary. Predicted power exceeded the recorded mean RSSI at every location.

### Owner-confirmed hardware acceptance and closure

The owner verified the ESP32-D0WDQ6 with 4 MB flash, successful flashing and hash verification, and power-bank operation during live telemetry and measurement collection. Changing the router from channel 3 to 4 caused one automatic Wi-Fi reconnect without a boot ID change. In a separate backend restart test, telemetry resumed without an ESP32 reset or Wi-Fi reconnect. Rolling loss returned to 0%.

All four checks are accepted. No physical tests were repeated during documentation closure. See the [operating guide](README.md) and [final verification record](docs/module7b-final-verification.md) for the evidence and limits. Private data stays outside Git.
