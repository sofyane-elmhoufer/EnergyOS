"""
Comptes et données d'exemple pour tester l'application (démonstration, soutenance).

Au démarrage, pour chaque profil dont l'e-mail ET le mot de passe sont renseignés dans backend/.env :
    ENSA_DEMO_ADMIN_EMAIL / ENSA_DEMO_ADMIN_PASSWORD
    ENSA_DEMO_COMMERCIAL_EMAIL / ENSA_DEMO_COMMERCIAL_PASSWORD
    ENSA_DEMO_TECHNICIEN_EMAIL / ENSA_DEMO_TECHNICIEN_PASSWORD
    ENSA_DEMO_CLIENT_EMAIL / ENSA_DEMO_CLIENT_PASSWORD
le compte est créé s'il n'existe pas encore (jamais modifié ensuite).
Avec ENSA_DEMO_DATA=true, quelques dossiers clients d'exemple sont ajoutés une seule fois
(demande d'étude, étude planifiée, installation réalisée, demande d'assistance), pour que
chaque écran ait du contenu.

Sans ces variables, rien n'est créé. Ne pas les définir sur un serveur public.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta

from app.services import crm_store, simulation_service, user_store
from app.schemas import SimulationRequest

DEMO_PROFILES = {
    "admin": ("ENSA_DEMO_ADMIN", "Admin Démo"),
    "commercial": ("ENSA_DEMO_COMMERCIAL", "Sara Commerciale (démo)"),
    "technicien": ("ENSA_DEMO_TECHNICIEN", "Youssef Technicien (démo)"),
    "client": ("ENSA_DEMO_CLIENT", "Hôtel Atlas Fès (démo)"),
}


def _find_user(email: str) -> dict | None:
    email = email.strip().lower()
    return next((u for u in user_store.list_users() if u["email"] == email), None)


def ensure_demo_accounts(logger=None) -> dict[str, dict]:
    """Crée les comptes d'exemple renseignés dans .env ; renvoie les comptes d'exemple existants par profil."""
    accounts: dict[str, dict] = {}
    for role, (prefix, name) in DEMO_PROFILES.items():
        email = os.getenv(f"{prefix}_EMAIL", "").strip()
        password = os.getenv(f"{prefix}_PASSWORD", "")
        if not email:
            continue
        user = _find_user(email)
        if user is None:
            if len(password) < 8:
                if logger:
                    logger.warning("Compte d'exemple %s ignoré : mot de passe absent ou trop court (8 caractères min.).", role)
                continue
            phone = "0612345678" if role == "client" else "0700000000"
            address = "12 avenue Hassan II, Fès" if role == "client" else ""
            user = user_store.create_user(email, name, role, password, phone=phone, address=address)
            if logger:
                logger.info("Compte d'exemple créé : %s (%s)", user["email"], role)
        if user["role"] == role:
            accounts[role] = user
    return accounts


def _at(days: int, hour: int) -> str:
    moment = (datetime.now() + timedelta(days=days)).replace(hour=hour, minute=0, second=0, microsecond=0)
    return moment.strftime("%Y-%m-%dT%H:%M")


def _project(client: dict, reference: str, simulation: dict, address: str) -> dict:
    from app.api.projects import summarize  # import local : évite une dépendance circulaire au démarrage

    request = SimulationRequest(**simulation)
    summary = summarize(simulation_service.estimate(request))
    return user_store.create_project(client["id"], reference, request.model_dump(exclude_none=True), summary, site_address=address)


def seed_demo_data(accounts: dict[str, dict], logger=None) -> bool:
    """Dossiers d'exemple, créés une seule fois (si le client d'exemple n'a encore aucun dossier)."""
    client, sales, tech = accounts.get("client"), accounts.get("commercial"), accounts.get("technicien")
    if not (client and sales and tech) or user_store.list_projects(user_id=client["id"]):
        return False

    # 1. Hôtel : demande d'étude gratuite reçue, à traiter par le commercial.
    hotel = _project(client, "DEV-20261101-DE0001", {
        "monthly_bill": 9000, "building_type": "hotel", "city": "fes",
        "appliances": [{"type": "lighting", "quantity": 120}, {"type": "air_conditioner", "quantity": 10}],
    }, "12 avenue Hassan II, Fès")
    user_store.update_project(hotel["id"], study_requested_at=user_store.now(), study_request_json=json.dumps({
        "phone": "0612345678", "site_address": "12 avenue Hassan II, Fès", "preferred_slots": "Mardi ou jeudi matin",
        "message": "Hôtel de 40 chambres, les couloirs restent allumés la nuit.",
    }, ensure_ascii=False))
    crm_store.add_interaction(hotel["id"], client, "system", "Demande d'étude gratuite. Tél. 0612345678. Disponibilités : mardi ou jeudi matin.")

    # 2. Bureaux : client appelé, étude gratuite planifiée demain avec le technicien.
    office = _project(client, "DEV-20261101-DE0002", {
        "monthly_bill": 4500, "building_type": "office", "city": "fes",
        "appliances": [{"type": "lighting", "quantity": 80}, {"type": "standby", "quantity": 25}],
    }, "Résidence Al Andalous, bureau 4, Fès")
    crm_store.add_interaction(office["id"], sales, "call_out", "Client joint : étude gratuite fixée demain à 10h. Accès par le parking.",
                              next_action_at=_at(2, 9))
    crm_store.create_intervention(office["id"], "study", _at(1, 10), tech["id"], "Résidence Al Andalous, bureau 4, Fès",
                                  "Demander M. Alami à l'accueil. Tableau électrique au sous-sol.", sales["id"])
    user_store.update_project(office["id"], status="study_scheduled")

    # 3. Maison : étude faite, devis accepté, installation réalisée, puis un problème signalé.
    house = _project(client, "DEV-20261101-DE0003", {
        "monthly_bill": 600, "building_type": "house", "city": "fes", "tariff_mode": "tiered",
        "appliances": [{"type": "lighting", "quantity": 12}, {"type": "water_heater", "quantity": 1}],
    }, "Villa 7, quartier Narjiss, Fès")
    study = crm_store.create_intervention(house["id"], "study", _at(-12, 10), tech["id"], "Villa 7, quartier Narjiss, Fès", "", sales["id"])
    crm_store.update_intervention(study["id"], status="done", done_at=user_store.now(), report="Client intéressé par le chauffe-eau.",
                                  findings={"lamps": 12, "avg_lamp_power_w": 18, "hours_per_day": 5, "recommended_modules": 3,
                                            "electrical_board_ok": True, "observations": "Chauffe-eau allumé toute la journée."})
    install = crm_store.create_intervention(house["id"], "installation", _at(-5, 9), tech["id"], "Villa 7, quartier Narjiss, Fès",
                                            "Couper le disjoncteur du chauffe-eau avant la pose.", sales["id"])
    crm_store.update_intervention(install["id"], status="done", done_at=user_store.now(),
                                  report="3 modules posés, programmation du chauffe-eau 6h-7h et 19h-20h.")
    user_store.update_project(house["id"], status="installed", won_at=user_store.now(), installed_at=user_store.now(),
                              technician_id=tech["id"], visit_at=_at(-5, 9), site_address="Villa 7, quartier Narjiss, Fès",
                              report="3 modules posés, programmation du chauffe-eau 6h-7h et 19h-20h.")
    crm_store.create_ticket(house["id"], "Le chauffe-eau ne chauffe plus le soir",
                            "Depuis deux jours, plus d'eau chaude après 20h.", urgent=False)
    if logger:
        logger.info("Données d'exemple créées pour %s (3 dossiers).", client["email"])
    return True


def ensure_demo(logger=None) -> None:
    accounts = ensure_demo_accounts(logger)
    if os.getenv("ENSA_DEMO_DATA", "").lower() == "true":
        seed_demo_data(accounts, logger)
