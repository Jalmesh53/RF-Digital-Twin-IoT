# RF Digital Twin for Intelligent IoT Connectivity

The AI-Thinker ESP32-CAM measures Wi-Fi signal strength and exchanges UDP probes with the Acer laptop. The laptop stores telemetry in CSV, runs the RF model and serves dashboard requests through FastAPI. See [progress](PROGRESS.md) for recorded evidence. The criteria below define how to verify each module.

**Execution order** Modules 1 through 4 precede Module 6 Part A. Module 5 is deferred until the ESP32-CAM is available for measurements. Module 6 Part B can use the finalized API before physical testing. Keep comparison metrics unavailable until Module 5 supplies them. Complete Module 7 after integration.

## Module 1. Environment Setup & Feasibility

**Objective** Confirm that the laptop can build an ESP32 image and simulate a known radio link.

**Implementation tasks**
- Inventory the host, GPU, Python environments and serial ports.
- Build the stock ESP-IDF v5.5.6 example for esp32 and check image integrity.
- Check the pinned Sionna RT environment and run [the smoke test](simulation/smoke_test.py) on native Windows CUDA. Retain the LLVM failure as historical evidence.
- Verify physical communication separately using the [setup guide](docs/module1-setup.md).

**Deliverables** Host inventory, dependency snapshot, reference build results, CUDA comparison and serial check record.

**Acceptance criteria** The image passes integrity checks, pip check succeeds and one 5 m path at 2.4 GHz matches theory within 0.05 ns and 0.05 dB. Board readiness requires a successful ROM MAC read.

## Module 2. Embedded Firmware Development

**Objective** Measure link quality on the AI-Thinker ESP32-CAM.

**Implementation tasks**
- Use embedded C/C++ and FreeRTOS under ESP-IDF v5.5.6 for Wi-Fi station association, reconnection and RSSI sampling. Keep credentials local.
- Send numbered UDP probes and match replies by sequence. Measure RTT with the device monotonic clock.
- Report results over UDP. Define jitter as the mean absolute difference between successive successful RTTs and loss as the fraction of probes unanswered by the timeout in a fixed window.

**Deliverables** Firmware, configuration instructions and a packet specification covering units, timeouts, windows and missing values.

**Acceptance criteria** On hardware, verify association, recovery after disconnection and RSSI output. With a UDP echo peer, confirm duplicates cannot inflate success counts and controlled dropped replies produce the expected loss.

## Module 3. Backend & Telemetry Acquisition

**Objective** Collect device measurements and expose live and historical records.

**Implementation tasks**
- Implement a Python UDP responder that echoes probe identifiers and validates telemetry separately.
- Append timestamped CSV rows with run, device, sequence, position, channel, orientation, RSSI, RTT, jitter and loss. Document units and how experiment metadata is attached.
- Serve latest and historical samples through FastAPI HTTP GET endpoints for polling.

**Deliverables** UDP service, CSV schema and HTTP API documentation.

**Acceptance criteria** Replay known packets and compare echoed identifiers, CSV rows and HTTP responses. Reject malformed input, preserve history across restart and handle an empty dataset.

## Module 4. NVIDIA RF Simulation

**Objective** Predict indoor Wi-Fi coverage using NVIDIA Sionna RT 2.2.1 on native Windows CUDA.

**Implementation tasks**
- Define scene geometry, materials, coordinate origin, units, antenna heights and measurement grid.
- Place the transmitter at the access point and match the measured channel frequency. Document transmit power and antenna gains when converting path gain to predicted RSSI.
- Record solver settings, reflections and GPU memory use. Export predictions by position.

**Deliverables** Reproducible scene, simulation settings, radio map and CSV predictions.

**Acceptance criteria** Repeat the free-space baseline and reproduce indoor predictions within a documented tolerance. Verify grid alignment and flag locations without valid paths.

## Module 5. Experimental Validation & Analysis

**Objective** Quantify agreement between predicted and measured coverage.

**Implementation tasks**
- Repeat measurements at fixed coordinates with recorded orientation, height, channel and access point settings.
- Pair predictions with mean measured RSSI by position. Compute signed errors and mean absolute error in dB.
- Define a dead-zone threshold in dBm and compare classifications. Analyze empirical UDP RTT, jitter and loss separately from RF propagation delay.

**Deliverables** Measurement protocol, paired CSV data, error summary and dead-zone comparison.

**Acceptance criteria** Recompute reported errors from the paired rows, account for missing positions and identify disagreements using the same threshold for both maps.

## Module 6. Professional Dashboard Development

### Part A. Dashboard backend integration

**Objective** Give the frontend read-only access to consistent Sionna RT results while preserving independent telemetry acquisition.

**Implementation tasks** Export computed rays and interaction types, publish completed simulation files with integrity checks, and expose status, metadata, coverage, points, paths and CSV download through FastAPI.

**Deliverables** Six simulation routes, the [dashboard API contract](docs/dashboard-api.md), and isolated regression tests.

**Acceptance criteria** Verify real CUDA outputs against their run ID and checksums. Reject incomplete and inconsistent files. Preserve nulls, keep validation metrics unavailable and verify existing firmware, telemetry and simulation behavior.

### Part B. React dashboard (Antigravity)

**Objective** Show live connectivity and spatial differences between measurements and predictions.

**Implementation tasks**
- Build the React interface with Vite and Plotly. Poll FastAPI over HTTP at a documented interval.
- Show timestamped RSSI, RTT, jitter and loss with units, aligned coverage maps and dead-zone markers.
- Handle loading, empty data, stale samples and connection failures.

**Deliverables** Dashboard source, build instructions and polling configuration.

**Acceptance criteria** New samples appear on the next successful poll. Values match the API, maps share coordinates and color scales, and the interface indicates outages and recovers when service resumes.

## Module 7. System Testing & Documentation

**Objective** Demonstrate a repeatable device-to-dashboard experiment.

**Implementation tasks**
- Trace a physical run through UDP, CSV storage, HTTP polling and dashboard plots. Compare its positions with the CUDA model.
- Exercise packet loss, Wi-Fi interruption and backend restart. Record expected and observed behavior.
- Document setup, configuration, operation, troubleshooting and limitations.

**Deliverables** Test report, reproduction guide and final validation summary.

**Acceptance criteria** A repeat run follows the guide, selected device samples agree across storage and display, and recovery tests have recorded outcomes with unresolved issues explicitly listed.
