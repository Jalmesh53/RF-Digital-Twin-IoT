# RF Digital Twin for Intelligent IoT Connectivity

The ESP32-CAM will measure Wi-Fi RSSI and exchange numbered UDP probes with the Acer laptop. The laptop will host telemetry collection and storage, the Sionna RT model, and the dashboard.

| Day | Scope | Validation |
| --- | --- | --- |
| 1 | Inventory the host and verify ESP-IDF and an isolated Sionna RT environment | Passed with an ESP32 reference build and a native CUDA 2.4 GHz simulation. LLVM probe outcomes are recorded in the progress log. |
| 2 | Implement ESP32-CAM Wi-Fi station firmware and UDP probes in ESP-IDF and FreeRTOS | Verify association, RSSI sampling, and sequence matching on the board |
| 3 | Implement the UDP responder and FastAPI, SQLite, and WebSocket telemetry | Verify telemetry survives storage and reaches a live subscriber |
| 4 | Model the indoor geometry and materials, using Blender if needed | Produce a radio map with a documented coordinate origin, frequency, antenna assumptions, and reproducible settings |
| 5 | Collect repeatable indoor measurements at recorded positions and compare with the model | Report coverage error and identify candidate dead zones using an explicit threshold |
| 6 | Integrate the React, Vite, and Plotly dashboard | Verify live metrics, measured and simulated views, and dead-zone display |
| 7 | Test end to end and document reproduction | Verify a full device-to-dashboard run and document remaining limitations |

Measure UDP round-trip time using the ESP32's monotonic clock and match replies by sequence number. Define jitter from variation between successive successful RTTs and packet loss over a documented probe window and timeout. Record measurement position, channel, and antenna orientation for coverage comparison.

Match the model frequency to the measured Wi-Fi channel and use the router/AP as the modeled transmitter for comparison with the ESP32's station RSSI. Account for antenna gain and AP transmit power when mapping simulated path gain to predicted RSSI. The propagation solver provides RF power and path delay. Treat UDP round-trip time, jitter, and packet loss as empirical network observations.

The Day 1 validation gate requires an accessible ESP32 toolchain, an isolated environment with consistent dependencies, CUDA and LLVM probes with recorded outcomes, and a verified simulation on at least one backend. See [PROGRESS.md](PROGRESS.md) for execution status.
