"""FastAPI service integrating YOLO Pose, ByteTrack, fall detection, and Firestore."""

from __future__ import annotations

from contextlib import asynccontextmanager
import os
from pathlib import Path
import re
import time
from typing import Any, Optional
import uuid

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from firestore_store import FirestoreMonitorStore
from monitoring_pipeline import CameraDefinition, MonitoringManager

BASE_DIR = Path(__file__).resolve().parent
UPLOAD_DIR = BASE_DIR / "uploads"
SAMPLE_VIDEO_DEFAULT = BASE_DIR / "dataset" / "ur_fall_rgb" / "fall-04-cam0.mp4"


class CameraPayload(BaseModel):
    cameraId: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=120)
    wardId: str = ""
    wardName: str = "General Medical Ward A"
    sourceType: str = "webcam"  # webcam | usb | rtsp | video
    sourceValue: str = "0"
    flipHorizontal: bool = False
    loopVideo: bool = True
    demoSignLabel: str = ""
    enabled: bool = True
    autoStart: bool = False


class DemoStartPayload(BaseModel):
    cameraId: str = "CAM-DEMO-01"
    mode: str = "sample_video"  # sample_video | webcam
    webcamIndex: int = 0
    sampleVideo: str = "dataset/ur_fall_rgb/fall-04-cam0.mp4"
    bedNumber: str = "BED-101"
    wardName: str = "General Medical Ward A"
    renderPaperSignOnVideo: bool = True
    flipHorizontal: bool = False


class AlertActionPayload(BaseModel):
    actor: str = "Nurse"
    notes: str = ""
    verifiedBedNumber: Optional[str] = None


class NexcareSyncPayload(BaseModel):
    wards: list[dict[str, Any]] = Field(default_factory=list)
    beds: list[dict[str, Any]] = Field(default_factory=list)
    zones: Optional[list[dict[str, Any]]] = None
    nurseAssignments: list[dict[str, Any]] = Field(default_factory=list)


_manager: Optional[MonitoringManager] = None


def get_manager() -> MonitoringManager:
    global _manager
    if _manager is None:
        nexcare_url = os.environ.get("NEXCARE_API_URL", "http://127.0.0.1:3000").strip() or None
        _manager = MonitoringManager(
            store=FirestoreMonitorStore(),
            nexcare_api_url=nexcare_url,
        )
    return _manager


@asynccontextmanager
async def lifespan(_app: FastAPI):
    manager = get_manager()
    try:
        manager.start_configured_cameras()
        yield
    finally:
        manager.shutdown()


app = FastAPI(
    title="NEXCARE AI Patient Fall Detection Service",
    version="1.0.0",
    lifespan=lifespan,
)

cors_origins_env = os.environ.get(
    "AI_CORS_ORIGINS",
    "http://127.0.0.1:3000,http://localhost:3000,http://127.0.0.1:5173,http://localhost:5173",
)
allowed_origins = [origin.strip() for origin in cors_origins_env.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health_check() -> dict[str, Any]:
    mgr = get_manager()
    cameras = mgr.list_camera_statuses()
    return {
        "status": "ok",
        "disclaimer": "Prototype AI monitoring assistant only. Requires human nurse verification; not a certified medical device.",
        "capabilities": {
            "yoloPose": mgr.pose_detector is not None,
            "yoloPoseError": mgr.pose_error,
            "tesseractOcr": False,
            "tesseractOcrError": None,
            "paddleOcr": False,
            "paddleOcrError": None,
            "bytetrack": bool(mgr.config.use_bytetrack),
            "firestore": mgr.store.status(),
        },
        "activeCameras": sum(1 for c in cameras if c.get("online")),
        "totalCameras": len(cameras),
    }


@app.get("/api/system/status")
def system_status() -> dict[str, Any]:
    mgr = get_manager()
    return {
        **health_check(),
        "cameras": mgr.list_camera_statuses(),
        "registeredBeds": mgr._registered_bed_numbers(),
        "zonesCount": len(mgr.store.get_zones()),
        "alertsCount": len(mgr.store.list_alerts()),
        "detectionSettings": mgr.config.to_dict(),
    }


# --- Cameras & Streams ---


@app.get("/api/cameras")
def list_cameras() -> dict[str, Any]:
    mgr = get_manager()
    return {"cameras": mgr.list_camera_statuses()}


@app.post("/api/cameras")
def upsert_camera(payload: CameraPayload) -> dict[str, Any]:
    mgr = get_manager()
    saved = mgr.upsert_camera(payload.model_dump())
    return {"camera": saved}


@app.delete("/api/cameras/{camera_id}")
def delete_camera(camera_id: str) -> dict[str, Any]:
    mgr = get_manager()
    mgr.stop_camera(camera_id)
    deleted = mgr.store.delete_camera(camera_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Camera '{camera_id}' not found")
    return {"deleted": True, "cameraId": camera_id}


@app.post("/api/cameras/{camera_id}/start")
def start_camera(camera_id: str) -> dict[str, Any]:
    mgr = get_manager()
    try:
        telemetry = mgr.start_camera(camera_id)
        return {"started": True, "telemetry": telemetry}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/cameras/{camera_id}/stop")
def stop_camera(camera_id: str) -> dict[str, Any]:
    mgr = get_manager()
    telemetry = mgr.stop_camera(camera_id)
    return {"stopped": True, "telemetry": telemetry}


@app.get("/api/cameras/{camera_id}/telemetry")
def get_camera_telemetry(camera_id: str) -> dict[str, Any]:
    mgr = get_manager()
    worker = mgr.get_worker(camera_id)
    if worker is not None:
        return worker.get_telemetry()
    cam = next((c for c in mgr.store.get_cameras() if c.get("cameraId") == camera_id), None)
    if not cam:
        raise HTTPException(status_code=404, detail=f"Camera '{camera_id}' not found")
    return {
        "camera": cam,
        "online": False,
        "running": False,
        "statusMessage": "Stopped",
        "recognizedBeds": [],
        "trackedPatients": [],
        "fps": 0.0,
    }


@app.get("/api/cameras/{camera_id}/snapshot")
def get_camera_snapshot(camera_id: str) -> Response:
    mgr = get_manager()
    worker = mgr.get_worker(camera_id)
    if worker is None:
        raise HTTPException(status_code=404, detail="Camera stream is not running.")
    jpg = worker.get_latest_jpeg()
    if not jpg:
        raise HTTPException(status_code=503, detail="Waiting for first video frame.")
    return Response(content=jpg, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@app.get("/api/cameras/{camera_id}/stream")
def stream_camera_mjpeg(camera_id: str) -> StreamingResponse:
    mgr = get_manager()
    worker = mgr.get_worker(camera_id)
    if worker is None:
        try:
            mgr.start_camera(camera_id)
            worker = mgr.get_worker(camera_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    def frame_generator():
        last_sent = b""
        idle_ticks = 0
        while worker is not None and (worker.running or idle_ticks < 20):
            jpg = worker.get_latest_jpeg()
            if jpg and jpg != last_sent:
                last_sent = jpg
                idle_ticks = 0
                yield (
                    b"--frame\r\n"
                    b"Content-Type: image/jpeg\r\n\r\n" + jpg + b"\r\n"
                )
            else:
                idle_ticks += 1
                time.sleep(0.01)

    return StreamingResponse(
        frame_generator(),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-store"},
    )


# --- Demonstration Mode & Test Video Upload ---


@app.get("/api/demo/sample-videos")
def list_sample_videos() -> dict[str, Any]:
    samples: list[dict[str, str]] = []
    for folder in (
        BASE_DIR / "videos",
        BASE_DIR / "dataset" / "ur_fall_rgb",
        BASE_DIR / "dataset" / "samples",
        UPLOAD_DIR,
    ):
        if not folder.exists():
            continue
        for file_path in sorted(folder.glob("*.mp4")):
            rel = str(file_path.relative_to(BASE_DIR)).replace("\\", "/")
            samples.append({"name": f"{folder.name}/{file_path.name}", "path": rel})
    return {"videos": samples}


@app.post("/api/demo/upload-video")
async def upload_demo_video(
    file: UploadFile = File(...),
    cameraId: str = Form("CAM-DEMO-01"),
    wardName: str = Form("General Medical Ward A"),
    demoSignLabel: str = Form("BED-101"),
    autoStart: bool = Form(True),
) -> dict[str, Any]:
    filename = Path(file.filename or "demo.mp4").name
    ext = Path(filename).suffix.lower()
    if ext not in (".mp4", ".avi", ".mov", ".mkv"):
        raise HTTPException(status_code=400, detail="Upload an .mp4, .avi, .mov, or .mkv test video.")

    safe_stem = re.sub(r"[^A-Za-z0-9_-]+", "_", Path(filename).stem)[:48] or "clip"
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    target_path = UPLOAD_DIR / f"{safe_stem}_{uuid.uuid4().hex[:6]}{ext}"

    total_bytes = 0
    max_bytes = 100 * 1024 * 1024
    with target_path.open("wb") as out_file:
        while True:
            chunk = await file.read(1024 * 1024)
            if not chunk:
                break
            total_bytes += len(chunk)
            if total_bytes > max_bytes:
                out_file.close()
                target_path.unlink(missing_ok=True)
                raise HTTPException(status_code=413, detail="Test video exceeds 100 MB limit.")
            out_file.write(chunk)

    mgr = get_manager()
    cam_def = CameraDefinition(
        camera_id=cameraId,
        name=f"Uploaded Test Video ({filename})",
        ward_name=wardName,
        source_type="video",
        source_value=str(target_path),
        loop_video=True,
    )
    mgr.upsert_camera(cam_def.to_dict())
    telemetry = mgr.start_camera(cameraId) if autoStart else None
    return {
        "uploaded": True,
        "videoPath": str(target_path),
        "camera": cam_def.to_dict(),
        "telemetry": telemetry,
    }


@app.post("/api/demo/start")
def start_demo_mode(payload: DemoStartPayload) -> dict[str, Any]:
    mgr = get_manager()
    if payload.mode == "webcam":
        cam_def = CameraDefinition(
            camera_id=payload.cameraId,
            name="Demo Webcam",
            ward_name=payload.wardName,
            source_type="webcam",
            source_value=str(payload.webcamIndex),
            flip_horizontal=payload.flipHorizontal,
            loop_video=True,
        )
    else:
        sample_path = (BASE_DIR / payload.sampleVideo).resolve()
        if not sample_path.exists():
            sample_path = SAMPLE_VIDEO_DEFAULT
        if not sample_path.exists():
            raise HTTPException(status_code=404, detail="Bundled sample test video not found.")
        cam_def = CameraDefinition(
            camera_id=payload.cameraId,
            name="Demo Test Video",
            ward_name=payload.wardName,
            source_type="video",
            source_value=str(sample_path),
            flip_horizontal=payload.flipHorizontal,
            loop_video=True,
        )

    mgr.upsert_camera(cam_def.to_dict())
    telemetry = mgr.start_camera(cam_def.camera_id)
    return {"started": True, "camera": cam_def.to_dict(), "telemetry": telemetry}


# --- Alerts & Verification ---


@app.get("/api/alerts")
def list_alerts(
    status: Optional[str] = None,
    cameraId: Optional[str] = None,
    ward: Optional[str] = None,
) -> dict[str, Any]:
    mgr = get_manager()
    alerts = mgr.store.list_alerts()
    if status:
        alerts = [a for a in alerts if str(a.get("status", "")).lower() == status.lower()]
    if cameraId:
        alerts = [a for a in alerts if a.get("cameraId") == cameraId]
    if ward:
        alerts = [a for a in alerts if ward.lower() in str(a.get("wardNumber", "")).lower()]
    return {"alerts": alerts}


@app.post("/api/alerts/{alert_id}/acknowledge")
def acknowledge_alert(alert_id: str, payload: AlertActionPayload) -> dict[str, Any]:
    mgr = get_manager()
    updated = mgr.store.update_alert_status(
        alert_id,
        status="Acknowledged",
        actor=payload.actor,
        notes=payload.notes,
        verified_bed_number=payload.verifiedBedNumber,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Alert not found")
    return {"alert": updated}


@app.post("/api/alerts/{alert_id}/verify")
def verify_fall_alert(alert_id: str, payload: AlertActionPayload) -> dict[str, Any]:
    mgr = get_manager()
    updated = mgr.store.update_alert_status(
        alert_id,
        status="Verified Fall",
        actor=payload.actor,
        notes=payload.notes or "Verified fall by nursing staff",
        verified_bed_number=payload.verifiedBedNumber,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Alert not found")
    return {"alert": updated}


@app.post("/api/alerts/{alert_id}/false-alarm")
def false_alarm_alert(alert_id: str, payload: AlertActionPayload) -> dict[str, Any]:
    mgr = get_manager()
    updated = mgr.store.update_alert_status(
        alert_id,
        status="False Alarm",
        actor=payload.actor,
        notes=payload.notes or "Marked as false alarm by nursing staff",
        verified_bed_number=payload.verifiedBedNumber,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Alert not found")
    return {"alert": updated}


@app.post("/api/alerts/{alert_id}/resolve")
def resolve_alert(alert_id: str, payload: AlertActionPayload) -> dict[str, Any]:
    mgr = get_manager()
    updated = mgr.store.update_alert_status(
        alert_id,
        status="Resolved",
        actor=payload.actor,
        notes=payload.notes or "Resolved by nursing staff",
        verified_bed_number=payload.verifiedBedNumber,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Alert not found")
    return {"alert": updated}


# --- Admin Configuration & NEXCARE Sync ---


@app.get("/api/config/wards")
def get_wards() -> dict[str, Any]:
    return {"wards": get_manager().store.get_wards()}


@app.put("/api/config/wards")
def put_wards(wards: list[dict[str, Any]]) -> dict[str, Any]:
    saved = get_manager().store.set_wards(wards)
    return {"wards": saved}


@app.get("/api/config/beds")
def get_beds() -> dict[str, Any]:
    return {"beds": get_manager().store.get_beds()}


@app.put("/api/config/beds")
def put_beds(beds: list[dict[str, Any]]) -> dict[str, Any]:
    mgr = get_manager()
    saved = mgr.store.set_beds(beds)
    mgr.refresh_workers()
    return {"beds": saved}


@app.get("/api/config/zones")
def get_zones() -> dict[str, Any]:
    return {"zones": get_manager().store.get_zones()}


@app.put("/api/config/zones")
def put_zones(zones: list[dict[str, Any]]) -> dict[str, Any]:
    mgr = get_manager()
    saved = mgr.store.set_zones(zones)
    mgr.refresh_workers()
    return {"zones": saved}


@app.get("/api/config/nurse-assignments")
def get_nurse_assignments() -> dict[str, Any]:
    return {"nurseAssignments": get_manager().store.get_nurse_assignments()}


@app.put("/api/config/nurse-assignments")
def put_nurse_assignments(assignments: list[dict[str, Any]]) -> dict[str, Any]:
    mgr = get_manager()
    saved = mgr.store.set_nurse_assignments(assignments)
    mgr.refresh_workers()
    return {"nurseAssignments": saved}


@app.get("/api/config/detection-settings")
def get_detection_settings() -> dict[str, Any]:
    return {"settings": get_manager().config.to_dict()}


@app.put("/api/config/detection-settings")
def put_detection_settings(updates: dict[str, Any]) -> dict[str, Any]:
    saved = get_manager().update_detection_settings(updates)
    return {"settings": saved}


@app.post("/api/sync/nexcare")
def sync_from_nexcare(payload: NexcareSyncPayload) -> dict[str, Any]:
    mgr = get_manager()
    if payload.wards:
        mgr.store.set_wards(payload.wards)
    if payload.beds:
        mgr.store.set_beds(payload.beds)
    if payload.zones is not None:
        mgr.store.set_zones(payload.zones)
    if payload.nurseAssignments:
        mgr.store.set_nurse_assignments(payload.nurseAssignments)
    mgr.refresh_workers()
    return {
        "synced": True,
        "registeredBeds": mgr._registered_bed_numbers(),
        "zonesCount": len(mgr.store.get_zones()),
    }
