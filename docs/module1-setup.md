# Module 1. Environment Setup & Feasibility

Run these PowerShell commands from the project root. [PROGRESS.md](../PROGRESS.md) records the results from this laptop.

## Sionna RT

Use the existing environment for verification. Only on a fresh checkout without an environment, provision it first with these commands.

```powershell
py -3.13 -m venv .venv
& .\.venv\Scripts\python.exe -m pip --isolated --disable-pip-version-check --no-cache-dir install --only-binary=:all: --index-url https://pypi.org/simple -r simulation\requirements-windows-py313.txt
```

Use the standalone package for radio propagation. Sionna RT 2.2.1 depends on Mitsuba 3.9.1 and Dr.Jit 1.5.0. The Windows lock records the dependency set installed under 64-bit Python 3.13.7. [NVIDIA installation guide](https://nvlabs.github.io/sionna/installation.html) · [Sionna RT package metadata](https://github.com/NVlabs/sionna-rt/blob/v2.2.1/pyproject.toml)

```powershell
$python = '.\.venv\Scripts\python.exe'
& $python -m pip check
nvidia-smi
$env:OPTIX_CACHE_PATH = Join-Path (Get-Location).Path '.tools\optix-cache'
& $python simulation\smoke_test.py --backend cuda
```

The smoke test requests one backend per process. It solves one 5 m line-of-sight link at 2.4 GHz with co-polarized isotropic antennas in an empty scene. It compares absolute propagation delay with distance divided by the speed of light and channel amplitude with the Friis free-space loss. Each comparison must be within 0.05 ns or 0.05 dB, respectively. Indoor geometry, reflected paths, and coverage-map memory usage are Module 4 validation items. [NVIDIA PathSolver tutorial](https://nvlabs.github.io/sionna/rt/tutorials/Introduction.html)

## ESP-IDF

Use the classic `esp32` target for the AI-Thinker ESP32-CAM. The SDK and tools are workspace-local under `.tools`. ESP-IDF uses a separate toolchain Python environment bootstrapped by the installed Python 3.11. [ESP-IDF v5.5.6 release](https://github.com/espressif/esp-idf/releases/tag/v5.5.6) · [Espressif install paths and tool download documentation](https://docs.espressif.com/projects/esp-idf/en/v5.5.6/esp32/api-guides/tools/idf-tools.html)

```powershell
New-Item -ItemType Directory -Force .tools, .tools\temp | Out-Null
$toolRoot = (Resolve-Path .tools).Path
$env:TEMP = Join-Path $toolRoot 'temp'
$env:TMP = $env:TEMP
$env:IDF_TOOLS_PATH = Join-Path $toolRoot 'idf-tools'
$env:CCACHE_DIR = Join-Path $toolRoot 'ccache'
$env:IDF_GITHUB_ASSETS = 'dl.espressif.com/github_assets'
$env:PIP_NO_CACHE_DIR = '1'
$env:PIP_INDEX_URL = 'https://pypi.org/simple'
$pythonDir = Split-Path (py -3.11 -c "import sys; print(sys.executable)")
$env:Path = "$pythonDir;$env:Path"
```

To install from a fresh workspace, download the Espressif release archive with bundled submodules and run its installer from the SDK directory.

```powershell
$sdk = Join-Path $toolRoot 'esp-idf-v5.5.6'
$archive = Join-Path $toolRoot 'esp-idf-v5.5.6.zip'
curl.exe --fail --location --output $archive https://dl.espressif.com/github_assets/espressif/esp-idf/releases/download/v5.5.6/esp-idf-v5.5.6.zip
if ($LASTEXITCODE -ne 0) { throw 'ESP-IDF download failed' }
tar.exe -xf $archive -C $toolRoot
if ($LASTEXITCODE -ne 0) {
    # Materialize the release archive's Unix links as regular files on Windows.
@'
from pathlib import Path
import stat
import sys
from zipfile import ZipFile

root = Path(sys.argv[2]).resolve()
sdk = root / "esp-idf-v5.5.6"
with ZipFile(sys.argv[1]) as archive:
    missing = [item for item in archive.infolist() if not (root / item.filename).exists()]
    for item in missing:
        if not stat.S_ISLNK(item.external_attr >> 16):
            raise RuntimeError(f"Missing ordinary archive entry: {item.filename}")
        dest = root / item.filename
        target = (dest.parent / archive.read(item).decode()).resolve()
        if not dest.resolve().is_relative_to(sdk) or not target.is_relative_to(sdk):
            raise RuntimeError(f"Link points outside the SDK: {dest}")
        dest.write_bytes(target.read_bytes())
'@ | py -3.11 - $archive $toolRoot
    if ($LASTEXITCODE -ne 0) { throw 'ESP-IDF archive extraction failed' }
}
Push-Location $sdk
cmd.exe /d /c install.bat esp32
$installResult = $LASTEXITCODE
Pop-Location
if ($installResult -ne 0) { throw 'ESP-IDF tools installation failed' }
```

On the existing installation, skip the archive and installer block. Verify the toolchain by building Espressif's stock example. Run export and build in the same child command prompt so the environment applies to both.

```powershell
if (-not (Test-Path .tools\idf-hello)) {
    Copy-Item .tools\esp-idf-v5.5.6\examples\get-started\hello_world .tools\idf-hello -Recurse
}
cmd.exe /d /c 'call .tools\esp-idf-v5.5.6\export.bat && idf.py --version && idf.py -C .tools\idf-hello -DIDF_TARGET=esp32 build'
```

Check the compiled application's image header and integrity locally.

```powershell
$idfPython = '.\.tools\idf-tools\python_env\idf5.5_py3.11_env\Scripts\python.exe'
& $idfPython -m esptool --chip esp32 image_info --version 2 .tools\idf-hello\build\hello_world.bin
```

## Physical ESP32-CAM communication

Use a compatible programmer or a USB-UART adapter with 3.3 V logic, common ground, TX to U0R and RX to U0T. Provide suitable board power. Close serial monitors. Compare port lists before and after connecting the adapter to identify the correct port.

```powershell
$idfPython = '.\.tools\idf-tools\python_env\idf5.5_py3.11_env\Scripts\python.exe'
& $idfPython -m serial.tools.list_ports -v
```

Hold GPIO0 low during reset to enter the [ESP32 ROM downloader](https://docs.espressif.com/projects/esptool/en/latest/esp32/advanced-topics/boot-mode-selection.html). Run in the same PowerShell session.

```powershell
$port = Read-Host 'Enter the board port (for example COM5)'
if ($port -notin [System.IO.Ports.SerialPort]::GetPortNames()) { throw 'Port unavailable' }
& $idfPython -m esptool --chip esp32 --port $port --baud 115200 --before no_reset --after no_reset --no-stub read_mac
if ($LASTEXITCODE -ne 0) { throw 'ESP32 communication failed' }
```

Record the port, ESP32 identification and successful MAC read. Port discovery alone verifies only the adapter. This check leaves flash intact. Release GPIO0 and reset for normal boot.

## Historical LLVM results and platform alternatives

Use native Windows CUDA for simulation on this laptop. Dr.Jit reports CPU backend availability separately from whether a simulation can compile and run. Dr.Jit 1.5 requires a compatible LLVM runtime for that backend. [Dr.Jit backend requirements](https://drjit.readthedocs.io/en/latest/what.html#backends)

The local LLVM probes used Micromamba 2.10.0 with `libllvm-c20=20.1.8` and `libllvm-c22=22.1.8` from conda-forge in separate prefixes. Both reached the JIT linker and failed during RF execution. [Micromamba installation](https://mamba.readthedocs.io/en/stable/installation/micromamba-installation.html) · [LLVM 20 package](https://anaconda.org/conda-forge/libllvm-c20) · [LLVM 22 package](https://anaconda.org/conda-forge/libllvm-c22)

Ubuntu with an appropriate LLVM runtime is a CPU fallback if native Windows becomes unusable. WSL 2 with Ubuntu would require Windows feature and distro installation. NVIDIA documents CUDA compute under WSL, and Mitsuba documents an unsupported OptiX workaround for WSL. A native Linux NVIDIA environment is another option for GPU ray tracing. The Windows simulation passed without any of these changes. [Microsoft WSL installation](https://learn.microsoft.com/en-us/windows/wsl/install) · [NVIDIA CUDA on WSL](https://docs.nvidia.com/cuda/wsl-user-guide/) · [Mitsuba WSL 2 notes](https://mitsuba.readthedocs.io/en/stable/src/optix_setup.html)
