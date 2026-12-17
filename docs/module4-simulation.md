# Module 4. NVIDIA RF Simulation

This is a provisional 2.4 GHz Wi-Fi demonstration. The room, materials, access point and receiver locations are assumptions. No ESP32 observations or specifications from an actual router were used.

## Run from the repository root

Use PowerShell with the existing native Windows Python 3.13 environment and NVIDIA GPU. No server, hardware connection, modelling software or dependency installation is required.

```powershell
$py = '.\.venv\Scripts\python.exe'
$env:OPTIX_CACHE_PATH = (Resolve-Path .tools\optix-cache).Path
$env:MPLCONFIGDIR = Join-Path (Get-Location).Path '.tools\temp\matplotlib'
& $py simulation\smoke_test.py --backend cuda
& $py simulation\simulate.py --config simulation\scene_config.json
& $py -m unittest -v simulation.test_simulation
```

The configuration argument is optional. To try another layout, copy [the demo configuration](../simulation/scene_config.json), edit the copy and pass its path with --config. Keep the original for the regression suite. Each run replaces five local files under data. Archive them together before rerunning if needed. Tests use a temporary output directory. No command reads or writes measured.csv.

## Geometry and radio assumptions

[simulate.py](../simulation/simulate.py) builds triangle meshes in temporary OBJ files, assigns ITU materials in Mitsuba XML and imports the scene with Sionna RT load_scene_from_string. The files may be discarded after import. Both solvers use the same scene, frequency and transmitter.

- room_m gives interior X width, Y length and Z height in metres. Origin (0, 0, 0) is the lower-left floor corner in plan view. Positive X goes right, positive Y goes up the plan and positive Z rises from the floor. The demo is 8 by 6 by 3 m. The ceiling switch controls the top sheet.
- Each partition spans the room along Y at x_m. door_y_m gives the opening endpoints and door_height_m the lintel elevation. The demo opening runs from Y 2.5 to 3.5 m at X 4 m and is 2.1 m high. No door leaf is present. Each obstacle uses its minimum XYZ corner and positive XYZ size. Keep boxes separate and clear of partitions.
- Each materials entry pairs an ITU-R P.2040-4 type with effective slab thickness in metres. The exterior walls and floor use 0.15 and 0.18 m concrete, the partition uses 0.12 m concrete and the ceiling uses 0.02 m plasterboard. The cabinets are hollow shells of 0.025 m wood. Each sheet represents a slab once. Thickness affects RF interaction rather than occupied floor area. Surface coefficients vary with frequency. No parameters have been fitted to measurements.
- tx specifies a configuration ID, XYZ position, conducted power in dBm, pattern and polarization. Change the ID when changing the AP assumptions. The demo uses 15 dBm at (1.5, 2, 2.2) m with a single vertically polarized isotropic element. The point receiver uses one vertically polarized isotropic element. No additional antenna gain, cable loss or receiver calibration offset is added. The map integrates incident power and does not model an ESP32 antenna pattern. Changing polarization can increase differences from the point solver.
- channel selects the 2.4 GHz center frequency (2407 + 5 times channel in MHz for 1 through 13, 2484 for 14). The demo uses channel 6 at 2437 MHz. Set rx_height_m and rx_xy_m using the same coordinate system. Positions must lie inside the room and outside solid surfaces and obstacle volumes. Choose whole numbers of cell_m along X and Y.
- Both solvers include direct paths, specular reflection and transmission through slabs via refraction, with max_depth 3. Diffuse scattering and diffraction are disabled because the scene lacks calibrated roughness and validated edge detail. Neither network latency nor interference is simulated.

## Computation and outputs

Sionna RT 2.2.1 runs with Mitsuba 3.9.1 and Dr.Jit 1.5.0 using cuda_ad_mono_polarized. The previously recorded LLVM initialization diagnostic can still appear on import. The script checks the active CUDA variant and uses no CPU fallback.

RadioMapSolver samples a horizontal plane at Z 1.125 m in 0.25 m cells. It runs half of map_samples, all samples and an identical repeat, using seed 41. The exported map is the first full run. The repeat must preserve cell availability and differ by no more than 0.05 dB at any available cell. Solver output is indexed [transmitter, Y, X]. Grid coordinates come from cell_centers and are checked against the expected lattice.

PathSolver uses 40,000 samples per source, a 4,096 path cap and explicit single elements. For each receiver, sum the squared magnitudes of valid CIR coefficients to compare incoherent power with the containing map cell. This omits phase cancellation. Point paths and area-averaged ray estimates can differ even at a cell center. The map's ray density, geometry boundaries and polarization matter. Neither solver is a physical reference.

| Local output | Contents |
| --- | --- |
| data/simulated.csv | One row per cell in Y then X order, including unavailable locations |
| data/simulation_metadata.json | Run ID, UTC start, configuration, versions, solver options, timing, memory observations, repeatability, sampling differences and point comparisons |
| data/coverage.png | Predicted dBm, AP star, numbered receivers, hatched obstacles, partition and weak-cell markers |
| data/simulation_paths.json | All valid solver rays, vertices and interactions for the [dashboard API](dashboard-api.md). Metadata is published last with SHA-256 hashes of this file and simulated.csv. |
| data/paths.png | Plan projection of up to five strongest valid rays per receiver. Dots mark interactions and thicker lines show the strongest ray. Floor and ceiling bounces can overlap in projection. |

CSV fields x_m, y_m, z_m and frequency_mhz match [backend units](module3-backend.md). The fields tx_config_id and simulation_run_id identify the assumptions and run. For positive finite linear power gain G, path_gain_db = 10 log10(G), path_loss_db = -path_gain_db and predicted_rx_power_dbm = tx power in dBm + path_gain_db. The weak flag is true strictly below weak_dbm. Nonpositive or nonfinite gains, obstructed cell centers inside geometry and coincident AP centers leave all three RF fields and weak empty. Valid zero dB is retained. Predicted power is distinct from device-reported rssi_dbm.

## Observations on 2026-12-17

Run 36817215efec4e27bc113cc80f724a3b used Python 3.13.7 and an RTX 2050 with 4 GiB VRAM.

- The 5 m, 2.4 GHz free-space test found one path. Computed and analytical Friis loss were both 54.031408 dB. Delay was 16.678204 ns versus 16.678205 ns analytically.
- The 32 by 24 grid produced 768 rows, 744 valid cells and 24 unavailable cabinet cells. Predicted power ranged from -51.602 to -25.468 dBm. The weakest center was (7.375, 2.375, 1.125) m. No valid cell fell below the provisional -60 dBm threshold.
- At 200,000 versus 400,000 samples the median absolute change was 0.238 dB, 95th percentile 3.414 dB and maximum 10.054 dB. At 800,000 versus 1,600,000 these fell to 0.105, 1.369 and 3.098 dB. The higher count was retained. Some individual cells remain sensitive to sampling. The full repeat changed no validity flags and differed by at most 0.00000126 dB. Repetition tests determinism, not convergence.
- Runtime from run start through image and CSV generation was 5.51 s with warm caches. Map calls with host extraction took 0.050, 0.022 and 0.024 s. Path solving and extraction took 0.262 s. GPU 0 memory.used sampled by nvidia-smi every 200 ms gave 15 samples from an initial 8 MiB to an observed peak of 157 MiB. This device-wide WDDM reading can miss short allocation peaks and does not measure process-specific maximum VRAM.
- Five tests passed in 7.678 s. They covered CUDA Friis, geometry, invalid configurations, missing values and threshold logic, and the full CUDA export. Demo regression bounds are under 2 dB for the sampling-change 95th percentile and under 3 dB for each point-to-cell difference. These are software checks only.

| Receiver | XY in metres | Paths | Point dBm | Map dBm | Point minus map dB |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | 2.625, 1.125 | 57 | -29.226 | -29.155 | -0.072 |
| 2 | 6.625, 4.125 | 30 | -39.237 | -39.178 | -0.059 |
| 3 | 7.125, 1.375 | 14 | -49.497 | -50.091 | +0.594 |

## Physical work deferred

Before any comparison, survey the room geometry, reference axes, materials and AP location. Confirm the actual channel, power, antenna assumptions, board height and orientation. Repeat convergence checks on the replacement scene. Real hardware acquisition and evaluation of prediction accuracy remain pending.
