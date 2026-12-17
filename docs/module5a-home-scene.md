# Module 5A. Residential RF scene reconstruction

This is a first-floor-only reconstruction from approximate dimensions. All outputs are predictions. The ESP32-CAM remains unavailable. No physical comparison or final measurement positions exist.

## Supplied and inferred geometry

The user supplied clear internal sizes, a 3 m ceiling, 0.25 m brick walls, room adjacency, opening and furniture sizes and the corner for the router. The room origins, exact alignments, opening offsets, furniture placement and clearances below are inferred. See [home_scene_config.json](../simulation/home_scene_config.json) and the generated data/home_floorplan.png for confirmation before field work.

Metres throughout. X increases right, Y up the plan and Z vertically from this floor. The origin is the southwest corner of the enclosing map, outside the hall. The map spans 6.5 by 9.5 m including exterior voids. Use the interior dimensions for floor area.

| Room | Modelled X by Y | Inferred minimum XY | Maximum XY | Area (m^2) |
| --- | --- | --- | --- | --- |
| Hall | 3.5 by 3.5 | 2.75, 0.25 | 6.25, 3.75 | 12.25 |
| Kitchen/passage | 3 by 3 | 0.5, 4 | 3.5, 7 | 9 |
| Bedroom | 2.5 by 5.25 (inferred) | 3.75, 4 | 6.25, 9.25 | 13.125 |
| Toilet | 1.5 by 2 | 0.25, 7.25 | 1.75, 9.25 | 3 |
| Bathroom | 1.5 by 2 | 2, 7.25 | 3.5, 9.25 | 3 |

Total clear area is 40.375 square metres. The previously estimated 4 m bedroom depth is superseded. The corrected depth is inferred from the 3 m kitchen, 0.25 m wall and 2 m wet-room depth. It has not been measured. The north exterior faces coincide at Y 9.50 m (midplane 9.375), and the east faces of hall and bedroom coincide at X 6.50 m (midplane 6.375). The wet rooms together need 3.25 m across including their divider. Their right edge aligns with the kitchen and the toilet extends 0.25 m farther west. The hall overlaps the kitchen and bedroom in X but connects only to the kitchen. The bathroom and bedroom share a short solid wall.

[residential.py](../simulation/residential.py) expands each room by 0.125 m to the brick midplanes. It splits coincident edges at junctions and emits each shared interval once. Floor and ceiling sheets tile the resulting footprint. Sionna applies slab thickness at the midplane. Corners, jambs and frames have no separate volumetric detail. The solver mesh cuts out each aperture, preserving brick below the sill and above the opening. Closed panels replace the cutout. Open doors have no leaf. The geometry checks reject overlapping rooms, overlapping cutouts, misplaced openings, disconnected room graphs and furniture crossing walls. The home regression also flood-fills walkable 0.25 m centers at ankle height.

The hall, its main door, window, furniture, router and R1 shifted east together by 1.50 m. This preserves both 0.15 m AP clearances. The hall and kitchen now share only 0.75 m of clear X span, so that inferred passage replaces the provisional 1.25 m opening. The kitchen window lies entirely west of the hall. All other room dimensions and furniture positions are unchanged.

## Assumed opening placement

In openings, axis 0 fixes X and spans Y. Axis 1 fixes Y and spans X. at_m gives the fixed coordinate. start_m and width_m set the interval. sill_m and height_m set elevation. Set state to open or closed. The leafless hall passage requires a material assignment if subsequently closed.

| Opening | Wall midplane | Along-wall span | Sill / height | Initial state |
| --- | --- | --- | --- | --- |
| Hall main entrance | X 2.625 | 0.70 to 1.60 | 0 / 2.10 | Closed, 40 mm wood |
| Hall to kitchen | Y 3.875 | 2.75 to 3.50 | 0 / 2.10 | Open, inferred 0.75 m width |
| Bedroom | X 3.625 | 4.35 to 5.15 | 0 / 2.10 | Open, 40 mm wood if closed |
| Toilet | Y 7.125 | 0.85 to 1.50 | 0 / 2.10 | Open, 30 mm wood if closed |
| Bathroom | Y 7.125 | 2.45 to 3.10 | 0 / 2.10 | Open, 30 mm wood if closed |
| Hall window | Y 0.125 | 3.50 to 5.00 | 0.90 / 1.20 | Closed |
| Bedroom window | Y 9.375 | 4.25 to 5.75 | 0.90 / 1.20 | Closed |
| Kitchen window | Y 3.875 | 1.05 to 1.95 | 1.05 / 0.90 | Closed |
| Toilet window | Y 9.375 | 0.70 to 1.30 | 1.80 / 0.45 | Closed |
| Bathroom window | Y 9.375 | 2.45 to 3.05 | 1.80 / 0.45 | Closed |

All windows use 10 mm glass. Materials are frequency-dependent Sionna ITU models. Floor and ceiling use assumed 160 mm concrete. Furniture uses hollow axis-aligned shells. Wood is a proxy for mixed fabrics, mattress and frame. Concrete approximates the stone platform. These are uncalibrated effective thicknesses.

| Object | Inferred minimum XY, Z = 0 | Modelled XYZ size | Shell |
| --- | --- | --- | --- |
| Bed | 4.25, 5.90 | 1.80 by 2 by 0.55 | 30 mm wood |
| Cupboard | 5.60, 4.15 | 0.55 by 1.50 by 2.10 | 30 mm wood |
| Platform | 0.55, 4.55 | 0.60 by 2 by 0.85 | 50 mm concrete |
| Sofa | 3.55, 0.40 | 2 by 0.80 by 0.85 | 30 mm wood |
| TV unit | 4.60, 3.30 | 1.50 by 0.35 by 0.50 | 30 mm wood |

## Radio assumptions and execution

The reported TP-Link TL-WR840N operates on IEEE 802.11n channel 4, so 2407 + 5 times 4 gives 2427 MHz. The reported height is 2 m. Assumed 0.15 m offsets from the hall's east and south interior walls give (6.10, 0.40, 2). The assumed 15 dBm effective input with unity gain and a single vertical isotropic element is provisional. Actual radiated power and patterns are unknown. The point receiver is also vertically polarized and isotropic. The map plane is 1 m above the floor.

Run from the project root in normal PowerShell. No administrator access or permission changes are required.

```powershell
$py = '.\.venv\Scripts\python.exe'
$env:OPTIX_CACHE_PATH = (Resolve-Path .tools\optix-cache).Path
$env:MPLCONFIGDIR = Join-Path (Get-Location).Path '.tools\temp\matplotlib'
& $py simulation\simulate.py --config simulation\home_scene_config.json
& $py firmware\test_host.py
& $py -m unittest -v backend.test_backend simulation.test_simulation
npm.cmd --prefix dashboard run build
```

The unchanged demo is still the default without --config. Either run replaces the active simulation files. The home floor plan is home-specific and can remain after switching to the demo. Use the manifest to identify the active scene. The tests use temporary output directories. See [simulation methodology](module4-simulation.md) and [dashboard API](dashboard-api.md). The same CUDA solver, hashes, staging and metadata-last publication are used. A normal inherited staging directory avoids Windows owner-only temporary file permissions without editing ACLs.

## Actual simulated results on 2026-12-18 local time

- CUDA run a5a80d69df394e698edb76a0fee3f494 took 10.05 s on channel 4 at 2427 MHz. The unchanged 6.5 by 9.5 m envelope contains 26 by 38 cells. The bedroom adds 50 centers and the narrower passage removes two. Of 988 cells, 640 have predictions and 348 are masked.
- Predicted power ranged from -65.08 to -24.88 dBm. Seventeen cells fell below -60 dBm, 15 in the bathroom and two in the toilet. The weakest center was (3.125, 8.125, 1) m.
- From 1.6 to 3.2 million samples the absolute change was 0.221 dB median, 2.488 dB at the 95th percentile and 7.432 dB maximum. No cells changed availability. Fixed-seed maximum change was below 0.000002 dB. Threshold flags remain sampling-sensitive. The device-wide sampled memory peak was 157 MiB.
- Firmware host assertions and all 21 regression tests passed (16.740 s for unittest). All six simulation API routes passed a localhost check including byte-identical CSV export. The run contains 43 wall panels and 105 paths with two direct rays, 224 reflections and 43 refractions. Chrome rendered the corrected coverage and 3D geometry. All six files were readable by the normal Windows account.

| Virtual RX | Room | XY at 1 m | Paths | Point dBm | Map dBm |
| --- | --- | --- | ---: | ---: | ---: |
| 1 | Hall | 4.125, 2.125 | 54 | -32.23 | -32.19 |
| 2 | Kitchen/passage | 2.125, 5.625 | 24 | -40.35 | -41.02 |
| 3 | Bedroom | 4.625, 5.125 | 19 | -43.88 | -43.53 |
| 4 | Toilet | 1.125, 8.375 | 5 | -59.17 | -57.77 |
| 5 | Bathroom | 2.875, 8.375 | 3 | -63.68 | -62.25 |

### Historical results for the superseded 37.25 square metre layout

The following run used the former 4 m depth and wet-room order. Its results do not describe the corrected flat.

Run c31c37157f9d4928b55a5f547d203660 used Sionna RT 2.2.1, native CUDA on the RTX 2050, seed 41, depth 3, LOS, specular reflection and slab refraction. Point tracing used 40,000 samples and a 4,096 path cap. No adjacent floors, neighboring flats, diffuse scattering, diffraction, human bodies or interference were modelled.

The 26 by 38 grid contains 988 centers. Of these, 592 had finite power and 396 were masked. The mask excludes exterior space, solid wall bands and the cupboard at receiver height. It admits open internal thresholds. Low furniture affects propagation but leaves the plane accessible. Nulls remain empty CSV cells. Predicted power ranged from -63.30 to -24.88 dBm. Six centers fell below the provisional -60 dBm cutoff, three each in the bedroom and toilet. The weakest was (6.125, 7.875, 1) m.

| Virtual RX | Room | XY at 1 m | Paths | Point dBm | Cell dBm |
| --- | --- | --- | ---: | ---: | ---: |
| 1 | Hall | 2.625, 2.125 | 54 | -32.19 | -32.18 |
| 2 | Kitchen/passage | 2.125, 5.625 | 20 | -44.78 | -43.53 |
| 3 | Bedroom | 4.625, 5.125 | 29 | -41.78 | -41.49 |
| 4 | Bathroom | 1.125, 8.375 | 12 | -52.76 | -53.05 |
| 5 | Toilet | 2.875, 8.375 | 5 | -55.45 | -52.41 |

At 0.8 versus 1.6 million map samples, one cell changed availability and absolute changes were 0.280 dB median, 2.923 dB at the 95th percentile and 30.013 dB maximum. At 1.6 versus 3.2 million, all 592 valid cells remained available. Changes were 0.191, 2.178 and 9.862 dB respectively. The repeated 3.2 million run differed by at most 0.00000154 dB with no availability change. Deterministic repeats do not establish local convergence. Six flags are sampling-sensitive candidates, especially near the threshold. The point and map solvers differed most at the toilet receiver (3.04 dB). Neither supplies measured RSSI.

Runtime was 6.99 seconds. The highest device-wide nvidia-smi observation was 157 MiB at 200 ms polling, which can miss brief allocation peaks. The API returned 45 brick panels and 120 actual rays including one direct ray, 254 reflection events and 53 refraction events. The downloaded CSV matched the generated file byte for byte. Headless Chrome rendered the 2D heatmap and 3D propagation view with the residential geometry. All six outputs were read from the normal Windows account.

## Pending confirmation

Verify room offsets and shared walls against a measured sketch, door swings and states, sill heights, furniture clearances, material construction, channel stability and AP placement and power. Receiver locations are simulation probes only. No physical positions have been finalized. Physical acquisition and comparison remain deferred.
