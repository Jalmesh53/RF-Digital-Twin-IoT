"""Pair local measurements with a single radio map. Run with python -m simulation.validate."""
import csv
import io
import json
import math
from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path
from statistics import fmean, stdev

XYZ = ("x_m", "y_m", "z_m")


def rows(source, required):
    reader = csv.DictReader(io.StringIO(source.decode("utf-8-sig")), strict=True)
    if not required.issubset(reader.fieldnames or ()):
        raise ValueError("Missing CSV columns")
    return reader


def number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return math.nan


def coordinates(row):
    return tuple(number(row[k]) for k in XYZ)


def analyze(measured, simulated):
    grid = {}
    runs, frequencies = set(), set()
    for cell in rows(simulated, {*XYZ, "frequency_mhz", "simulation_run_id", "predicted_rx_power_dbm"}):
        xyz = coordinates(cell)
        if xyz in grid or not all(map(math.isfinite, xyz)):
            raise ValueError("Invalid or duplicate grid coordinate")
        runs.add(cell["simulation_run_id"])
        frequencies.add(number(cell["frequency_mhz"]))
        grid[xyz] = number(cell["predicted_rx_power_dbm"])
    if len(runs) != 1 or len(frequencies) != 1:
        raise ValueError("Expected one simulation run and frequency")
    run, freq = runs.pop(), frequencies.pop()
    if not run or not math.isfinite(freq) or freq <= 0:
        raise ValueError("Invalid run or frequency")

    groups = defaultdict(list)
    positions = {}
    excluded = Counter()
    raw = 0
    for row in rows(measured, {*XYZ, "frequency_mhz", "position_id", "rssi_dbm"}):
        raw += 1
        name = (row["position_id"] or "").strip()
        rssi, xyz = number(row["rssi_dbm"]), coordinates(row)
        if not name or name.lower() == "unassigned":
            excluded["unassigned"] += 1
        elif not -127 <= rssi < 0:
            excluded["invalid_rssi"] += 1
        elif not all(map(math.isfinite, xyz)) or xyz not in grid:
            excluded["invalid_coordinates"] += 1
        elif number(row["frequency_mhz"]) != freq:
            excluded["frequency_mismatch"] += 1
        elif not math.isfinite(grid[xyz]):
            excluded["missing_prediction"] += 1
        else:
            if positions.setdefault(name, xyz) != xyz:
                raise ValueError("Position ID has conflicting coordinates")
            groups[name].append(rssi)

    if not groups:
        raise ValueError("No matched measurements")
    locations = []
    for name, samples in sorted(groups.items()):
        xyz = positions[name]
        mean = fmean(samples)
        locations.append(dict(position_id=name, **dict(zip(XYZ, xyz)), frequency_mhz=freq,
                              sample_count=len(samples), mean_rssi_dbm=mean,
                              min_rssi_dbm=min(samples), max_rssi_dbm=max(samples),
                              sample_std_db=stdev(samples) if len(samples) > 1 else None,
                              predicted_rx_power_dbm=grid[xyz], error_db=grid[xyz] - mean))
    errors = [loc["error_db"] for loc in locations]
    return dict(simulation_run_id=run, frequency_mhz=freq, raw_rows=raw,
                simulated_sha256=sha256(simulated).hexdigest(),
                measured_sha256=sha256(measured).hexdigest(),
                valid_rows=raw - excluded.total(), excluded=dict(excluded), locations=locations,
                metrics=dict(mae_db=fmean(map(abs, errors)), mean_bias_db=fmean(errors),
                             rmse_db=math.sqrt(fmean(e**2 for e in errors))))


def generate(folder):
    from matplotlib.figure import Figure

    report = analyze((folder / "measured.csv").read_bytes(), (folder / "simulated.csv").read_bytes())
    locations = report["locations"]
    names = [r["position_id"] for r in locations]
    for key, title, unit in [
        ("comparison", "Measured mean and simulated power", "Received power (dBm)"),
        ("error", "Simulated power minus measured mean", "Prediction error (dB)"),
    ]:
        fig = Figure(figsize=(10, 5), layout="constrained")
        ax = fig.subplots()
        if key == "comparison":
            ax.scatter(names, [r["mean_rssi_dbm"] for r in locations], label="Measured", s=65)
            ax.scatter(names, [r["predicted_rx_power_dbm"] for r in locations], label="Simulated", marker="D")
            ax.legend()
        else:
            ax.bar(names, [r["error_db"] for r in locations], width=.6)
            ax.axhline(0, color="black", linewidth=.8)
        ax.set(title=f"{title} ({report['frequency_mhz']:g} MHz)", ylabel=unit)
        ax.grid(axis="y", alpha=.25)
        fig.savefig(folder / f"validation_{key}.png", dpi=150)

    with (folder / "validation_results.csv").open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, ["simulation_run_id", *locations[0]])
        writer.writeheader()
        for loc in locations:
            writer.writerow(dict(simulation_run_id=report["simulation_run_id"], **loc))
    (folder / "validation_results.json").write_text(
        json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    return report


if __name__ == "__main__":
    print(generate(Path(__file__).resolve().parents[1] / "data")["metrics"])
