"""Serve only reproducible validation reports for the current simulation."""
import csv
import json

from fastapi import APIRouter

from backend.simulation_api import snapshot
from simulation.validate import analyze


def router(path):
    api = APIRouter(prefix="/api/validation", tags=["Validation"])
    report = path.parent / "validation_results.json"

    def current(run_id):
        if not report.exists():
            return {"state": "missing"}
        state, data = snapshot(path.parent)
        if state != "ready":
            return {"state": "simulation_unavailable"}
        active = data.metadata.simulation_run_id
        if run_id is not None and run_id != active:
            return {"state": "stale"}
        try:
            saved = json.loads(report.read_bytes())
            result = analyze(path.read_bytes(), data.csv_bytes)
        except (OSError, ValueError, csv.Error, ArithmeticError, RecursionError):
            return {"state": "invalid"}
        if result["simulation_run_id"] != active or saved != result:
            return {"state": "stale"}
        return {"state": "ready", **result}

    @api.get("/results")
    def results(run_id: str | None = None):
        return current(run_id)

    @api.get("/status")
    def status(run_id: str | None = None):
        result = current(run_id)
        return {key: result[key] for key in ("state", "simulation_run_id", "metrics") if key in result}

    return api
