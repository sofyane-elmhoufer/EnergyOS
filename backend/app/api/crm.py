"""
Parcours client de bout en bout :
- client : demande d'étude gratuite, confirmation des rendez-vous, demandes d'assistance (SAV) ;
- commercial : journal des échanges (appels, e-mails, notes) et relances, planification des
  interventions (étude gratuite, installation, dépannage) avec consignes pour le technicien ;
- technicien : ses interventions, relevé d'étude, compte rendu, historique du client ;
- administrateur : tout, plus le compte de résultat (P&L) et l'avancement de l'équipe.
Chaque route vérifie elle-même l'identité et le profil (voir app/auth.py).
"""

import json
from collections import defaultdict
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict

from app import security
from app.auth import current_user, require_roles
from app.roles import (
    ADMIN, CLIENT, COMMERCIAL, INTERVENTION_KINDS, PROJECT_STATUSES, TECHNICIEN,
)
from app.schemas import (
    CostSettings, InteractionCreate, InterventionCreate, InterventionUpdate, StudyRequest, TicketCreate, TicketUpdate,
)
from app.services import crm_store, user_store

router = APIRouter(tags=["Suivi client"])

SIGNED = ("won", "scheduled", "installed")
EARLY = ("new", "contacted")


def _fr_datetime(value: str) -> str:
    try:
        return datetime.fromisoformat(value).strftime("%d/%m/%Y à %H:%M")
    except ValueError:
        return value


def _project_or_404(project_id: int) -> dict:
    project = user_store.get_project(project_id)
    if project is None:
        raise HTTPException(404, "Dossier introuvable.")
    return project


def _technician_assigned(user: dict, project_id: int) -> bool:
    return any(i["technician_id"] == user["id"] for i in crm_store.list_interventions(project_id=project_id))


def _check_staff_access(user: dict, project: dict) -> None:
    if user["role"] in (COMMERCIAL, ADMIN):
        return
    if user["role"] == TECHNICIEN and _technician_assigned(user, project["id"]):
        return
    raise HTTPException(404, "Dossier introuvable.")


def _set_status(project: dict, status: str, actor: dict, request: Request, extra: dict | None = None) -> dict:
    """Change l'étape du dossier, avec trace dans le journal d'activité et le fil du dossier."""
    changes = dict(extra or {})
    if status != project["status"]:
        changes["status"] = status
        if status == "won" and not project.get("won_at"):
            changes["won_at"] = user_store.now()
        if status == "installed":
            changes["installed_at"] = user_store.now()
    updated = user_store.update_project(project["id"], **changes) if changes else project
    if status != project["status"]:
        label = f"{PROJECT_STATUSES[project['status']]} → {PROJECT_STATUSES[status]}"
        user_store.add_audit("project.status", actor, project["reference"], f"{label} ({project['client_name']})",
                             security.client_ip(request))
        crm_store.add_interaction(project["id"], actor, "system", f"Étape du dossier : {label}")
    return updated


def _client_intervention(item: dict) -> dict:
    """Ce que le client voit d'un rendez-vous (sans les consignes internes ni le relevé brut)."""
    keys = ("id", "kind", "scheduled_at", "status", "address", "client_confirmed", "technician_name", "done_at", "report")
    data = {key: item[key] for key in keys}
    data["kind_label"] = INTERVENTION_KINDS[item["kind"]]
    return data


# =============================================================================
# Client
# =============================================================================

@router.post("/api/projects/mine/{project_id}/study-request")
def request_study(project_id: int, payload: StudyRequest, request: Request, user: dict = Depends(require_roles(CLIENT))):
    project = user_store.get_project(project_id)
    if project is None or project["client_id"] != user["id"]:
        raise HTTPException(404, "Dossier introuvable.")
    if project["status"] not in EARLY:
        raise HTTPException(400, "Une étude est déjà planifiée ou réalisée pour ce dossier.")
    details = payload.model_dump()
    updated = user_store.update_project(
        project_id, study_requested_at=user_store.now(), study_request_json=json.dumps(details, ensure_ascii=False),
        site_address=payload.site_address.strip(),
    )
    # Le téléphone indiqué sert au rappel : il complète le profil s'il était vide.
    if not user.get("phone"):
        user_store.update_user(user["id"], phone=payload.phone)
    text = f"Demande d'étude gratuite. Tél. {payload.phone}. Adresse : {payload.site_address}."
    if payload.preferred_slots:
        text += f" Disponibilités : {payload.preferred_slots}."
    if payload.message:
        text += f" Message : {payload.message}"
    crm_store.add_interaction(project_id, user, "system", text)
    user_store.add_audit("project.study_request", user, project["reference"], "Demande d'étude gratuite",
                         security.client_ip(request))
    return {key: value for key, value in updated.items() if key != "note"}


@router.get("/api/client/space")
def client_space(user: dict = Depends(require_roles(CLIENT))):
    """Dossiers du client avec ses rendez-vous et ses demandes d'assistance."""
    interventions = crm_store.list_interventions(client_id=user["id"])
    tickets = crm_store.list_tickets(client_id=user["id"])
    projects = []
    for p in user_store.list_projects(user_id=user["id"]):
        item = {key: value for key, value in p.items() if key != "note"}
        item["interventions"] = [_client_intervention(i) for i in interventions if i["project_id"] == p["id"]]
        item["tickets"] = [t for t in tickets if t["project_id"] == p["id"]]
        projects.append(item)
    return {"projects": projects}


@router.post("/api/interventions/{intervention_id}/confirm")
def confirm_appointment(intervention_id: int, user: dict = Depends(require_roles(CLIENT))):
    item = crm_store.get_intervention(intervention_id)
    if item is None or item["client_id"] != user["id"]:
        raise HTTPException(404, "Rendez-vous introuvable.")
    if item["status"] != "planned":
        raise HTTPException(400, "Ce rendez-vous n'est plus à confirmer.")
    updated = crm_store.update_intervention(intervention_id, client_confirmed=True)
    crm_store.add_interaction(item["project_id"], user, "system",
                              f"Le client a confirmé le rendez-vous « {INTERVENTION_KINDS[item['kind']]} » du "
                              f"{_fr_datetime(item['scheduled_at'])}.")
    return _client_intervention(updated)


@router.post("/api/tickets", status_code=201)
def open_ticket(payload: TicketCreate, request: Request, user: dict = Depends(require_roles(CLIENT))):
    project = user_store.get_project(payload.project_id)
    if project is None or project["client_id"] != user["id"]:
        raise HTTPException(404, "Dossier introuvable.")
    open_count = sum(t["status"] != "resolved" for t in crm_store.list_tickets(client_id=user["id"]))
    if open_count >= 10:
        raise HTTPException(400, "Trop de demandes en cours : notre équipe traite déjà vos demandes.")
    ticket = crm_store.create_ticket(payload.project_id, payload.subject, payload.description, payload.urgent)
    crm_store.add_interaction(payload.project_id, user, "system",
                              f"Demande d'assistance{' URGENTE' if payload.urgent else ''} : {payload.subject}")
    user_store.add_audit("ticket.open", user, project["reference"], payload.subject, security.client_ip(request))
    return ticket


# =============================================================================
# Commercial / technicien / administrateur
# =============================================================================

@router.get("/api/projects/{project_id}/detail")
def project_detail(project_id: int, user: dict = Depends(require_roles(COMMERCIAL, TECHNICIEN, ADMIN))):
    """Fiche complète du dossier : échanges, interventions, demandes d'assistance, autres dossiers du client."""
    project = _project_or_404(project_id)
    _check_staff_access(user, project)
    others = [
        {"id": p["id"], "reference": p["reference"], "status": p["status"], "created_at": p["created_at"],
         "building_label": p["summary"]["building_label"]}
        for p in user_store.list_projects(user_id=project["client_id"]) if p["id"] != project_id
    ]
    return {
        "project": project,
        "interactions": crm_store.list_interactions(project_id),
        "interventions": crm_store.list_interventions(project_id=project_id),
        "tickets": crm_store.list_tickets(project_id=project_id),
        "other_projects": others,
    }


@router.post("/api/projects/{project_id}/interactions", status_code=201)
def add_interaction(project_id: int, payload: InteractionCreate, request: Request,
                    user: dict = Depends(require_roles(COMMERCIAL, TECHNICIEN, ADMIN))):
    project = _project_or_404(project_id)
    _check_staff_access(user, project)
    item = crm_store.add_interaction(project_id, user, payload.kind, payload.summary, payload.next_action_at)
    # Premier appel ou e-mail au client : le dossier passe automatiquement en « Contacté ».
    if project["status"] == "new" and payload.kind in ("call_out", "call_in", "email", "sms", "meeting"):
        _set_status(project, "contacted", user, request)
    return item


class FollowupUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    next_action_done: bool


@router.patch("/api/interactions/{interaction_id}")
def update_followup(interaction_id: int, payload: FollowupUpdate, user: dict = Depends(require_roles(COMMERCIAL, ADMIN))):
    if crm_store.get_interaction(interaction_id) is None:
        raise HTTPException(404, "Échange introuvable.")
    return crm_store.set_followup_done(interaction_id, payload.next_action_done)


@router.get("/api/followups")
def followups(user: dict = Depends(require_roles(COMMERCIAL, ADMIN))):
    return crm_store.list_followups()


@router.post("/api/projects/{project_id}/interventions", status_code=201)
def plan_intervention(project_id: int, payload: InterventionCreate, request: Request,
                      user: dict = Depends(require_roles(COMMERCIAL, ADMIN))):
    project = _project_or_404(project_id)
    tech = user_store.get_user(payload.technician_id)
    if tech is None or tech["role"] != TECHNICIEN or not tech["active"]:
        raise HTTPException(400, "Technicien introuvable.")
    if payload.kind == "installation" and project["status"] not in SIGNED:
        raise HTTPException(400, "L'installation se planifie une fois le devis accepté par le client.")
    if payload.kind == "study" and project["status"] in SIGNED:
        raise HTTPException(400, "Le devis est déjà accepté : planifiez l'installation.")
    ticket = None
    if payload.ticket_id is not None:
        ticket = crm_store.get_ticket(payload.ticket_id)
        if ticket is None or ticket["project_id"] != project_id:
            raise HTTPException(400, "Demande d'assistance introuvable pour ce dossier.")
    if project["status"] == "lost":
        raise HTTPException(400, "Ce dossier est marqué « Perdu ».")

    item = crm_store.create_intervention(project_id, payload.kind, payload.scheduled_at, payload.technician_id,
                                         payload.address, payload.instructions, user["id"], payload.ticket_id)
    when = _fr_datetime(payload.scheduled_at)
    crm_store.add_interaction(project_id, user, "system",
                              f"{INTERVENTION_KINDS[payload.kind]} planifiée le {when} avec {tech['name']}.")
    user_store.add_audit("intervention.plan", user, project["reference"],
                         f"{INTERVENTION_KINDS[payload.kind]} le {when} ({tech['name']})", security.client_ip(request))
    if payload.kind == "study" and project["status"] in EARLY:
        _set_status(project, "study_scheduled", user, request)
    elif payload.kind == "installation":
        # Champs « visite » du dossier tenus à jour pour les écrans existants.
        _set_status(project, "scheduled" if project["status"] != "installed" else "installed", user, request,
                    {"technician_id": payload.technician_id, "visit_at": payload.scheduled_at,
                     "site_address": payload.address.strip()})
    if ticket and ticket["status"] == "open":
        crm_store.update_ticket(ticket["id"], status="in_progress")
    return item


@router.get("/api/interventions")
def interventions(user: dict = Depends(require_roles(COMMERCIAL, TECHNICIEN, ADMIN))):
    if user["role"] == TECHNICIEN:
        return crm_store.list_interventions(technician_id=user["id"])
    return crm_store.list_interventions()


@router.patch("/api/interventions/{intervention_id}")
def update_intervention(intervention_id: int, payload: InterventionUpdate, request: Request,
                        user: dict = Depends(require_roles(COMMERCIAL, TECHNICIEN, ADMIN))):
    item = crm_store.get_intervention(intervention_id)
    if item is None or (user["role"] == TECHNICIEN and item["technician_id"] != user["id"]):
        raise HTTPException(404, "Intervention introuvable.")
    changes = payload.model_dump(exclude_none=True)

    if user["role"] == TECHNICIEN:
        # Le technicien rédige son compte rendu, son relevé d'étude et clôture l'intervention.
        if set(changes) - {"status", "report", "findings"}:
            raise HTTPException(403, "Le technicien ne peut que compléter le compte rendu et clôturer l'intervention.")
        if changes.get("status") not in (None, "done"):
            raise HTTPException(403, "Seule l'équipe commerciale replanifie ou annule une intervention.")
    elif "findings" in changes and user["role"] != ADMIN:
        raise HTTPException(403, "Le relevé d'étude est rempli par le technicien.")
    if "technician_id" in changes:
        tech = user_store.get_user(changes["technician_id"])
        if tech is None or tech["role"] != TECHNICIEN or not tech["active"]:
            raise HTTPException(400, "Technicien introuvable.")
    if item["status"] != "planned" and changes.get("status") not in (None, item["status"]):
        raise HTTPException(400, "Cette intervention est déjà clôturée.")
    if any(key in changes for key in ("scheduled_at", "technician_id")):
        changes["client_confirmed"] = False  # nouveau créneau : à reconfirmer avec le client

    if changes.get("status") == "done":
        changes["done_at"] = user_store.now()
    updated = crm_store.update_intervention(intervention_id, **changes)

    project = _project_or_404(item["project_id"])
    kind = INTERVENTION_KINDS[item["kind"]]
    if changes.get("status") == "done":
        crm_store.add_interaction(project["id"], user, "system", f"{kind} réalisée par {user['name']}."
                                  + (f" Compte rendu : {changes['report']}" if changes.get("report") else ""))
        if item["kind"] == "study" and project["status"] in (*EARLY, "study_scheduled"):
            _set_status(project, "study_done", user, request)
        elif item["kind"] == "installation":
            _set_status(project, "installed", user, request, {"report": changes.get("report", "")})
        elif item["kind"] == "repair" and item["ticket_id"]:
            crm_store.update_ticket(item["ticket_id"], status="resolved")
    elif changes.get("status") == "cancelled":
        crm_store.add_interaction(project["id"], user, "system", f"{kind} du {_fr_datetime(item['scheduled_at'])} annulée.")
        still_planned = [i for i in crm_store.list_interventions(project_id=project["id"], statuses=("planned",))
                         if i["kind"] == item["kind"]]
        if item["kind"] == "study" and project["status"] == "study_scheduled" and not still_planned:
            _set_status(project, "contacted", user, request)
    elif "scheduled_at" in changes:
        crm_store.add_interaction(project["id"], user, "system",
                                  f"{kind} déplacée au {_fr_datetime(changes['scheduled_at'])}.")
        if item["kind"] == "installation":
            user_store.update_project(project["id"], visit_at=changes["scheduled_at"])
    if changes.get("client_confirmed") and user["role"] != TECHNICIEN:
        crm_store.add_interaction(project["id"], user, "system", f"Rendez-vous « {kind} » confirmé par téléphone avec le client.")
    return updated


@router.get("/api/tickets")
def tickets(user: dict = Depends(require_roles(COMMERCIAL, TECHNICIEN, ADMIN))):
    if user["role"] == TECHNICIEN:
        ids = [i["ticket_id"] for i in crm_store.list_interventions(technician_id=user["id"]) if i["ticket_id"]]
        return crm_store.list_tickets(ticket_ids=ids)
    return crm_store.list_tickets()


@router.patch("/api/tickets/{ticket_id}")
def update_ticket(ticket_id: int, payload: TicketUpdate, request: Request, user: dict = Depends(require_roles(COMMERCIAL, ADMIN))):
    ticket = crm_store.get_ticket(ticket_id)
    if ticket is None:
        raise HTTPException(404, "Demande introuvable.")
    updated = crm_store.update_ticket(ticket_id, status=payload.status, urgent=payload.urgent)
    if payload.status and payload.status != ticket["status"]:
        crm_store.add_interaction(ticket["project_id"], user, "system",
                                  f"Demande d'assistance « {ticket['subject']} » : {payload.status.replace('_', ' ')}.")
    return updated


# =============================================================================
# Administrateur : compte de résultat et avancement
# =============================================================================

@router.get("/api/admin/finance")
def finance(_: dict = Depends(require_roles(ADMIN))):
    """
    Compte de résultat estimé à partir des dossiers clients réels :
    chiffre d'affaires = devis acceptés (modules + pose) ; coûts = achat des modules, déplacements des
    techniciens (études, installations, dépannages) et commission commerciale. Coûts réglables.
    """
    costs = crm_store.get_costs()
    projects = user_store.list_projects()
    done_by_project: dict[int, int] = defaultdict(int)
    for i in crm_store.list_interventions(statuses=("done",)):
        done_by_project[i["project_id"]] += 1

    rows, months = [], defaultdict(lambda: {"signed": 0.0, "realized": 0.0, "costs": 0.0})
    totals = {key: 0.0 for key in ("signed_revenue", "realized_revenue", "material_cost", "intervention_cost",
                                   "commission_cost", "unconverted_study_cost", "pipeline_value")}
    for p in projects:
        s = p["summary"]
        visits_cost = done_by_project[p["id"]] * costs["intervention_cost"]
        if p["status"] in SIGNED:
            revenue = float(s["investment_total"])
            material = s["modules"] * costs["module_cost"]
            commission = revenue * costs["commission_percent"] / 100
            margin = revenue - material - visits_cost - commission
            totals["signed_revenue"] += revenue
            totals["material_cost"] += material
            totals["intervention_cost"] += visits_cost
            totals["commission_cost"] += commission
            if p["status"] == "installed":
                totals["realized_revenue"] += revenue
            month = (p.get("won_at") or p["updated_at"])[:7]
            months[month]["signed"] += revenue
            months[month]["costs"] += material + visits_cost + commission
            if p.get("installed_at"):
                months[p["installed_at"][:7]]["realized"] += revenue
            rows.append({
                "id": p["id"], "reference": p["reference"], "client_name": p["client_name"], "status": p["status"],
                "building_label": s["building_label"], "city_label": s["city_label"], "modules": s["modules"],
                "revenue": round(revenue, 2), "material_cost": round(material, 2), "intervention_cost": round(visits_cost, 2),
                "commission": round(commission, 2), "margin": round(margin, 2),
                "margin_percent": round(margin / revenue * 100, 1) if revenue else None,
            })
        else:
            totals["unconverted_study_cost"] += visits_cost
            if p["status"] != "lost":
                totals["pipeline_value"] += float(s["investment_total"])
            if visits_cost:
                months[p["updated_at"][:7]]["costs"] += visits_cost

    total_costs = totals["material_cost"] + totals["intervention_cost"] + totals["commission_cost"] + totals["unconverted_study_cost"]
    studied = [p for p in projects if p["status"] in ("study_done", *SIGNED, "lost")]
    won_after_study = [p for p in studied if p["status"] in SIGNED]
    return {
        "currency": "MAD",
        "costs": costs,
        "totals": {**{k: round(v, 2) for k, v in totals.items()}, "total_costs": round(total_costs, 2),
                   "result": round(totals["signed_revenue"] - total_costs, 2)},
        "conversion": {"studied": len(studied), "won": len(won_after_study),
                       "rate_percent": round(len(won_after_study) / len(studied) * 100, 1) if studied else None},
        "months": [{"month": m, **{k: round(v, 2) for k, v in months[m].items()}} for m in sorted(months)],
        "projects": sorted(rows, key=lambda r: r["revenue"], reverse=True),
    }


@router.patch("/api/admin/costs")
def update_costs(payload: CostSettings, request: Request, admin: dict = Depends(require_roles(ADMIN))):
    costs = crm_store.set_costs(payload.model_dump(exclude_none=True))
    user_store.add_audit("settings.costs", admin, "coûts", json.dumps(costs), security.client_ip(request))
    return costs


@router.get("/api/admin/performance")
def performance(_: dict = Depends(require_roles(ADMIN))):
    """Avancement : dossiers par étape, activité des commerciaux, interventions des techniciens."""
    projects = user_store.list_projects()
    pipeline = {status: 0 for status in PROJECT_STATUSES}
    for p in projects:
        pipeline[p["status"]] = pipeline.get(p["status"], 0) + 1
    users = {u["id"]: u for u in user_store.list_users()}
    stats = {s["author_id"]: s for s in crm_store.interaction_stats()}
    pending = defaultdict(int)
    for f in crm_store.list_followups():
        pending[f["author_id"]] += 1
    commercials = [
        {"id": u["id"], "name": u["name"], "active": u["active"],
         "exchanges": stats.get(u["id"], {}).get("total", 0), "calls": stats.get(u["id"], {}).get("calls", 0) or 0,
         "followups_pending": pending.get(u["id"], 0)}
        for u in users.values() if u["role"] == COMMERCIAL
    ]
    tech_stats: dict[int, dict] = defaultdict(lambda: {"planned": 0, "done": 0, "study": 0, "installation": 0, "repair": 0,
                                                       "next": None})
    for i in crm_store.list_interventions():
        if not i["technician_id"]:
            continue
        t = tech_stats[i["technician_id"]]
        if i["status"] == "planned":
            t["planned"] += 1
            if t["next"] is None or i["scheduled_at"] < t["next"]:
                t["next"] = i["scheduled_at"]
        elif i["status"] == "done":
            t["done"] += 1
            t[i["kind"]] += 1
    technicians = [{"id": u["id"], "name": u["name"], "active": u["active"], **tech_stats[u["id"]]}
                   for u in users.values() if u["role"] == TECHNICIEN]
    open_tickets = sum(t["status"] != "resolved" for t in crm_store.list_tickets())
    return {"pipeline": pipeline, "commercials": commercials, "technicians": technicians, "open_tickets": open_tickets,
            "study_requests": sum(1 for p in projects if p.get("study_requested_at") and p["status"] in EARLY)}
