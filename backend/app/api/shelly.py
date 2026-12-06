"""Modules Shelly du client : connexion de son compte Shelly Cloud, état en direct, marche / arrêt."""

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from app.auth import current_user
from app.services import shelly_cloud, user_store

router = APIRouter(prefix="/api/shelly", tags=["Shelly"])


class ShellyConnect(BaseModel):
    model_config = ConfigDict(extra="forbid")
    server: str = Field(min_length=4, max_length=120)
    auth_key: str = Field("", max_length=400)


class ShellyBaseline(BaseModel):
    model_config = ConfigDict(extra="forbid")
    channel: int = Field(0, ge=0, le=8)
    hours_per_day: float = Field(gt=0, le=24)
    price_per_kwh: float = Field(gt=0, le=20)
    power_w: float | None = Field(None, gt=0, le=10000)
    occ_start: float = Field(8, ge=0, le=24)
    occ_end: float = Field(18, ge=0, le=24)


class ShellySwitch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    channel: int = Field(0, ge=0, le=8)
    on: bool


def _summary(devices: list[dict]) -> dict:
    on = [d for d in devices if d.get("on")]
    power = sum(d.get("power_w") or 0 for d in devices)
    return {"devices": len(devices), "on": len(on), "online": sum(1 for d in devices if d.get("online")), "power_w": round(power, 1)}


@router.get("")
async def status(refresh: bool = Query(False), user: dict = Depends(current_user)):
    link = shelly_cloud.get_link(user["id"])
    if not link:
        return {"connected": False}
    devices = await run_in_threadpool(shelly_cloud.list_devices, user["id"], refresh)
    link = shelly_cloud.get_link(user["id"]) or link
    return {"connected": True, "server": link["server"],
            "connected_at": link["created_at"], "last_sync": link["last_sync"],
            "summary": _summary(devices), "devices": devices}


@router.post("/connect")
async def connect(payload: ShellyConnect, user: dict = Depends(current_user)):
    server = shelly_cloud.normalize_server(payload.server)
    key = payload.auth_key.strip()
    if len(key) < 20:
        from fastapi import HTTPException
        raise HTTPException(422, "Collez la clé « Authorization cloud key » complète, copiée depuis l'application Shelly.")
    previous = shelly_cloud.get_link(user["id"])
    shelly_cloud.save_link(user["id"], server, key)
    try:
        devices = await run_in_threadpool(shelly_cloud.list_devices, user["id"], True)
    except Exception:
        # clé refusée : on remet l'ancienne connexion (ou aucune)
        if previous:
            shelly_cloud.save_link(user["id"], previous["server"], previous["auth_key"])
        else:
            shelly_cloud.delete_link(user["id"])
        raise
    user_store.add_audit("shelly_connect", user, details=server)
    return {"connected": True, "devices": len(devices)}


@router.delete("")
async def disconnect(user: dict = Depends(current_user)):
    shelly_cloud.delete_link(user["id"])
    user_store.add_audit("shelly_disconnect", user)
    return {"connected": False}


@router.post("/devices/{device_id}/switch")
async def switch(device_id: str, payload: ShellySwitch, user: dict = Depends(current_user)):
    await run_in_threadpool(shelly_cloud.switch, user["id"], device_id, payload.channel, payload.on)
    user_store.add_audit("shelly_switch", user, target=device_id, details="on" if payload.on else "off")
    return {"ok": True}


@router.get("/devices/{device_id}/stats")
async def device_stats(device_id: str, channel: int = Query(0, ge=0, le=8), user: dict = Depends(current_user)):
    """Historique réel du module (relevés EnergyOS) et économie par rapport à l'habitude déclarée sans Shelly."""
    if not shelly_cloud.get_link(user["id"]):
        from fastapi import HTTPException
        raise HTTPException(404, "Aucun compte Shelly connecté.")
    return await run_in_threadpool(shelly_cloud.device_stats, user["id"], device_id, channel)


@router.post("/devices/{device_id}/baseline")
async def device_baseline(device_id: str, payload: ShellyBaseline, user: dict = Depends(current_user)):
    if payload.occ_end <= payload.occ_start:
        from fastapi import HTTPException
        raise HTTPException(422, "L'heure de fin d'occupation doit être après l'heure de début.")
    shelly_cloud.save_baseline(user["id"], device_id, payload.channel, payload.hours_per_day, payload.price_per_kwh,
                               payload.power_w, payload.occ_start, payload.occ_end)
    return {"ok": True}
