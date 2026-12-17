"""Run with python -m backend.dashboard_check after building the isolated dashboard."""
import csv
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import time

from fastapi.staticfiles import StaticFiles
import uvicorn

from backend.main import create_app
from backend.test_backend import REPORT
from simulation.simulate import HERE, run


def main():
    dist = HERE.parent / "dashboard" / "dist" / "verify7a"
    # Never let dashboard mutations reach a user's normal backend.
    url = "http://127.0.0.1:18077/api"
    if not any(url in file.read_text(encoding="utf-8") for file in (dist / "assets").glob("*.js")):
        raise RuntimeError("Build the isolated dashboard as described in docs/module7a-system-testing.md")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        root = Path(folder)
        (root / "downloads").mkdir()
        config = json.loads((HERE / "home_scene_config.json").read_text())
        run(config, root / "generated")
        app = create_app(root / "measured.csv", "127.0.0.1", 0)
        app.mount("/", StaticFiles(directory=dist, html=True))
        server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=18077, log_level="error"))
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        try:
            for _ in range(100):
                if server.started:
                    break
                time.sleep(.05)
            if not server.started:
                raise RuntimeError("Isolated HTTP server did not start")
            env = dict(os.environ, RF_TEST_DIR=folder, RF_TEST_PORT=str(app.state.collector.address[1]),
                       RF_TEST_PACKET=json.dumps(REPORT))
            subprocess.run(["node", HERE.parent / "dashboard" / "test_dashboard.cjs"],
                           check=True, env=env, timeout=150)
            with (root / "downloads" / "measured.csv").open(newline="") as f:
                rows = list(csv.DictReader(f))
            assert len(rows) == 1 and rows[0]["position_id"] == "SYNTHETIC"
            assert app.state.collector.session.session_id is None
        finally:
            server.should_exit = True
            thread.join(5)
            assert not thread.is_alive()


if __name__ == "__main__":
    main()
