# Module 7B — Final verification and closure

**21 December 2026 · Windows 11 · baseline f671310**

**Project closed. All seven modules are complete.** The project owner confirmed all four physical acceptance checks. The automated verification below was performed separately. Documentation closure involved no new flashing, hardware tests or RF measurements.

## Automated software and build verification

The [Module 7A procedure](module7a-system-testing.md) describes the isolated build, host tests, stability run and Chrome launcher. The [README](../README.md) gives the installation and operating sequence. The checks used the provisioned environments and installed dashboard dependencies. A fresh-machine installation was outside this run.

| Check | Result |
| --- | --- |
| Dependencies and host C harness | pip check passed. GCC assertions passed, including retry intervals, probe logic and two synthetic reports parsed by the backend. |
| Clean firmware build | ESP-IDF 5.5.6, separate Python 3.11, classic ESP32 and default configuration in a new build directory. The SDK reports v5.5.6-dirty as in the earlier setup. No credential-bearing firmware was distributed. |
| Image inspection | esptool 4.14.0 verified checksums and validation hashes for the 764,160-byte application and 26,000-byte bootloader. Application space remaining was 284,416 bytes out of 1 MiB. Bootloader space remaining was 2,672 bytes. The partition parser verified NVS, PHY and factory entries. |
| CUDA smoke test | One 5 m path at 2.4 GHz. Computed loss 54.031408 dB and delay 16.678204 ns versus analytical 54.031408 dB and 16.678205 ns. Dr.Jit emitted its LLVM diagnostic and used native CUDA successfully. |
| Automated regressions | 26 of 26 passed in 37.261 s across backend.test_backend, backend.test_validation and simulation.test_simulation. Included malformed packets, nulls, restart and ordering, queue saturation, storage failure, session drain, simulation integrity, validation filters and error weighting. |
| Numerical regression | 105 residential rays and 101 demo rays. Maximum delay discrepancies were 0.00000758 ns and 0.00000560 ns respectively. These test numerical consistency only. |
| Synthetic stability | 60 seconds, 600 probes echoed, 530 reports accepted, saved and exported. Stale detection and recovery passed. Zero drops, invalid packets, duplicates, out-of-order reports, socket or storage errors. Queue ended empty. This duration cannot establish long-term reliability. |
| FastAPI and exports | Used disposable copies of the original CSVs, run metadata, paths and validation report. Pinned metadata, coverage, points, paths and both validation routes returned the active ID. Simulation export matched byte for byte. All measured export fields and row order matched the source. |
| Failure handling | Missing and malformed validation JSON returned missing and invalid states. A corrupted simulation suppressed validation with simulation_unavailable. Mismatched run IDs and changed inputs withheld metrics. |
| Dashboard | Vite normal and isolated production builds passed with the existing large-chunk advisory (about 4.93 MB minified JS). Headless Chrome checked all seven pages at 1920 × 1080 and 1366 × 768 against a temporary CUDA run, both downloads, recording controls, missing data, stale device, API outage and recovery. Zero reported page errors. |
| Recorded results in Chrome | A separate disposable fixture served the original report and inputs. Verified matched count, MAE, all five labels and both charts at desktop widths. Altering the copied report run ID removed the charts on refresh. |

### Confirmed defect corrected

Overview previously displayed a fixed pending status even with a ready report. Its existing labels now point to Experimental Validation, which checks the active run. Both dashboard builds and browser exercises ran with the correction. Firmware source, geometry, solver settings and calibration were untouched.

## Evidence from the recorded measurements

The local capture contains one device and one boot across five sessions. All 187 rows report connected operation on channel 4 at 2427 MHz. There are 185 populated RTT fields and zero reported local probe errors. Missing RTT fields alone cannot establish packet loss. This evidence supports prior ESP32 reporting and probe exchanges. It does not identify a particular flashed binary or document a ROM serial check.

All reconnect counters in the five-location CSV are zero. The router channel change was a separate owner-observed event. The capture alone cannot identify the power source or establish battery endurance.

### Independent experimental check

The original measured and simulated file digests matched the saved report. Independently grouped the raw rows by position, checked their coordinates and frequency against unique grid cells, and recomputed counts, extrema, means, sample standard deviations, predictions and signed errors. All matched both exports. Both validation PNGs passed image integrity checks. The [results table](../README.md#experimental-results) reports each location.

Of 187 rows, 12 lacked an assignment and 175 matched. The model **systematically overestimated received power at all five locations** by 8.00 to 23.81 dB. Equal-location MAE was 17.036136 dB, RMSE 18.049789 dB and mean bias +17.036136 dB. No calibration was applied. The [limitations](module5b-experimental-validation.md) include sparse spatial sampling, unrecorded orientation and uncertain antenna and material assumptions. These results apply only to this 2.4 GHz Wi-Fi comparison.

To repeat the additional checks, copy the five files named in the [validation guide](module5b-experimental-validation.md) and simulation API contract into a private temporary data folder (measured.csv, simulated.csv, simulation_metadata.json, simulation_paths.json and validation_results.json). Serve that copy with backend.main.create_app using the copied measurement path, loopback and a free UDP port. Pin requests to the ID from /api/simulation/status. Compare the downloaded grid bytes and parsed measurement fields. Change only the copied report ID and wait for the next simulation poll. Confirm that charts disappear. Never perform fault injection on the original capture.

## Privacy and reproducibility

Git tracks only data/.gitkeep under data/. Checked ignore rules for local CSVs, downloaded measurement copies, firmware sdkconfig and backups, build products, environment files, Python and Node caches, the toolchain and OptiX cache. Checked tracked files for recorded device and session identifiers and configured non-default network values without printing those values. No matches were found. Git ignore rules cannot protect renamed files or forced additions. Review staged content before publication.

## Owner-confirmed physical acceptance

The project owner supplied the following observations separately from the software test results and the five-location recording.

- [x] **Board and firmware.** The owner identified the ESP32-D0WDQ6, confirmed 4 MB flash capacity and verified successful firmware flashing and hash verification.
- [x] **Portable operation.** Power-bank operation supported live telemetry and physical measurement collection. No long-duration battery or stability claim follows from this observation.
- [x] **Wi-Fi recovery.** After the router changed from channel 3 to channel 4, the ESP32 reconnected automatically. The reconnect counter incremented to 1 and the boot ID remained unchanged.
- [x] **Backend recovery.** The ESP32 stayed powered through backend interruption and restart. RSSI and RTT reporting resumed automatically without resetting the device.

### Final backend restart observations

| Observation | Owner-reported value |
| --- | --- |
| Backend | Connected |
| ESP32 reachability | 1/1 |
| Device uptime | 150750 ms |
| Free heap | 216828 bytes |
| Wi-Fi reconnects during this test | 0 |
| Local probe errors | 0 |
| Rolling packet loss | Recovered to 0% |
| Telemetry | RSSI and RTT resumed |
| Frequency | 2427 MHz |

The reconnect count of 1 belongs to the router channel change. The zero count belongs to the separate backend restart test. The recovered loss value describes the final rolling window and does not imply zero loss throughout the interruption.

**Closure decision.** All four physical checks are accepted. No development modules remain open. The five-location RF comparison remains preliminary and retains its measured positive bias.
