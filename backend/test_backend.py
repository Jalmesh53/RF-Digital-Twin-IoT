"""Real loopback UDP and HTTP, synthetic packets, isolated temporary CSV."""
import csv
import io
import json
import socket
import struct
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from pathlib import Path

import uvicorn

from backend.main import create_app

LOCAL = "127.0.0.1"
DEVICE = "0123456789ab"
REPORT = dict(type="telemetry", v=1, device=DEVICE, boot=7, uptime_ms=100,
              free_heap_bytes=10000, connected=True, reconnects=0, probe_errors=2,
              rssi_dbm=-61, channel=6, frequency_mhz=2437, seq=3,
              rtt_us=1234, jitter_us=56, window_count=3, lost=1, loss_pct=33)
POSITION = dict(position_id="TEST", x_m=0, y_m=-2.5, z_m=1.2)


def wait_for(check):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        if check():
            return
        time.sleep(.01)
    raise AssertionError("Timed out waiting for condition")


class Backend(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "measured.csv"
        self.udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.addCleanup(self.udp.close)
        self.udp.settimeout(.5)
        self.launch()
        self.addCleanup(self.shutdown)

    def launch(self):
        app = create_app(self.path, LOCAL, 0, timeout=5)
        self.service = app.state.collector
        self.server = uvicorn.Server(uvicorn.Config(app, host=LOCAL, port=0, log_level="error"))
        self.thread = threading.Thread(target=self.server.run, daemon=True)
        self.thread.start()
        wait_for(lambda: self.server.started)
        self.port = self.server.servers[0].sockets[0].getsockname()[1]

    def shutdown(self):
        self.server.should_exit = True
        self.thread.join(5)
        self.assertFalse(self.thread.is_alive())
        self.assertFalse(self.service.worker.is_alive())
        self.assertFalse(self.service.listener.is_alive())

    def api(self, path, body=None, status=200):
        conn = HTTPConnection(LOCAL, self.port, timeout=4)
        try:
            conn.request("GET" if body is None else "POST", "/api/" + path,
                         None if body is None else json.dumps(body),
                         {"Content-Type": "application/json", "Origin": "http://localhost:5173"})
            response = conn.getresponse()
            raw = response.read().decode()
            self.assertEqual(response.status, status, raw)
            self.assertEqual(response.getheader("Access-Control-Allow-Origin"), "http://localhost:5173")
            return raw if "export" in path else json.loads(raw)
        finally:
            conn.close()

    def send(self, **changes):
        self.udp.sendto(json.dumps(REPORT | changes).encode(), self.service.address)

    def count(self, name, n):
        wait_for(lambda: self.api("health")[name] == n)

    def echo(self, seq):
        raw = struct.pack("!4sII", b"RFP1", 0x12345678, seq)
        self.udp.sendto(raw, self.service.address)
        self.assertEqual(self.udp.recvfrom(1024), (raw, self.service.address))

    def test_probe_and_telemetry(self):
        self.echo(2**32 - 1)
        self.send()
        self.count("accepted", 1)
        row = self.api("telemetry/latest")
        self.assertAlmostEqual(row["loss_pct"], 100 / 3)
        self.assertEqual((row["rtt_ms"], row["jitter_ms"]), (1.234, .056))
        self.assertTrue(row["received_utc"].endswith("Z"))
        self.assertEqual(row["probe_errors"], 2)
        with self.assertRaises(socket.timeout):
            self.udp.recv(1024)
        self.assertFalse(self.path.exists())

    def test_invalid(self):
        packets = [b"", b"RFP1", b"RFP1" + bytes(9), b"BAD!" + bytes(8),
                   b"{bad}", b"{\xff}", b"{" + bytes(700) + b"}", b"{}",
                   b'{"v":1,' + json.dumps(REPORT).encode()[1:]]
        for packet in packets:
            self.udp.sendto(packet, self.service.address)
        invalid = dict(v=True, type="other", device="unknown", connected=1, boot=-1,
                       uptime_ms=-1, probe_errors=None, extra=1, channel=14, seq=None,
                       window_count=21, lost=4, loss_pct=34, rtt_us=-1, jitter_us=None,
                       rssi_dbm=None, frequency_mhz=2412, reconnects=-1, free_heap_bytes=False)
        for name, value in invalid.items():
            self.send(**{name: value})
        self.count("invalid", len(packets) + len(invalid))
        self.api("telemetry/latest", status=404)
        self.echo(0)

    def test_order_and_restart(self):
        for uptime in (100, 100, 99):
            self.send(uptime_ms=uptime)
        self.send(boot=8, uptime_ms=1)
        self.send(boot=7, uptime_ms=101)
        self.count("out_of_order", 2)
        self.count("duplicates", 1)
        self.assertEqual(self.api("telemetry/latest")["boot"], 8)
        self.assertEqual(len(self.api("telemetry/history")), 2)

    def test_null_zero_and_timeout(self):
        self.service.timeout = .3
        self.send(window_count=0, lost=0, seq=None, jitter_us=None, rtt_us=None,
                  loss_pct=None, rssi_dbm=None, channel=None, frequency_mhz=None)
        self.count("accepted", 1)
        row = self.api("devices")[0]
        for field in ("rtt_ms", "jitter_ms", "loss_pct", "position_id", "x_m"):
            self.assertIsNone(row[field])
        wait_for(lambda: not self.api("devices")[0]["reachable"])
        self.assertTrue(self.api("devices")[0]["connected"])
        self.send(uptime_ms=101, rtt_us=0, jitter_us=0, lost=0, loss_pct=0)
        self.count("accepted", 2)
        row = self.api("telemetry/latest")
        self.assertTrue(row["reachable"])
        self.assertEqual([row[k] for k in ("rtt_ms", "jitter_ms", "loss_pct")], [0, 0, 0])

    def test_recording_and_persistence(self):
        self.api("position", POSITION, 409)
        session = self.api("session/start", {}, 201)
        self.api("session/start", {}, 409)
        self.api("position", {"position_id": "bad"}, 422)
        self.send()
        self.count("saved", 1)
        self.api("position", POSITION)
        self.assertEqual(self.api("session")["position"]["x_m"], 0)
        self.send(uptime_ms=101)
        self.count("saved", 2)
        self.api("session/stop", {})
        self.api("session/stop", {}, 409)
        self.send(uptime_ms=102)
        self.count("accepted", 3)
        self.shutdown()
        self.launch()
        rows = self.api("measurements?device=" + DEVICE)
        self.assertEqual(len(rows), 2)
        self.assertIsNone(rows[0]["position_id"])
        self.assertEqual(rows[1]["session_id"], session["session_id"])
        for key, value in POSITION.items():
            self.assertEqual(rows[1][key], value)
        exported = list(csv.DictReader(io.StringIO(self.api("measurements/export"))))
        self.assertEqual(exported[0]["x_m"], "")
        self.assertEqual(exported[1]["position_id"], "TEST")
        self.assertEqual(self.api("measurements?device=000000000000"), [])

    def test_stop_drains_and_shutdown_releases_port(self):
        self.api("session/start", {}, 201)
        with self.service.disk:
            self.send()
            self.count("accepted", 1)
            self.send(uptime_ms=101)
            wait_for(lambda: self.service.inbox.qsize() == 1)
            self.echo(42)
            with_pending = self.api("health")
            self.assertEqual(with_pending["saved"], 0)
        self.api("session/stop", {})
        self.assertEqual(len(self.api("measurements")), 2)
        self.shutdown()
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.bind(self.service.address)

    def test_storage_failure(self):
        self.path.mkdir()
        self.api("session/start", {}, 201)
        self.send()
        self.count("storage_errors", 1)
        self.assertEqual(self.api("health")["saved"], 0)
        self.api("measurements", status=503)
        self.echo(10)

    def test_concurrent_polling(self):
        self.api("telemetry/history?limit=1001", status=422)
        self.api("telemetry/history?limit=0", status=422)
        def traffic():
            for i in range(30):
                self.send(uptime_ms=i)
                self.echo(i)
        with ThreadPoolExecutor(2) as pool:
            future = pool.submit(traffic)
            for _ in range(10):
                self.assertTrue(self.api("health")["running"])
                self.api("telemetry/history?limit=2")
            future.result()
        self.count("accepted", 30)
        self.assertEqual(len(self.api("telemetry/history?limit=2&device=" + DEVICE)), 2)
        self.api("telemetry/latest?device=000000000000", status=404)


if __name__ == "__main__":
    unittest.main()
