# Module 2. Embedded Firmware Development

Use the AI-Thinker board with the ESP32-CAM-MB USB programmer. The build targets classic ESP32 with 4 MB flash. The firmware needs no camera, PSRAM or sensors. Check the actual flash capacity before programming.

## PowerShell from the repository root

Export the existing installation into an interactive Command Prompt. Repeat this block for a new terminal.

```powershell
$tools = (Resolve-Path .tools).Path
$env:IDF_TOOLS_PATH = Join-Path $tools 'idf-tools'
$env:TEMP = Join-Path $tools 'temp'
$env:TMP = $env:TEMP
$env:CCACHE_DIR = Join-Path $tools 'ccache'
$pythonDir = Split-Path (py -3.11 -c "import sys; print(sys.executable)")
$env:Path = "$pythonDir;$env:Path"
cmd.exe /d /k "call .tools\esp-idf-v5.5.6\export.bat"
```

In that Command Prompt run the following commands, one at a time.

```bat
idf.py -C firmware menuconfig
idf.py -C firmware build
python -m esptool --chip esp32 image_info --version 2 firmware\build\rf_diag.bin
```

Under **RF diagnostics**, enter the 2.4 GHz network SSID (1–32 bytes), password (up to 64 bytes, empty for open networks), laptop LAN IPv4 address and UDP port (default 5005). The blank configuration builds for inspection and exits at startup. Keep credentials in ignored firmware/sdkconfig. Generated headers, binaries and configuration backups can contain plaintext secrets. Never distribute them with real credentials. The station uses RAM storage. An NVS initialization failure stops startup without erasing stored data.

## Programming and on-device checks

Connect the MB programmer using a data cable and close other serial monitors. In the same exported Command Prompt, identify its port and check the chip before writing flash.

```bat
python -m serial.tools.list_ports -v
set /p PORT=Enter board port (for example COM5):
python -m esptool --chip esp32 --port %PORT% flash_id
```

When ready to replace existing firmware, run these commands separately. If automatic download mode fails, hold IO0 during reset, then release IO0. Reset with IO0 released for normal boot. Exit monitor with Ctrl+].

```bat
idf.py -C firmware -p %PORT% flash
idf.py -C firmware -p %PORT% monitor
```

Verify association, DHCP, channel and RSSI against the AP. Interrupt and restore Wi-Fi, check backoff and reconnect count, and verify that a new window starts empty. With a future UDP peer, check exact echoes, wrong senders, malformed, delayed and duplicate replies. After 20 completed probes with five deliberate timeouts, expect 25% loss. Check expiry as new probes replace those entries. Observe heap and task stack margins over a sustained run.

## UDP contract, version 1

Both message types go to the configured laptop IPv4 address and port from independent ephemeral source ports. The reporting task reuses its socket until a link epoch change or socket failure. Classify datagrams by prefix. No authentication or encryption is provided by this application protocol. Use a trusted LAN.

| Datagram | Wire representation | Receiver behavior |
| --- | --- | --- |
| Probe | Exactly 12 bytes, ASCII RFP1 followed by unsigned 32-bit boot ID and unsigned 32-bit sequence in network byte order (Python struct format !4sII) | Echo the entire datagram unchanged to its source IP and port from the listening socket. |
| Response | Identical to the probe | Device accepts only the first exact match from the configured endpoint before the deadline. Never echo responses again. |
| Telemetry | One UTF-8 JSON object beginning with {, no trailing newline or NUL | Parse and store. Send no reply. |

The random boot ID helps separate restarts. Sequence starts at 1 and wraps modulo 2^32. A send error can leave a gap. Only one request is outstanding. The monotonic timer runs from just before send to receipt. The 500 ms deadline includes processing and does not restart on invalid packets. Default RSSI, probe and reporting periods are 1000 ms each. Probes that overrun their interval delay the next request. Reporting is independent and can repeat or skip probe results. Use device, boot and uptime_ms to identify reports. Serial logs also show snapshots while offline.

| JSON fields | Meaning |
| --- | --- |
| type, v | String telemetry and integer 1 |
| device, boot | Lowercase 12-digit station MAC string and numeric boot ID |
| uptime_ms, free_heap_bytes | Integer milliseconds since boot and available heap bytes |
| connected, reconnects | Boolean IPv4 readiness and successful offline-to-online recoveries after first IP acquisition |
| probe_errors | Unsigned 32-bit cumulative local probe socket errors since boot, retained across reconnects. Excluded from loss. |
| rssi_dbm, channel, frequency_mhz | Latest integer AP RSSI, primary channel and center frequency. Channels 1–13 use 2407 + 5 × channel MHz. Channel 14 uses 2484 MHz. |
| seq, rtt_us | Latest completed probe number and integer round-trip microseconds. Timeout gives a sequence and null RTT. |
| jitter_us | Mean absolute difference of consecutive successful RTTs in the window, skipping losses and truncating to integer microseconds. Requires two successes. |
| window_count, lost, loss_pct | Up to 20 most recent completed probes, timeout count and nearest integer percentage. Exact loss fraction is lost / window_count when nonempty. |

Unavailable radio readings, sequence, RTT, jitter and loss percentage use JSON null. Zero is a real value. Empty windows have zero counts. Only replies and deadline expirations enter the window. Local socket errors trigger recreation and are excluded. Link changes clear the radio sample and window and invalidate in-flight results. Connection attempts start immediately, then back off through 1, 2, 4, 8, 16 and at most 30 seconds. Association and IP acquisition have a 30-second watchdog.
