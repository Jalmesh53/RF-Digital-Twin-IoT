"""Single-process RF telemetry collector. Run with uvicorn backend.main:app."""
import csv
import json
import os
import socket
import struct
import time
from collections import Counter, OrderedDict, deque
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from ipaddress import IPv4Address
from pathlib import Path
from queue import Full, Queue
from threading import Event, Lock, Thread
from typing import Annotated
from tempfile import SpooledTemporaryFile
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, model_validator

from backend.simulation_api import router as simulation_router
from backend.validation_api import router as validation_router

PROBE = struct.Struct("!4sII")
FILE = Path(__file__).resolve().parents[1] / "data" / "measured.csv"
Device = Annotated[str, Field(pattern=r"^[0-9a-f]{12}$")]
UInt = Annotated[int, Field(ge=0, le=2**32 - 1)]
Limit = Annotated[int, Query(ge=1, le=1000)]
Identifier = Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$")]


class Radio(BaseModel):
    model_config = ConfigDict(extra="forbid")
    device: Device
    boot: UInt
    uptime_ms: int = Field(ge=0, le=(2**63 - 1) // 1000)
    free_heap_bytes: UInt
    connected: bool
    reconnects: UInt
    probe_errors: UInt
    rssi_dbm: int | None = Field(ge=-128, le=127)
    channel: int | None = Field(ge=1, le=14)
    frequency_mhz: int | None
    seq: UInt | None
    window_count: int = Field(ge=0, le=20)
    lost: int = Field(ge=0, le=20)


class Packet(Radio):
    model_config = ConfigDict(strict=True)
    type: str
    v: int
    rtt_us: int | None = Field(ge=0, lt=10_000_000)
    jitter_us: int | None = Field(ge=0, lt=10_000_000)
    loss_pct: int | None

    @model_validator(mode="after")
    def contract(self):
        if self.type != "telemetry" or self.v != 1:
            raise ValueError("Unsupported message")
        n, good = self.window_count, self.window_count - self.lost
        ch = self.channel
        freq = None if ch is None else (2484 if ch == 14 else 2407 + 5 * ch)
        if self.frequency_mhz != freq or (self.rssi_dbm is None) != (ch is None):
            raise ValueError("Inconsistent radio sample")
        if not self.connected and (ch is not None or n):
            raise ValueError("Offline snapshot must have empty measurements")
        if good < 0 or (self.seq is None) != (n == 0):
            raise ValueError("Invalid window")
        if (self.rtt_us is not None and not good) or (self.rtt_us is None and n and not self.lost):
            raise ValueError("Invalid latest RTT")
        if (self.jitter_us is not None) != (good >= 2):
            raise ValueError("Invalid jitter")
        if self.loss_pct != ((100 * self.lost + n // 2) // n if n else None):
            raise ValueError("Invalid rounded loss")
        return self


class Position(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    position_id: Identifier
    x_m: FiniteFloat
    y_m: FiniteFloat
    z_m: FiniteFloat
    orientation_deg: FiniteFloat | None = Field(default=None, ge=0, lt=360)


class Session(BaseModel):
    session_id: str | None = None
    position: Position | None = None


class Sample(Radio):
    received_utc: datetime
    session_id: str | None
    position_id: Identifier | None = None
    x_m: FiniteFloat | None = None
    y_m: FiniteFloat | None = None
    z_m: FiniteFloat | None = None
    orientation_deg: FiniteFloat | None = None
    rtt_ms: float | None
    jitter_ms: float | None
    loss_pct: float | None


class Status(Sample):
    reachable: bool


def unique_fields(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Repeated key")
    return result


def milliseconds(us):
    return None if us is None else us / 1000


COLUMNS = list(Sample.model_fields)


class Collector:
    def __init__(self, path, host, port, timeout):
        self.path = path
        self.address = (str(IPv4Address(host)), port)
        if not 0 < timeout < float("inf") or not 0 <= port <= 65535:
            raise ValueError("Invalid timeout or port")
        self.timeout = timeout
        self.lock, self.disk = Lock(), Lock()
        self.session = Session()
        self.counts = Counter(invalid=0, duplicates=0, out_of_order=0, storage_errors=0,
                              probes=0, accepted=0, saved=0, dropped=0, socket_errors=0)
        self.history = deque(maxlen=1000)
        self.latest = OrderedDict()
        self.inbox = Queue(maxsize=1024)
        self.running = False

    def count(self, name):
        with self.lock:
            self.counts[name] += 1

    @asynccontextmanager
    async def lifespan(self, app):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.bind(self.address)
            sock.settimeout(0.1)
            self.address = sock.getsockname()
            self.running = True
            self.worker = Thread(target=self.consume)
            self.listener = Thread(target=self.listen, args=(sock,))
            self.worker.start()
            self.listener.start()
            try:
                yield
            finally:
                self.running = False
                self.listener.join()
                self.inbox.put(None)
                self.worker.join()

    def listen(self, sock):
        while self.running:
            try:
                data, addr = sock.recvfrom(65535)
                if len(data) == PROBE.size and PROBE.unpack(data)[0] == b"RFP1":
                    sock.sendto(data, addr)
                    self.count("probes")
                elif len(data) <= 639 and data.startswith(b"{") and data.endswith(b"}"):
                    with self.lock:
                        self.inbox.put_nowait((data, datetime.now(UTC), time.monotonic(), self.session))
                else:
                    self.count("invalid")
            except TimeoutError:
                continue
            except Full:
                self.count("dropped")
            except OSError:
                self.count("socket_errors")

    def consume(self):
        while (item := self.inbox.get()) is not None:
            if isinstance(item, Event):
                item.set()  # Session stop barrier after all preceding writes.
                continue
            data, received, tick, session = item
            try:
                packet = Packet.model_validate(json.loads(data.decode(), object_pairs_hook=unique_fields))
                values = packet.model_dump(include=set(Radio.model_fields))
                sample = Sample(**values, received_utc=received, session_id=session.session_id,
                                **(session.position.model_dump() if session.position else {}),
                                rtt_ms=milliseconds(packet.rtt_us), jitter_ms=milliseconds(packet.jitter_us),
                                loss_pct=100 * packet.lost / packet.window_count if packet.window_count else None)
            except (ValueError, RecursionError):
                self.count("invalid")
                continue
            if self.accept(sample, tick) and sample.session_id:
                try:
                    self.append(sample)
                except (OSError, ValueError, csv.Error):
                    self.count("storage_errors")
                else:
                    self.count("saved")

    def accept(self, row, tick):
        with self.lock:
            # Retire previous boot IDs so delayed packets cannot undo a restart.
            boots = deque(maxlen=8)
            if row.device in self.latest:
                last, _, boots = self.latest[row.device]
                if row.boot in boots or (last.boot == row.boot and row.uptime_ms < last.uptime_ms):
                    self.counts["out_of_order"] += 1
                    return False
                if last.boot == row.boot and row.uptime_ms == last.uptime_ms:
                    self.counts["duplicates"] += 1
                    return False
                if last.boot != row.boot:
                    boots.append(last.boot)
            self.latest[row.device] = row, tick, boots
            self.latest.move_to_end(row.device)
            if len(self.latest) > 256:
                self.latest.popitem(last=False)
            self.history.append(row)
            self.counts["accepted"] += 1
            return True

    def append(self, row):
        with self.disk:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self.path.open("a+", newline="", encoding="utf-8") as f:
                f.seek(0)
                header = next(csv.reader(f), None)
                if header is not None and header != COLUMNS:
                    raise ValueError("Incompatible CSV")
                f.seek(0, 2)
                writer = csv.DictWriter(f, COLUMNS)
                if header is None:
                    writer.writeheader()
                writer.writerow(row.model_dump(mode="json"))

    def rows(self, device):
        # Snapshot the byte boundary. Later appends cannot change this prefix.
        with self.disk:
            if not self.path.exists():
                return
            size = self.path.stat().st_size
        with self.path.open("rb") as f:
            def lines():
                while f.tell() < size:
                    line = f.readline()
                    if not line:
                        break
                    yield line.decode("utf-8")
            reader = csv.DictReader(lines())
            if size and reader.fieldnames != COLUMNS:
                raise ValueError("Incompatible CSV")
            for row in reader:
                if not device or row["device"] == device:
                    yield Sample.model_validate({k: None if v == "" else v for k, v in row.items()})


def create_app(path=FILE, host="0.0.0.0", port=5005, timeout=5.0):
    service = Collector(path, host, port, timeout)
    api = FastAPI(title="RF telemetry", lifespan=service.lifespan)
    api.include_router(simulation_router(path.parent))
    api.include_router(validation_router(path))
    api.state.collector = service
    api.add_middleware(CORSMiddleware,
                       allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                       expose_headers=["X-Simulation-Run-ID"], allow_methods=["GET", "POST"], allow_headers=["Content-Type"])

    @api.get("/api/health")
    def health() -> dict[str, int | bool]:
        with service.lock:
            return dict(service.counts, running=service.listener.is_alive() and service.worker.is_alive(),
                        udp_port=service.address[1], queued=service.inbox.qsize())

    @api.get("/api/devices")
    def devices(device: Device | None = None) -> list[Status]:
        with service.lock:
            now = time.monotonic()
            return [Status(**row.model_dump(), reachable=now - tick < service.timeout)
                    for row, tick, _ in reversed(service.latest.values())
                    if not device or row.device == device]

    @api.get("/api/telemetry/latest")
    def latest(device: Device | None = None) -> Status:
        results = devices(device)
        if not results:
            raise HTTPException(404, "No live sample")
        return results[0]

    @api.get("/api/telemetry/history")
    def history(device: Device | None = None, limit: Limit = 100) -> list[Sample]:
        with service.lock:
            return [r for r in service.history if not device or r.device == device][-limit:]

    def stored(device):
        try:
            yield from service.rows(device)
        except (OSError, ValueError, csv.Error) as exc:
            service.count("storage_errors")
            raise HTTPException(503, "Cannot read measurement CSV") from exc

    @api.get("/api/measurements")
    def measurements(device: Device | None = None, limit: Limit = 100) -> list[Sample]:
        return list(deque(stored(device), maxlen=limit))

    @api.get("/api/measurements/export", response_class=StreamingResponse,
             responses={200: {"content": {"text/csv": {}}}})
    def export(device: Device | None = None):
        # Validate the snapshot before sending HTTP 200. Spill large exports to disk.
        tmp = SpooledTemporaryFile(max_size=1024 * 1024, mode="w+", newline="", encoding="utf-8")
        try:
            writer = csv.DictWriter(tmp, COLUMNS)
            writer.writeheader()
            for row in stored(device):
                writer.writerow(row.model_dump(mode="json"))
            tmp.seek(0)
        except Exception:
            tmp.close()
            raise

        def chunks():
            with tmp:
                while chunk := tmp.read(65536):
                    yield chunk

        return StreamingResponse(chunks(), media_type="text/csv",
                                 headers={"Content-Disposition": 'attachment; filename="measured.csv"'})

    @api.get("/api/session")
    def current() -> Session:
        with service.lock:
            return service.session

    @api.post("/api/session/start", status_code=201)
    def start() -> Session:
        with service.lock:
            if service.session.session_id:
                raise HTTPException(409, "Session already active")
            service.session = Session(session_id=uuid4().hex)
            return service.session

    @api.post("/api/session/stop")
    def stop() -> Session:
        with service.lock:
            if not service.session.session_id:
                raise HTTPException(409, "No active session")
            drained = Event()
            try:
                service.inbox.put_nowait(drained)
            except Full:
                raise HTTPException(503, "Queue full, session still active")
            stopped = service.session = Session()
        if not drained.wait(10):
            raise HTTPException(503, "Session stopped, writes still pending")
        return stopped

    @api.post("/api/position")
    def position(body: Position) -> Session:
        with service.lock:
            if not service.session.session_id:
                raise HTTPException(409, "Start a session first")
            service.session = Session(session_id=service.session.session_id, position=body)
            return service.session

    return api


app = create_app(host=os.getenv("RF_UDP_HOST", "0.0.0.0"),
                 port=int(os.getenv("RF_UDP_PORT", "5005")),
                 timeout=float(os.getenv("RF_TIMEOUT_S", "5")))
