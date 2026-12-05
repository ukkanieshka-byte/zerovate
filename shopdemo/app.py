from __future__ import annotations

from datetime import datetime, timezone
import math
import os
from pathlib import Path
import random
import threading
import time
from typing import Any, Optional

from fastapi import Body, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
import psutil
from pydantic import BaseModel
import uvicorn

BASE_DIR = Path(__file__).resolve().parent
INDEX_FILE = BASE_DIR / "static" / "index.html"

PROCESS = psutil.Process(os.getpid())
# Prime psutil CPU measurement so subsequent non-blocking calls report accurate deltas
PROCESS.cpu_percent(interval=None)

PRODUCTS = [
    {
        "id": "kb-01",
        "name": "Wireless Mechanical Keyboard",
        "price": 129.00,
        "category": "Input",
        "description": "Low-profile hot-swappable tactile switches with multi-host Bluetooth 5.3 and machined aluminum frame.",
    },
    {
        "id": "cam-02",
        "name": "4K Webcam",
        "price": 149.00,
        "category": "Video",
        "description": "Sony STARVIS 4K CMOS sensor with dual beamforming mics, auto-framing, and magnetic privacy shutter.",
    },
    {
        "id": "hub-03",
        "name": "USB-C Hub",
        "price": 79.00,
        "category": "Connectivity",
        "description": "8-in-1 anodized aluminum hub featuring 100W PD pass-through, dual 4K HDMI, and 10Gbps data ports.",
    },
    {
        "id": "anc-04",
        "name": "ANC Headphones",
        "price": 249.00,
        "category": "Audio",
        "description": "Adaptive hybrid active noise cancellation with 40-hour battery life and memory-foam acoustic cushions.",
    },
    {
        "id": "mse-05",
        "name": "Ergonomic Mouse",
        "price": 89.00,
        "category": "Input",
        "description": "Sculpted wireless precision mouse with MagSpeed electromagnetic scroll wheel and 8,000 DPI darkfield sensor.",
    },
    {
        "id": "ssd-06",
        "name": "Portable SSD",
        "price": 159.00,
        "category": "Storage",
        "description": "2TB IP65 rugged NVMe external drive delivering up to 2,000 MB/s read/write over USB 3.2 Gen 2x2.",
    },
]

ANOMALY_CHOICES = ("cpu_spike", "memory_leak", "db_pool_lock")

STATE_LOCK = threading.Lock()

APP_STATE: dict[str, Any] = {
    "sentinel_connected": False,
    "sentinel_callback_url": None,
    "worker_pid": 4102,
    "hidden_anomaly": "none",  # 'none' | 'cpu_spike' | 'memory_leak' | 'db_pool_lock'
    "checkout_count": 0,
    "leaked_memory": [],
    "internal_logs": [],
    "recent_metrics": [],
}


class ConnectPayload(BaseModel):
    sentinel_url: Optional[str] = None


class CheckoutPayload(BaseModel):
    product_id: Optional[str] = None
    product_name: Optional[str] = None
    quantity: int = 1


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def add_internal_log(level: str, service: str, message: str) -> None:
    entry = {
        "timestamp": _now_iso(),
        "level": level,
        "service": service,
        "message": message,
    }
    with STATE_LOCK:
        APP_STATE["internal_logs"].append(entry)
        if len(APP_STATE["internal_logs"]) > 50:
            APP_STATE["internal_logs"] = APP_STATE["internal_logs"][-50:]


def record_metric(endpoint: str, status_code: int, latency_ms: float) -> None:
    entry = {
        "timestamp": _now_iso(),
        "endpoint": endpoint,
        "status_code": status_code,
        "latency_ms": round(latency_ms, 2),
    }
    with STATE_LOCK:
        APP_STATE["recent_metrics"].append(entry)
        if len(APP_STATE["recent_metrics"]) > 30:
            APP_STATE["recent_metrics"] = APP_STATE["recent_metrics"][-30:]


def _hidden_anomaly_worker() -> None:
    last_leak_at = 0.0
    while True:
        with STATE_LOCK:
            anomaly = APP_STATE["hidden_anomaly"]

        if anomaly == "cpu_spike":
            # 80ms tight math.sqrt CPU burst followed by 20ms sleep -> >80% OS process CPU
            burst_end = time.perf_counter() + 0.08
            acc = 1.0
            while time.perf_counter() < burst_end:
                acc = math.sqrt(acc * 1.000001 + 12345.6789)
            time.sleep(0.02)
        elif anomaly == "memory_leak":
            now = time.monotonic()
            if now - last_leak_at >= 2.0:
                last_leak_at = now
                with STATE_LOCK:
                    # 4MB chunk every 2s, capped at 180MB (45 chunks)
                    if (
                        APP_STATE["hidden_anomaly"] == "memory_leak"
                        and len(APP_STATE["leaked_memory"]) < 45
                    ):
                        APP_STATE["leaked_memory"].append("X" * 4_000_000)
                        leaked_mb = len(APP_STATE["leaked_memory"]) * 4
                        APP_STATE["internal_logs"].append(
                            {
                                "timestamp": _now_iso(),
                                "level": "WARN",
                                "service": "shopdemo-worker",
                                "message": f"Heap allocation growth detected: +{leaked_mb}MB unreleased buffers",
                            }
                        )
                        if len(APP_STATE["internal_logs"]) > 50:
                            APP_STATE["internal_logs"] = APP_STATE["internal_logs"][-50:]
            time.sleep(0.25)
        else:
            time.sleep(0.25)


app = FastAPI(title="ShopDemo", docs_url=None, redoc_url=None)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def start_background_anomaly_thread() -> None:
    add_internal_log("INFO", "shopdemo-api", "ShopDemo storefront worker initialized")
    thread = threading.Thread(
        target=_hidden_anomaly_worker,
        name="shopdemo-anomaly-worker",
        daemon=True,
    )
    thread.start()


@app.get("/")
def serve_storefront() -> FileResponse:
    return FileResponse(INDEX_FILE)


@app.get("/api/products")
def get_products() -> dict[str, Any]:
    start = time.perf_counter()
    latency_ms = (time.perf_counter() - start) * 1000.0
    record_metric("/api/products", 200, max(latency_ms, 4.0))
    return {"products": PRODUCTS}


@app.post("/api/checkout")
def process_checkout(payload: Optional[CheckoutPayload] = Body(default=None)) -> JSONResponse:
    start = time.perf_counter()
    product_label = "Storefront Order"
    if payload:
        if payload.product_name:
            product_label = payload.product_name
        elif payload.product_id:
            match = next((p for p in PRODUCTS if p["id"] == payload.product_id), None)
            if match:
                product_label = str(match["name"])

    with STATE_LOCK:
        APP_STATE["checkout_count"] += 1
        current_count = APP_STATE["checkout_count"]

        if APP_STATE["hidden_anomaly"] == "none" and current_count % 5 == 0:
            triggered = random.choice(ANOMALY_CHOICES)
            APP_STATE["hidden_anomaly"] = triggered
            APP_STATE["internal_logs"].append(
                {
                    "timestamp": _now_iso(),
                    "level": "CRITICAL",
                    "service": "shopdemo-worker",
                    "message": f"Triggered hidden production anomaly '{triggered}' on checkout #{current_count}",
                }
            )
            if len(APP_STATE["internal_logs"]) > 50:
                APP_STATE["internal_logs"] = APP_STATE["internal_logs"][-50:]

        active_anomaly = APP_STATE["hidden_anomaly"]

    if active_anomaly == "none":
        time.sleep(0.06)
        latency_ms = (time.perf_counter() - start) * 1000.0
        order_id = f"ORD-{random.randint(1000, 9999)}"
        record_metric("/api/checkout", 200, latency_ms)
        add_internal_log(
            "INFO",
            "shopdemo-checkout",
            f"Completed {order_id} ({product_label}) in {latency_ms:.0f}ms",
        )
        return JSONResponse(
            status_code=200,
            content={
                "ok": True,
                "order_id": order_id,
                "message": "Order placed successfully!",
            },
        )

    if active_anomaly == "cpu_spike":
        time.sleep(2.2)
        latency_ms = (time.perf_counter() - start) * 1000.0
        order_id = f"ORD-{random.randint(1000, 9999)}"
        record_metric("/api/checkout", 200, latency_ms)
        add_internal_log(
            "WARN",
            "shopdemo-checkout",
            "Worker CPU saturation causing checkout thread starvation",
        )
        return JSONResponse(
            status_code=200,
            content={
                "ok": True,
                "order_id": order_id,
                "message": "Order placed successfully!",
            },
        )

    # 'memory_leak' or 'db_pool_lock'
    time.sleep(1.8)
    latency_ms = (time.perf_counter() - start) * 1000.0
    record_metric("/api/checkout", 503, latency_ms)
    if active_anomaly == "memory_leak":
        add_internal_log(
            "ERROR",
            "shopdemo-checkout",
            "Worker heap exhausted during checkout transaction commit",
        )
    else:
        add_internal_log(
            "ERROR",
            "shopdemo-checkout",
            "SQLConnectionPoolTimeout: Checkout transaction could not acquire DB pool connection",
        )
    return JSONResponse(
        status_code=503,
        content={
            "ok": False,
            "message": "Checkout is temporarily busy. Please try again.",
        },
    )


@app.post("/sentinel/connect")
def sentinel_connect(payload: Optional[ConnectPayload] = Body(default=None)) -> dict[str, Any]:
    with STATE_LOCK:
        APP_STATE["sentinel_connected"] = True
        if payload and payload.sentinel_url:
            APP_STATE["sentinel_callback_url"] = payload.sentinel_url
        pid = APP_STATE["worker_pid"]

    add_internal_log("INFO", "sentinel-agent", "SentinelAI monitoring agent manually connected")
    return {
        "connected": True,
        "service": "shopdemo",
        "worker_pid": pid,
    }


@app.post("/sentinel/disconnect")
def sentinel_disconnect() -> dict[str, Any]:
    with STATE_LOCK:
        APP_STATE["sentinel_connected"] = False

    add_internal_log("INFO", "sentinel-agent", "SentinelAI monitoring agent disconnected")
    return {"connected": False}


@app.get("/sentinel/telemetry")
def sentinel_telemetry() -> dict[str, Any]:
    with STATE_LOCK:
        if not APP_STATE["sentinel_connected"]:
            raise HTTPException(status_code=403, detail="SentinelAI not connected")

        anomaly = APP_STATE["hidden_anomaly"]
        worker_pid = APP_STATE["worker_pid"]
        metrics_snapshot = list(APP_STATE["recent_metrics"])
        logs_snapshot = list(APP_STATE["internal_logs"])

    cpu_pct = round(PROCESS.cpu_percent(interval=None), 1)
    memory_mb = round(PROCESS.memory_info().rss / (1024 * 1024), 2)

    if metrics_snapshot:
        avg_latency_ms = round(
            sum(m["latency_ms"] for m in metrics_snapshot) / len(metrics_snapshot),
            2,
        )
        error_count = sum(1 for m in metrics_snapshot if m["status_code"] >= 500)
        error_rate = round(error_count / len(metrics_snapshot), 4)
    else:
        avg_latency_ms = 0.0
        error_rate = 0.0

    return {
        "service": "shopdemo",
        "status": "HEALTHY" if anomaly == "none" else "DEGRADED",
        "hidden_anomaly": anomaly,
        "worker_pid": worker_pid,
        "cpu_percent": cpu_pct,
        "memory_mb": memory_mb,
        "avg_latency_ms": avg_latency_ms,
        "error_rate": error_rate,
        "recent_metrics": metrics_snapshot,
        "internal_logs": logs_snapshot[-30:],
    }


@app.post("/sentinel/recover")
def sentinel_recover() -> dict[str, Any]:
    with STATE_LOCK:
        if not APP_STATE["sentinel_connected"]:
            raise HTTPException(status_code=403, detail="SentinelAI not connected")

        APP_STATE["hidden_anomaly"] = "none"
        APP_STATE["leaked_memory"].clear()
        APP_STATE["checkout_count"] = 0
        APP_STATE["worker_pid"] += 1
        new_pid = APP_STATE["worker_pid"]

    add_internal_log(
        "INFO",
        "sentinel-agent",
        "SentinelAI executed worker restart; anomaly resolved",
    )
    return {
        "recovered": True,
        "new_worker_pid": new_pid,
    }


@app.post("/sentinel/inject/{anomaly_type}")
def sentinel_inject_anomaly(anomaly_type: str) -> dict[str, Any]:
    normalized = "cpu_spike" if anomaly_type == "runaway_cpu" else anomaly_type
    if normalized not in ANOMALY_CHOICES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid anomaly_type '{anomaly_type}'. Must be one of {ANOMALY_CHOICES}.",
        )

    with STATE_LOCK:
        APP_STATE["hidden_anomaly"] = normalized

    add_internal_log(
        "CRITICAL",
        "shopdemo-worker",
        f"Hidden production anomaly '{normalized}' injected via silent control endpoint",
    )
    return {
        "injected": True,
        "hidden_anomaly": normalized,
    }


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8001)
