"""Bounded synthetic loopback check. Run with python -m backend.stability_check."""
import csv
import io
import time

import psutil

from backend.test_backend import Backend, POSITION


def main():
    test = Backend()
    try:
        test.setUp()
        proc = psutil.Process()
        test.api("session/start", {}, 201)
        test.api("position", POSITION | {"position_id": "SYNTHETIC"}, 200)
        start = time.monotonic()
        rss = [proc.memory_info().rss]
        sent = 0
        stale = recovered = False
        for tick in range(600):
            time.sleep(max(0, start + tick / 10 - time.monotonic()))
            test.echo(tick)
            if not 200 <= tick < 270:
                test.send(uptime_ms=tick*100, seq=tick+1)
                sent += 1
            if tick % 10 == 0:
                test.assertTrue(test.api("health")["running"])
                test.api("telemetry/history?limit=200")
                rss.append(proc.memory_info().rss)
            if tick == 265:
                stale = not test.api("devices")[0]["reachable"]
            if tick == 280:
                recovered = test.api("devices")[0]["reachable"]
        test.count("saved", sent)
        test.api("session/stop", {})
        rows = list(csv.DictReader(io.StringIO(test.api("measurements/export"))))
        test.assertEqual(len(rows), sent)
        test.assertTrue(all(r["position_id"] == "SYNTHETIC" for r in rows))
        report = test.api("health")
        test.assertEqual((report["probes"], report["accepted"]), (600, sent))
        test.assertTrue(stale and recovered)
        for k in ("invalid", "storage_errors", "dropped", "socket_errors", "duplicates", "out_of_order", "queued"):
            test.assertEqual(report[k], 0)
        time.sleep(max(0, start + 60 - time.monotonic()))
        rss.append(proc.memory_info().rss)
        print("Synthetic loopback seconds", round(time.monotonic()-start, 3))
        print("Combined server and test process RSS MiB (start, sampled peak, end)",
              [round(n / 2**20, 2) for n in (rss[0], max(rss), rss[-1])])
        print("Stale and recovered", stale, recovered, "CSV rows", len(rows))
        print({k: v for k, v in report.items() if k != "udp_port"})
    finally:
        if not test.doCleanups():
            raise RuntimeError("Fixture shutdown failed")


if __name__ == "__main__":
    main()
