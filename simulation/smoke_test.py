"""Exercise one Sionna RT backend and verify a 2.4 GHz free-space link."""

import argparse
from importlib.metadata import version
import math
import platform


FREQUENCY_HZ = 2.4e9
DISTANCE_M = 5.0
LIGHT_SPEED_M_S = 299_792_458.0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", required=True, choices=("cuda", "llvm"))
    args = parser.parse_args()

    for package in ("sionna-rt", "mitsuba", "drjit"):
        print(f"{package} {version(package)}", flush=True)
    print(f"Python {platform.python_version()} on {platform.system()}", flush=True)

    import drjit as dr
    import mitsuba as mi
    import numpy as np

    backend = {"cuda": dr.JitBackend.CUDA, "llvm": dr.JitBackend.LLVM}[args.backend]
    variant = f"{args.backend}_ad_mono_polarized"
    backend_available = dr.has_backend(backend)
    variant_available = variant in mi.variants()
    print(f"Dr.Jit {args.backend} available: {backend_available}", flush=True)
    print(f"Mitsuba variant {variant} listed: {variant_available}", flush=True)
    if not backend_available or not variant_available:
        parser.exit(1, f"{args.backend} cannot run this Sionna RT smoke test\n")

    mi.set_variant(variant)
    from sionna.rt import PathSolver, PlanarArray, Receiver, Transmitter, load_scene

    if mi.variant() != variant:
        raise RuntimeError(f"Expected {variant}, got {mi.variant()}")

    scene = load_scene()
    scene.frequency = FREQUENCY_HZ
    scene.tx_array = PlanarArray(num_rows=1, num_cols=1, pattern="iso", polarization="V")
    scene.rx_array = PlanarArray(num_rows=1, num_cols=1, pattern="iso", polarization="V")
    scene.add(Transmitter(name="tx", position=[0.0, 0.0, 1.0]))
    scene.add(Receiver(name="rx", position=[DISTANCE_M, 0.0, 1.0]))

    paths = PathSolver()(
        scene=scene,
        max_depth=0,
        max_num_paths_per_src=1,
        samples_per_src=1,
        synthetic_array=False,
        los=True,
        specular_reflection=False,
        diffuse_reflection=False,
        refraction=False,
        seed=41,
    )
    coefficients, delays = paths.cir(normalize_delays=False, out_type="numpy")
    valid_paths = delays >= 0
    path_count = np.count_nonzero(valid_paths)
    if path_count != 1:
        raise RuntimeError(f"Expected one line-of-sight path, got {path_count}")

    delay_ns = float(delays[valid_paths][0]) * 1e9
    amplitude = float(np.abs(coefficients[..., 0][valid_paths][0]))
    if not math.isfinite(amplitude) or amplitude <= 0:
        raise RuntimeError(f"Expected a finite, positive channel amplitude, got {amplitude}")
    path_loss_db = -20 * math.log10(amplitude)
    expected_delay_ns = DISTANCE_M / LIGHT_SPEED_M_S * 1e9
    expected_loss_db = 20 * math.log10(
        4 * math.pi * DISTANCE_M * FREQUENCY_HZ / LIGHT_SPEED_M_S
    )

    print(f"Active Mitsuba variant: {mi.variant()}")
    print(f"Free-space path: {DISTANCE_M:g} m at {FREQUENCY_HZ / 1e9:g} GHz")
    print(f"Delay: {delay_ns:.6f} ns (analytic {expected_delay_ns:.6f} ns)")
    print(f"Path loss: {path_loss_db:.6f} dB (analytic {expected_loss_db:.6f} dB)")
    if not math.isclose(delay_ns, expected_delay_ns, rel_tol=0, abs_tol=0.05):
        raise RuntimeError("Propagation delay differs from the analytic value by more than 0.05 ns")
    if not math.isclose(path_loss_db, expected_loss_db, rel_tol=0, abs_tol=0.05):
        raise RuntimeError("Path loss differs from the analytic value by more than 0.05 dB")
    print("PASS")


if __name__ == "__main__":
    main()
