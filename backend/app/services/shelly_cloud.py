"""
Connexion des modules Shelly déjà installés chez un client (API « Cloud Control » de Shelly).

Le client copie, depuis l'application Shelly (Paramètres utilisateur → Authorization cloud key),
sa clé et l'adresse de son serveur. La clé est chiffrée (Fernet) avant d'être enregistrée ;
elle n'est jamais renvoyée au navigateur ni écrite dans les journaux.

Sécurité :
- seul un serveur *.shelly.cloud est accepté (pas de requête vers une adresse choisie par l'utilisateur) ;
- l'état des modules est gardé en cache quelques secondes (l'API Shelly limite à ~1 requête/s) ;
"""

from __future__ import annotations

import json
import logging
import os
import re
from contextlib import contextmanager
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException

from app.services import user_store

logger = logging.getLogger("ensa.shelly")

SERVER_RE = re.compile(r"^shelly-\d{1,4}-[a-z]{2,10}\.shelly\.cloud$")
CACHE_SECONDS = 15
_cache: dict[int, tuple[float, list[dict]]] = {}

SCHEMA = """
CREATE TABLE IF NOT EXISTS shelly_links (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    server TEXT NOT NULL,
    auth_key_enc TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_sync TEXT
);
-- Relevés réels des modules (enregistrés par EnergyOS à chaque lecture, au plus une fois par minute)
CREATE TABLE IF NOT EXISTS shelly_readings (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL,
    channel INTEGER NOT NULL,
    ts TEXT NOT NULL,
    is_on INTEGER,
    power_w REAL,
    energy_kwh REAL
);
CREATE INDEX IF NOT EXISTS idx_shelly_readings ON shelly_readings (user_id, device_id, channel, ts);
-- Habitude du client SANS Shelly, déclarée par lui : base de calcul des économies
CREATE TABLE IF NOT EXISTS shelly_baselines (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL,
    channel INTEGER NOT NULL,
    hours_per_day REAL NOT NULL,
    price_per_kwh REAL NOT NULL,
    PRIMARY KEY (user_id, device_id, channel)
);
"""


# ---------- chiffrement de la clé ----------
def _fernet() -> Fernet:
    key = os.getenv("ENSA_SECRET_KEY", "").strip()
    if not key:
        path = Path(user_store.db_path()).parent / "secret.key"
        if path.exists():
            key = path.read_text().strip()
        else:
            key = Fernet.generate_key().decode()
            path.write_text(key)
    return Fernet(key.encode())


@contextmanager
def _connect():
    with user_store.connect() as conn:
        conn.executescript(SCHEMA)
        yield conn


def normalize_server(value: str) -> str:
    server = value.strip().lower()
    server = re.sub(r"^https?://", "", server).split("/")[0]
    if not SERVER_RE.match(server):
        raise HTTPException(422, "Adresse de serveur invalide : elle ressemble à « shelly-123-eu.shelly.cloud » (voir l'application Shelly).")
    return server


def get_link(user_id: int) -> dict | None:
    with _connect() as conn:
        row = conn.execute("SELECT * FROM shelly_links WHERE user_id = ?", (user_id,)).fetchone()
    if not row:
        return None
    try:
        auth_key = _fernet().decrypt(row["auth_key_enc"].encode()).decode()
    except InvalidToken:
        auth_key = ""
    return {"server": row["server"], "auth_key": auth_key, "created_at": row["created_at"], "last_sync": row["last_sync"]}


def save_link(user_id: int, server: str, auth_key: str) -> None:
    enc = _fernet().encrypt(auth_key.encode()).decode()
    with _connect() as conn:
        conn.execute(
            "INSERT INTO shelly_links (user_id, server, auth_key_enc, created_at) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(user_id) DO UPDATE SET server = excluded.server, auth_key_enc = excluded.auth_key_enc, "
            "created_at = excluded.created_at, last_sync = NULL",
            (user_id, server, enc, user_store.now()),
        )
    _cache.pop(user_id, None)


def delete_link(user_id: int) -> None:
    with _connect() as conn:
        conn.execute("DELETE FROM shelly_links WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM shelly_readings WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM shelly_baselines WHERE user_id = ?", (user_id,))
    _cache.pop(user_id, None)


def _touch(user_id: int) -> None:
    with _connect() as conn:
        conn.execute("UPDATE shelly_links SET last_sync = ? WHERE user_id = ?", (user_store.now(), user_id))


# ---------- appels à l'API Shelly ----------
def _call(server: str, endpoint: str, params: dict) -> dict:
    url = f"https://{server}{endpoint}"
    data = urllib.parse.urlencode(params).encode()
    request = urllib.request.Request(url, data=data, method="POST",
                                     headers={"Content-Type": "application/x-www-form-urlencoded", "User-Agent": "EnergyOS"})
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            body = json.loads(response.read().decode() or "{}")
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403):
            raise HTTPException(400, "Clé refusée par Shelly : vérifiez la clé et l'adresse du serveur.") from exc
        if exc.code == 429:
            raise HTTPException(429, "Shelly limite le nombre de requêtes : réessayez dans quelques secondes.") from exc
        logger.warning("Shelly %s : HTTP %s", endpoint, exc.code)
        raise HTTPException(502, "Le cloud Shelly ne répond pas correctement. Réessayez plus tard.") from exc
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        logger.warning("Shelly %s : %r", endpoint, exc)
        raise HTTPException(502, "Impossible de joindre le cloud Shelly. Vérifiez l'adresse du serveur.") from exc
    if not body.get("isok"):
        errors = body.get("errors") or {}
        logger.info("Shelly %s refusé : %s", endpoint, list(errors)[:3])
        if any("unauthorized" in str(k).lower() or "invalid" in str(k).lower() for k in errors):
            raise HTTPException(400, "Clé refusée par Shelly : vérifiez la clé et l'adresse du serveur.")
        raise HTTPException(502, "Le cloud Shelly a refusé la demande.")
    return body.get("data") or {}


def _num(value, digits: int = 2) -> float | None:
    try:
        return round(float(value), digits)
    except (TypeError, ValueError):
        return None


def _temp(comp: dict) -> float | None:
    t = comp.get("temperature")
    return _num(t.get("tC")) if isinstance(t, dict) else None


def _parse_status(device_id: str, status: dict, name: str) -> list[dict]:
    """
    Une ligne par sortie : interrupteur (Gen2+ « switch:N », Gen1 « relays ») ou volet (« cover:N »).
    metered = le module mesure la puissance et l'énergie (compteur réel).
    """
    online = bool(status.get("cloud", {}).get("connected", True)) if isinstance(status.get("cloud"), dict) else True
    rows: list[dict] = []
    for key, comp in status.items():
        if not isinstance(comp, dict) or ":" not in key:
            continue
        kind, _, idx = key.partition(":")
        if kind not in ("switch", "cover") or not idx.isdigit():
            continue
        energy = comp.get("aenergy") if isinstance(comp.get("aenergy"), dict) else None
        row = {"channel": int(idx), "kind": kind, "metered": "apower" in comp,
               "power_w": _num(comp.get("apower")),
               "energy_kwh": _num((energy.get("total") or 0) / 1000, 5) if energy else None,
               "temperature_c": _temp(comp), "voltage_v": _num(comp.get("voltage"))}
        if kind == "switch":
            row.update({"on": bool(comp.get("output")), "position": None, "state": None})
        else:  # volet : « on » = moteur en mouvement ; position en %
            state = str(comp.get("state") or "")
            row.update({"on": state in ("opening", "closing"), "position": _num(comp.get("current_pos")), "state": state or None})
        rows.append(row)
    if not rows and isinstance(status.get("relays"), list):  # Gen1 (énergie en watt-minutes)
        meters = status.get("meters") or []
        for channel, relay in enumerate(status["relays"]):
            meter = meters[channel] if channel < len(meters) and isinstance(meters[channel], dict) else {}
            total = meter.get("total")
            rows.append({"channel": channel, "kind": "switch", "metered": "power" in meter, "on": bool(relay.get("ison")),
                         "power_w": _num(meter.get("power")),
                         "energy_kwh": _num(total / 60000, 5) if isinstance(total, (int, float)) else None,
                         "temperature_c": _num(status.get("temperature")), "voltage_v": None, "position": None, "state": None})
    if not rows:  # capteur, passerelle… : rien à piloter ni à mesurer
        rows.append({"channel": 0, "kind": "sensor", "metered": False, "on": None, "power_w": None, "energy_kwh": None,
                     "temperature_c": None, "voltage_v": None, "position": None, "state": None})
    rows.sort(key=lambda r: (r["kind"], r["channel"]))
    for row in rows:
        suffix = f" · sortie {row['channel'] + 1}" if len(rows) > 1 else ""
        row.update({"id": device_id, "name": (name or device_id) + suffix, "online": online})
    return rows


def list_devices(user_id: int, force: bool = False) -> list[dict]:
    link = get_link(user_id)
    if not link:
        raise HTTPException(404, "Aucun compte Shelly connecté.")
    cached = _cache.get(user_id)
    if cached and not force and time.time() - cached[0] < CACHE_SECONDS:
        return cached[1]
    data = _call(link["server"], "/device/all_status", {"auth_key": link["auth_key"]})
    statuses = data.get("devices_status") or {}
    names: dict[str, str] = {}
    try:
        lists = _call(link["server"], "/interface/device/get_all_lists", {"auth_key": link["auth_key"]})
        for dev_id, info in (lists.get("devices") or {}).items():
            if isinstance(info, dict) and info.get("name"):
                names[str(dev_id)] = str(info["name"])[:80]
    except HTTPException:
        pass  # les noms sont un plus : sans eux on affiche l'identifiant du module
    devices: list[dict] = []
    for dev_id, status in statuses.items():
        if isinstance(status, dict):
            devices.extend(_parse_status(str(dev_id), status, names.get(str(dev_id), "")))
    devices.sort(key=lambda d: (d["name"].lower(), d["channel"]))
    _cache[user_id] = (time.time(), devices)
    _touch(user_id)
    record_readings(user_id, devices)
    return devices


def switch(user_id: int, device_id: str, channel: int, on: bool) -> None:
    link = get_link(user_id)
    if not link:
        raise HTTPException(404, "Aucun compte Shelly connecté.")
    if not re.fullmatch(r"[A-Za-z0-9_-]{4,64}", device_id):
        raise HTTPException(422, "Identifiant de module invalide.")
    _call(link["server"], "/device/relay/control",
          {"auth_key": link["auth_key"], "id": device_id, "channel": channel, "turn": "on" if on else "off"})
    _cache.pop(user_id, None)


# ---------- historique, économies, gaspillage, prévisions et pannes par module ----------
MIN_GAP_SECONDS = 60
POLL_SECONDS = 300
MAX_INTERVAL_MIN = 20  # au-delà, le trou entre deux relevés n'est pas compté (serveur éteint, coupure…)
DEFAULT_HOURS = 10.0
DEFAULT_PRICE = 1.45
DEFAULT_OCC = (8.0, 18.0)
READING_COLUMNS = {"kind": "TEXT", "online": "INTEGER", "temperature_c": "REAL", "voltage_v": "REAL", "position": "REAL"}
BASELINE_COLUMNS = {"power_w": "REAL", "occ_start": "REAL", "occ_end": "REAL"}
_migrated = False


def _migrate(conn) -> None:
    global _migrated
    if _migrated:
        return
    for table, cols in (("shelly_readings", READING_COLUMNS), ("shelly_baselines", BASELINE_COLUMNS)):
        have = {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
        for col, typ in cols.items():
            if col not in have:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {typ}")
    _migrated = True


def record_readings(user_id: int, devices: list[dict], ts: str | None = None) -> None:
    """Enregistre un relevé réel par sortie (au plus un par minute) : c'est l'historique du module."""
    from datetime import datetime

    ts = ts or user_store.now()
    with _connect() as conn:
        _migrate(conn)
        last = conn.execute("SELECT MAX(ts) FROM shelly_readings WHERE user_id = ?", (user_id,)).fetchone()[0]
        if last:
            try:
                if (datetime.fromisoformat(ts) - datetime.fromisoformat(last)).total_seconds() < MIN_GAP_SECONDS:
                    return
            except ValueError:
                pass
        conn.executemany(
            "INSERT INTO shelly_readings (user_id, device_id, channel, ts, is_on, power_w, energy_kwh, kind, online, temperature_c, voltage_v, position) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [(user_id, d["id"], d["channel"], ts, None if d.get("on") is None else int(bool(d["on"])), d.get("power_w"), d.get("energy_kwh"),
              d.get("kind"), int(bool(d.get("online", True))), d.get("temperature_c"), d.get("voltage_v"), d.get("position"))
             for d in devices],
        )


def poll_all() -> None:
    """Relève tous les comptes connectés (appelé toutes les 5 minutes par le serveur)."""
    with _connect() as conn:
        users = [r[0] for r in conn.execute("SELECT user_id FROM shelly_links")]
    for user_id in users:
        try:
            list_devices(user_id, force=True)
        except HTTPException as exc:
            logger.info("Relevé Shelly impossible (compte %s) : %s", user_id, exc.detail)
        except Exception:  # noqa: BLE001 - un compte en erreur ne doit pas bloquer les autres
            logger.exception("Relevé Shelly en erreur (compte %s)", user_id)
        time.sleep(1.1)  # l'API Shelly accepte ~1 requête par seconde


def get_baseline(user_id: int, device_id: str, channel: int) -> dict:
    with _connect() as conn:
        _migrate(conn)
        row = conn.execute(
            "SELECT hours_per_day, price_per_kwh, power_w, occ_start, occ_end FROM shelly_baselines WHERE user_id = ? AND device_id = ? AND channel = ?",
            (user_id, device_id, channel)).fetchone()
    if row:
        return {"hours_per_day": row[0], "price_per_kwh": row[1], "power_w": row[2],
                "occ_start": row[3] if row[3] is not None else DEFAULT_OCC[0], "occ_end": row[4] if row[4] is not None else DEFAULT_OCC[1],
                "declared": True}
    return {"hours_per_day": DEFAULT_HOURS, "price_per_kwh": DEFAULT_PRICE, "power_w": None,
            "occ_start": DEFAULT_OCC[0], "occ_end": DEFAULT_OCC[1], "declared": False}


def save_baseline(user_id: int, device_id: str, channel: int, hours: float, price: float,
                  power_w: float | None = None, occ_start: float = DEFAULT_OCC[0], occ_end: float = DEFAULT_OCC[1]) -> None:
    with _connect() as conn:
        _migrate(conn)
        conn.execute(
            "INSERT INTO shelly_baselines (user_id, device_id, channel, hours_per_day, price_per_kwh, power_w, occ_start, occ_end) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, device_id, channel) DO UPDATE SET "
            "hours_per_day = excluded.hours_per_day, price_per_kwh = excluded.price_per_kwh, power_w = excluded.power_w, "
            "occ_start = excluded.occ_start, occ_end = excluded.occ_end",
            (user_id, device_id, channel, hours, price, power_w, occ_start, occ_end),
        )


def _slot(ts, occ_start: float, occ_end: float) -> str:
    """Créneaux de l'étude ENSA, avec les heures d'occupation du client."""
    hour = ts.hour + ts.minute / 60
    if ts.weekday() >= 5:
        return "weekend"
    if 12.5 <= hour < 14.5:
        return "lunch"
    if hour < occ_start or hour >= occ_end:
        return "evening"
    return "occupied"


SLOT_LABELS = {"lunch": "Pause de midi (12h30-14h30)", "evening": "Soir et nuit (hors heures d'occupation)", "weekend": "Week-end"}


def _manual_on(ts, start: float, hours: float) -> bool:
    """Sans Shelly : allumé de « start » pendant « hours » heures (peut dépasser minuit)."""
    hour = ts.hour + ts.minute / 60
    return (hour - start) % 24 < min(hours, 24)


def _median(values: list[float]) -> float | None:
    values = sorted(values)
    if not values:
        return None
    mid = len(values) // 2
    return values[mid] if len(values) % 2 else (values[mid - 1] + values[mid]) / 2


def device_stats(user_id: int, device_id: str, channel: int) -> dict:
    """
    Tout est calculé sur les relevés RÉELS du module (toutes les 5 minutes) :
    - avec Shelly : énergie du compteur du module (ou puissance × temps allumé s'il n'a pas de compteur) ;
    - sans Shelly : même appareil, même puissance, allumé le nombre d'heures habituel déclaré par le client ;
    - gaspillage : énergie consommée hors des heures d'occupation (midi, soir/nuit, week-end), comme l'étude ENSA ;
    - prévisions : moyenne journalière réelle projetée sur 30 jours et un an ;
    - pannes : dernier relevé (hors ligne, allumé sans consommer, puissance anormale, surchauffe, tension).
    """
    from datetime import datetime, timedelta, timezone

    with _connect() as conn:
        _migrate(conn)
        rows = conn.execute(
            "SELECT ts, is_on, power_w, energy_kwh, kind, online, temperature_c, voltage_v, position FROM shelly_readings "
            "WHERE user_id = ? AND device_id = ? AND channel = ? ORDER BY ts", (user_id, device_id, channel)).fetchall()
    base = get_baseline(user_id, device_id, channel)
    empty = {"readings": len(rows), "kind": rows[-1][4] if rows else None, "baseline": base, "days": [], "power_24h": [],
             "hourly_profile": [], "totals": None, "waste": None, "forecast": None, "alerts": [], "since": rows[0][0] if rows else None,
             "metered": False, "reference_power_w": None, "covered_hours": 0, "cover": None}
    if not rows:
        return empty

    pts = [{"ts": datetime.fromisoformat(r[0]).astimezone(), "on": r[1], "p": r[2], "e": r[3], "kind": r[4], "online": r[5],
            "t": r[6], "v": r[7], "pos": r[8]} for r in rows]
    kind = next((p["kind"] for p in reversed(pts) if p["kind"]), None) or ("cover" if any(p["pos"] is not None for p in pts) else "switch")
    metered = any(p["e"] is not None for p in pts)
    on_powers = [p["p"] for p in pts if p["on"] and p["p"] and p["p"] > 0]
    measured_p = _median(on_powers)
    ref_power = base["power_w"] or measured_p
    occ_start, occ_end, hours, price = base["occ_start"], base["occ_end"], base["hours_per_day"], base["price_per_kwh"]

    days: dict[str, dict] = {}
    profile_on = [0.0] * 24
    profile_cov = [0.0] * 24
    waste = {"lunch": 0.0, "evening": 0.0, "weekend": 0.0}
    waste_hours = 0.0
    for a, b in zip(pts, pts[1:]):
        dt_h = (b["ts"] - a["ts"]).total_seconds() / 3600
        if dt_h <= 0 or dt_h * 60 > MAX_INTERVAL_MIN:
            continue
        if a["e"] is not None and b["e"] is not None and b["e"] >= a["e"]:
            de = b["e"] - a["e"]
        elif a["on"] and ref_power:
            de = ref_power * dt_h / 1000
        else:
            de = 0.0
        on_h = dt_h if a["on"] else 0.0
        day = days.setdefault(a["ts"].date().isoformat(), {"measured": 0.0, "covered": 0.0, "on": 0.0, "waste": 0.0, "base": 0.0})
        # Sans Shelly, sur les MÊMES heures : l'appareil est allumé chaque jour à partir du début d'occupation,
        # pendant le nombre d'heures habituel déclaré par le client.
        if ref_power and _manual_on(a["ts"], occ_start, hours):
            day["base"] += ref_power * dt_h / 1000
        day["measured"] += de
        day["covered"] += dt_h
        day["on"] += on_h
        profile_on[a["ts"].hour] += on_h
        profile_cov[a["ts"].hour] += dt_h
        slot = _slot(a["ts"], occ_start, occ_end)
        if slot != "occupied" and (on_h or de):
            waste[slot] += de
            waste_hours += on_h
            day["waste"] += de

    covered = sum(d["covered"] for d in days.values())
    out_days, tot_meas, tot_base = [], 0.0, 0.0
    for date, d in sorted(days.items()):
        baseline_kwh = d["base"] if ref_power else None
        out_days.append({"date": date, "measured_kwh": round(d["measured"], 4), "baseline_kwh": None if baseline_kwh is None else round(baseline_kwh, 4),
                         "on_hours": round(d["on"], 2), "covered_hours": round(d["covered"], 2), "waste_kwh": round(d["waste"], 4)})
        tot_meas += d["measured"]
        tot_base += baseline_kwh or 0

    result = dict(empty)
    result.update({"kind": kind, "metered": metered, "reference_power_w": None if ref_power is None else round(ref_power, 1),
                   "measured_power_w": None if measured_p is None else round(measured_p, 1), "covered_hours": round(covered, 2),
                   "days": out_days})
    now = datetime.now(timezone.utc).astimezone()
    result["power_24h"] = [{"ts": p["ts"].isoformat(timespec="minutes"), "power_w": p["p"]} for p in pts
                           if p["p"] is not None and now - p["ts"] <= timedelta(hours=24)]
    result["hourly_profile"] = [{"hour": h, "on_percent": round(100 * profile_on[h] / profile_cov[h], 1) if profile_cov[h] else None} for h in range(24)]

    if kind == "cover":
        moves = sum(1 for a, b in zip(pts, pts[1:]) if a["pos"] is not None and b["pos"] is not None and abs(b["pos"] - a["pos"]) >= 5)
        result["cover"] = {"position": pts[-1]["pos"], "moves": moves, "motor_kwh": round(tot_meas, 4)}

    if covered > 0 and kind != "cover" and ref_power:
        saved = max(0.0, tot_base - tot_meas)
        result["totals"] = {"measured_kwh": round(tot_meas, 4), "baseline_kwh": round(tot_base, 4), "saved_kwh": round(saved, 4),
                            "saved_mad": round(saved * price, 2), "measured_mad": round(tot_meas * price, 2),
                            "saved_percent": round(100 * saved / tot_base, 1) if tot_base > 0 else None,
                            "on_hours_per_day": round(sum(d["on"] for d in days.values()) / covered * 24, 2),
                            "on_share_percent": round(100 * sum(d["on"] for d in days.values()) / covered, 1)}
        total_waste = sum(waste.values())
        result["waste"] = {"kwh": round(total_waste, 4), "mad": round(total_waste * price, 2), "hours": round(waste_hours, 2),
                           "percent": round(100 * total_waste / tot_meas, 1) if tot_meas > 0 else None,
                           "by_slot": [{"slot": k, "label": SLOT_LABELS[k], "kwh": round(v, 4)} for k, v in waste.items()]}
        per_day = tot_meas / covered * 24
        saved_day = saved / covered * 24
        result["forecast"] = None if covered < 1 else {
            "confidence": "faible" if covered < 24 else "moyenne" if covered < 24 * 7 else "bonne",
            "based_on_hours": round(covered, 1),
            "month_kwh": round(per_day * 30, 2), "month_mad": round(per_day * 30 * price, 2),
            "year_kwh": round(per_day * 365, 1), "year_mad": round(per_day * 365 * price, 1),
            "year_saved_kwh": round(saved_day * 365, 1), "year_saved_mad": round(saved_day * 365 * price, 1),
        }

    # Pannes et anomalies : d'après les derniers relevés réels.
    last = pts[-1]
    alerts = []
    age_min = (now - last["ts"]).total_seconds() / 60
    if last["online"] == 0 or age_min > 20:
        alerts.append({"level": "high", "title": "Module injoignable",
                       "detail": f"Dernier relevé il y a {int(age_min)} min : module hors ligne, coupure de courant ou Wi-Fi."})
    if kind == "switch" and metered and last["on"]:
        recent = [p for p in pts[-3:] if p["on"]]
        if len(recent) >= 2 and all((p["p"] or 0) <= 1 for p in recent):
            alerts.append({"level": "high", "title": "Allumé mais ne consomme rien",
                           "detail": "La sortie est activée mais la puissance reste à 0 W : ampoule grillée, appareil débranché ou câblage à vérifier."})
        elif measured_p and measured_p > 5 and last["p"] and (last["p"] < 0.6 * measured_p or last["p"] > 1.5 * measured_p):
            alerts.append({"level": "medium", "title": "Puissance anormale",
                           "detail": f"{last['p']:.0f} W maintenant pour {measured_p:.0f} W habituellement : ampoule défectueuse ou appareil ajouté ?"})
    if last["t"] is not None and last["t"] >= 70:
        alerts.append({"level": "high", "title": "Surchauffe du module", "detail": f"{last['t']:.0f} °C : vérifiez la charge et l'aération du boîtier."})
    if last["v"] is not None and (last["v"] < 200 or last["v"] > 253):
        alerts.append({"level": "medium", "title": "Tension anormale", "detail": f"{last['v']:.0f} V mesurés (normal : 220-240 V)."})
    if kind == "switch" and last["on"] and _slot(last["ts"], occ_start, occ_end) != "occupied":
        alerts.append({"level": "medium", "title": "Allumé hors des heures d'occupation",
                       "detail": "Gaspillage en cours : éteignez-le ou programmez une extinction automatique dans Shelly."})
    result["alerts"] = alerts
    return result
