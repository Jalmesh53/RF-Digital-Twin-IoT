# Module 7A. Software system verification

**18 December 2026, local time. Software checks passed. Hardware acceptance remains open.**

The test boundary runs from compiled firmware logic and simulated radio paths through FastAPI to the production React bundle. Host mocks and synthetic UDP packets do not establish physical radio behavior. All sessions, generated test scenes, browser downloads and synthetic rows used temporary directories. No command in this procedure flashes a board or requires a real SSID. No project README existed during review. Final portfolio material remains deferred.

## Environment

- Windows 11 build 26300, Acer Aspire A715-79G, Intel Core i5-13420H, 16 GiB RAM and RTX 2050 with 4 GiB VRAM.
- Workspace ESP-IDF v5.5.6 (image metadata v5.5.6-dirty as recorded in [Module 1](module1-setup.md)), Xtensa GCC 14.2.0, esptool 4.14.0 and separate Python 3.11 toolchain. Host C harness uses MinGW GCC 6.3.0.
- Existing CPython 3.13.7 environment, FastAPI 0.168.1, Uvicorn 0.58.0, Pydantic 2.14.4 and psutil 7.2.2. pip check passed.
- Sionna RT 2.2.1, Mitsuba 3.9.1, Dr.Jit 1.5.0, native cuda_ad_mono_polarized. The existing LLVM initialization diagnostic appeared. CUDA remained active.
- Node 26.13.0, npm 11.20.0, Vite 6.4.6, Chrome 159.0.8154.59 headless with a disposable profile. The normal Windows account was used for Chrome because its GPU process previously failed in the sandbox.

## Acceptance record

The final unittest run passed **23 of 23 in 40.301 s** (12 backend and 11 simulation). Host assertions, image verification, browser exercises and the bounded stability run are separate checks.

| Case | Acceptance criterion | Observed |
| --- | --- | --- |
| Clean firmware | New build directory and default sdkconfig, no compiler warnings, both image footers valid, partition table verifies | Passed, build exit 0. Both credential defaults blank. |
| Host firmware | Zero RTT preserved, loss and jitter roll over, old epochs rejected, invalid and late echoes ignored, retries bounded, C packets parse | Passed including one offline and one online synthetic JSON report validated by the backend Packet schema |
| UDP and parsing | Exact 12-byte echo from listener, silence for JSON, reject malformed, oversized and inconsistent input | Passed including nulls, unit conversion, rounded wire loss and exact API loss |
| Device lifecycle | Reject duplicates and lower uptime, accept a fresh boot, reject retired boot, preserve last Wi-Fi state when stale | Passed, including recovery after fresh telemetry |
| Session and storage | Enforce transitions and position validation, preserve empty fields and assigned coordinates, restart, filter and export | Passed with temporary CSV files. A directory in place of the CSV caused a counted failure and HTTP 503. The next report saved after removing the empty fixture directory. |
| Backpressure | With disk lock held, fill all 1,024 slots, count one extra arrival as dropped, return 503 on full stop barrier and keep echo responsive | Passed. After release, saved the in-progress row and 1,024 queued rows plus one recovery row. History stayed at 1,000 and queue drained to zero. |
| Shutdown | Stop drains queued writes, listener and worker terminate, UDP port can be rebound | Passed |
| Simulation publication | Validate hashes, grid, run IDs and points. Withhold incomplete, mismatched or malformed files. Reject stale run pin with 409. | Passed. Observed snapshot state after each individual file replacement in a fresh directory. Only the final metadata replacement made it ready. |
| RF | Check both scenes, materials, wall cutouts, masks, channel mapping 1-14 and fixed-seed tolerance | Passed. See numerical results below. |
| Pipeline | Temporary CUDA artifacts become readable in FastAPI and React. Download bytes match source. | Passed with isolated run d0fe90735bd24a28bd5ac4a881b6d94f. Generation took 8.51 s with a sampled device-wide peak of 155 MiB. |
| Dashboard | Seven pages at each viewport, no document overflow, visible chart containers, controls and fault recovery | Passed all 14 page/viewport checks, zero page console errors, uncaught exceptions or error-level resource entries on the final run |

### Firmware inspection and fixes

The clean build used a new build tree and SDK configuration with the installed compiler cache enabled. No installed SDK, local credential file or existing firmware build was removed.

| Image | Bytes | Space free | esptool result |
| --- | ---: | ---: | --- |
| rf_diag.bin | 764,160 | 284,416 of 1,048,576 (27.12%) | ESP32, checksum 0xdf and validation hash valid |
| bootloader.bin | 26,000 | 2,672 of 28,672 (9.32%) | ESP32, checksum 0x61 and validation hash valid |

The partition parser verified NVS at 0x9000 (24 KiB), PHY init at 0xf000 (4 KiB) and factory at 0x10000 (1 MiB). Application utilization is 72.88% of the factory partition. The blank configuration exits before networking. It is a build verification artifact.

- Review found no established zero-delay retry loop. The former startup notification incremented backoff before connecting. However, synchronous connect errors stopped increasing at 16 seconds while asynchronous disconnects reached 30. Startup now has an explicit immediate event. A shared helper enforces positive waits of 1, 2, 4, 8, 16, 30, 30 seconds even from zero. Got-IP resets backoff. The host test checks the helper, not actual scheduler timing or DHCP.
- The three application tasks share a mutex-protected snapshot. Network operations, JSON formatting and logging occur outside the mutex. The single probe writer rejects obsolete connection epochs. State changes reset the active probe window. Each network task owns its socket and closes it after an epoch change or an error. Socket errors remain independent of network loss.
- The monotonic deadline covers send and receive. Wrong sequence, oversized and late replies do not extend it. The ring holds 20 outcomes. snprintf is bounds-checked and fixed-size buffers avoid per-report heap allocation in application logic. Driver allocations, real stack high-water marks, socket behavior after AP loss and long-run fragmentation require a device.

### RF numerical verification

The 5 m, 2.4 GHz free-space run produced one path. Loss was 54.031408 dB analytically and numerically. Delay was 16.678204 ns versus 16.678205 ns analytically. Both passed the 0.05 dB and 0.05 ns tolerances. For every exported ray, the test sums consecutive 3D distances, checks against direct distance with 0.00001 m slack, then compares length divided by 0.299792458 m/ns to solver delay within 0.001 ns.

| Scene | Cells and valid count | Rays | Maximum delay discrepancy |
| --- | --- | ---: | ---: |
| Channel 6 demo | 32 by 24, 744 valid | 101 | 0.00000560 ns |
| Channel 4 residential | 26 by 38, 640 valid | 105 | 0.00000758 ns |

The demo recheck from 0.8 to 1.6 million samples gave absolute changes of 0.105 dB median, 1.369 dB at the 95th percentile and 3.098 dB maximum. Its fixed-seed maximum difference was 0.00000142 dB. For the [corrected home reference run](module5a-home-scene.md), 1.6 to 3.2 million samples gave 0.221, 2.488 and 7.432 dB, respectively. The residential regression checks the unchanged 0.05 dB repeat tolerance. The demo's 2 dB sampling percentile bound does not apply to the home. The residential 95th percentile exceeds that value. Weak-cell classifications near the threshold remain sensitive. These checks cannot establish experimental accuracy.

Publication is atomic per file. Across the set, the manifest is written last and the API rejects a mixed set. A crash between replacements can leave a temporarily unavailable dataset until regeneration. The PNGs are illustrations outside the API hash pair. No power-loss test was performed.

### Dashboard checks and fixes

Production build passed in 20.57 s. Vite retained its large-chunk advisory (approximately 4.93 MB minified JS). The separate loopback build passed in 18.92 s. Tests used port 18077 because the normal port was occupied. The test harness checks the isolated API URL before submitting any session commands.

- Overview loaded the RF preview. RF Coverage rendered the grid, switched to path loss, changed the threshold and exercised zoom, pan, reset and export. The simulated download matched the CSV byte for byte.
- Propagation Analysis created a 3D canvas, selected receiver 2 and its second ray and switched to the 2D projection. Configuration loaded scene parameters. Both viewport runs checked document width and positive chart dimensions. These are programmatic checks, not pixel-by-pixel or accessibility certification.
- Live Telemetry exercised empty and stale states. Measurements started a temporary session, assigned SYNTHETIC, received one synthetic packet, stopped and exported one correctly tagged row. Experimental Validation stayed unavailable with null validation_metrics. No physical pairs were generated.
- The browser first saw missing simulation outputs, then loaded the completed set. Blocking API requests in Chrome triggered Backend Unavailable. Removing the block restored polling and showed stale data as stale. This was a client-side outage simulation.
- Corrected the process-wide saved counter label and the deferred validation phase (5B). The initial browser pass logged a 404 for /favicon.ico. Declaring an empty inline icon removed that request. No UI redesign was performed.

### Bounded synthetic stability check

[The loopback runner](../backend/stability_check.py) executed 600 scheduled ticks at 10 Hz with one echo per tick, one telemetry report per tick except for a seven-second reporting pause, and periodic HTTP health and history polling. All identifiers and samples were synthetic. Acceptance required exact echo bytes, matching accepted, saved and exported counts, stale detection during the pause, recovery, no unexpected counters and an empty queue.

- Duration 60.017 s. All 600 probes echoed, 530 reports accepted, saved and exported. Stale detection and recovery passed. No invalid reports, duplicates, out-of-order packets, storage failures, socket errors or queue drops. Queue depth ended at zero.
- Combined Python server and test process resident memory sampled about once per second was 53.65 MiB initially, 58.99 MiB at the sampled peak and 58.99 MiB at the end. This includes growing history and the export. A 5.34 MiB increase over one minute cannot establish leak freedom.
- The deliberate overflow test is separate. Its initial five-second fixture drain deadline expired while Windows was still writing, causing shutdown and file-cleanup failures. The test now allows up to 60 seconds for the 1,025 queued and in-progress appends. Production timeouts and queue capacity are unchanged. No guarantee is made for sustained overload.

## Reproduce from the repository root

Use Windows PowerShell, workspace tools from [Module 1](module1-setup.md), host GCC on PATH, the installed dashboard dependencies and Chrome. Use a normal user shell with access to the existing Python 3.11 installation. Leave the default Python assertions enabled.

### Clean build without affecting the normal firmware tree

```powershell
$root = (Resolve-Path .tools).Path
$env:TEMP = Join-Path $root 'temp'
$env:TMP = $env:TEMP
$env:IDF_TOOLS_PATH = Join-Path $root 'idf-tools'
$env:CCACHE_DIR = Join-Path $root 'ccache'
$pythonDir = Split-Path (py -3.11 -c "import sys; print(sys.executable)")
$env:Path = "$pythonDir;$env:Path"
$env:RF_VERIFY_BUILD = Join-Path $root ("idf7a-" + [guid]::NewGuid().ToString('N'))
cmd.exe /d /c 'call .tools\esp-idf-v5.5.6\export.bat && idf.py -C firmware -B "%RF_VERIFY_BUILD%" -DSDKCONFIG="%RF_VERIFY_BUILD%\sdkconfig" -DIDF_TARGET=esp32 build'
if ($LASTEXITCODE) { throw 'Build failed' }
$idf = '.\.tools\idf-tools\python_env\idf5.5_py3.11_env\Scripts\python.exe'
& $idf -m esptool --chip esp32 image_info --version 2 "$env:RF_VERIFY_BUILD\rf_diag.bin"
& $idf -m esptool --chip esp32 image_info --version 2 "$env:RF_VERIFY_BUILD\bootloader\bootloader.bin"
& $idf .tools\esp-idf-v5.5.6\components\partition_table\gen_esp32part.py "$env:RF_VERIFY_BUILD\partition_table\partition-table.bin"
```

The recorded build used .tools/idf7a and .tools/module7a.log. Fresh runs use unique paths. Build timestamps and revision metadata can change hashes. Check the integrity verdict rather than comparing hashes across builds.

### Firmware host, UDP, API, CUDA and stability

```powershell
$py = '.\.venv\Scripts\python.exe'
$env:OPTIX_CACHE_PATH = (Resolve-Path .tools\optix-cache).Path
$env:MPLCONFIGDIR = Join-Path (Get-Location).Path '.tools\temp\matplotlib'
& $py -m pip check
& $py firmware\test_host.py
& $py simulation\smoke_test.py --backend cuda
& $py -m unittest -v backend.test_backend simulation.test_simulation
& $py -m backend.stability_check
```

### Browser pipeline

Use the same shell. Build the normal bundle first because the regular Vite build clears dist. Keep port 18077 free. Set CHROME_PATH if Chrome is installed elsewhere. The harness serves static files alongside the isolated API and uses Chrome's private debugging pipe. It needs a working WebGL context.

```powershell
npm.cmd --prefix dashboard run build
$previousApi = $env:VITE_API_BASE_URL
try {
    $env:VITE_API_BASE_URL = 'http://127.0.0.1:18077/api'
    npm.cmd --prefix dashboard run build -- --outDir dist/verify7a
    if ($LASTEXITCODE) { throw 'Dashboard fixture build failed' }
} finally {
    $env:VITE_API_BASE_URL = $previousApi
}
& $py -m backend.dashboard_check
```

The [Python launcher](../backend/dashboard_check.py) generates a fresh residential scene in temporary storage. The [Chrome exercise](../dashboard/test_dashboard.cjs) then checks 1920 by 1080 and 1366 by 768, including injected API unavailability. Do not aim these fixtures at a normal measurement session.

## Deferred hardware checklist

- [ ] Verify the actual programmer, chip and flash capacity, board power and serial boot. Review local settings without sharing credentials or generated images.
- [ ] In a separately authorized hardware session, confirm association, DHCP, channel and RSSI. Observe immediate connection failure, authentication failure, AP restart, reconnection delays and recovery.
- [ ] Check monotonic timing, controlled UDP loss, duplicates and delayed replies on the LAN. Inspect task stack margins, heap and socket recovery over sustained operation.
- [ ] Confirm surveyed dimensions, room openings, AP power, antenna assumptions and measurement orientation before collecting physical reports in Module 5B.
- [ ] Trace actual board samples through CSV and dashboard, independently verify paired comparisons and complete Module 7B acceptance and final README only after physical validation.
