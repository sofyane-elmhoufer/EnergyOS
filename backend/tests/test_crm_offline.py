"""
Test hors ligne du parcours client complet (base SQLite temporaire, sans Groq ni e-mail) :
connexion par profil, demande d'étude gratuite, appel et relance du commercial, étude planifiée puis
réalisée par le technicien, devis accepté, installation, demande d'assistance et dépannage, P&L admin.
Lancer depuis la racine :
    backend/.venv/Scripts/python.exe backend/tests/test_crm_offline.py
"""

import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

# backend/.env ne doit pas s'appliquer aux tests : pas de vraie base distante ni de vraies clés (IA, e-mail).
# (setdefault : on peut lancer le test contre PostgreSQL avec DATABASE_URL=... sur la ligne de commande.)
os.environ.setdefault("DATABASE_URL", "")
os.environ["GROQ_API_KEY"] = ""
os.environ["BREVO_API_KEY"] = ""

tmp = tempfile.TemporaryDirectory()
os.environ["ENSA_DB_PATH"] = str(Path(tmp.name) / "test.db")
os.environ["ENSA_LOGIN_RATE_PER_MINUTE"] = "1000"
os.environ["ENSA_ADMIN_EMAIL"] = ""
os.environ["ENSA_ADMIN_PASSWORD"] = ""

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.services import user_store  # noqa: E402

client = TestClient(app, base_url="http://localhost")
PASSWORD = "MotDePasse-Test-123"
SIMULATION = {"monthly_bill": 9000, "building_type": "hotel", "city": "fes",
              "appliances": [{"type": "lighting", "quantity": 120}, {"type": "air_conditioner", "quantity": 10}]}


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def login(email: str, role: str | None = None) -> str:
    body = {"email": email, "password": PASSWORD} | ({"role": role} if role else {})
    response = client.post("/api/auth/login", json=body)
    assert response.status_code == 200, response.text
    return response.json()["token"]


def ok(response, code: int = 200):
    assert response.status_code == code, (response.status_code, response.text)
    return response.json()


user_store.create_user("admin@test.local", "Admin Test", "admin", PASSWORD)
user_store.create_user("com@test.local", "Commercial Test", "commercial", PASSWORD)
tech = user_store.create_user("tech@test.local", "Technicien Test", "technicien", PASSWORD)
user_store.create_user("tech2@test.local", "Autre Technicien", "technicien", PASSWORD)

# --- Connexion par profil (formulaire client / « Espace staff »)
admin_t = login("admin@test.local", "admin")
com_t = login("com@test.local", "commercial")
tech_t = login("tech@test.local", "technicien")
tech2_t = login("tech2@test.local", "technicien")
wrong = client.post("/api/auth/login", json={"email": "com@test.local", "password": PASSWORD, "role": "technicien"})
assert wrong.status_code == 403 and "profil" in wrong.json()["detail"], wrong.text
staff_as_client = client.post("/api/auth/login", json={"email": "com@test.local", "password": PASSWORD, "role": "client"})
assert staff_as_client.status_code == 403 and "Espace staff" in staff_as_client.json()["detail"]
bad_pwd = client.post("/api/auth/login", json={"email": "com@test.local", "password": "faux", "role": "commercial"})
assert bad_pwd.status_code == 401  # mauvais mot de passe : on ne révèle pas le profil
assert client.post("/api/auth/login", json={"email": "com@test.local", "password": PASSWORD, "role": "boss"}).status_code == 422
print("OK connexion par profil")

# --- Client : inscription, simulation enregistrée, demande d'étude gratuite
client_t = ok(client.post("/api/auth/register", json={"email": "hotel@test.local", "name": "Hôtel Atlas", "password": PASSWORD}))["token"]
assert client.post("/api/auth/login", json={"email": "hotel@test.local", "password": PASSWORD, "role": "admin"}).status_code == 403
project = ok(client.post("/api/projects/mine", json={"reference": "DEV-20261128-AAAAAA", "simulation": SIMULATION},
                         headers=auth(client_t)), 201)
pid = project["id"]
study = {"phone": "0612345678", "site_address": "12 avenue Hassan II, Fès", "preferred_slots": "Mardi ou jeudi matin",
         "message": "Hôtel de 40 chambres"}
ok(client.post(f"/api/projects/mine/{pid}/study-request", json=study, headers=auth(client_t)))
other = ok(client.post("/api/auth/register", json={"email": "autre@test.local", "name": "Autre Client", "password": PASSWORD}))["token"]
assert client.post(f"/api/projects/mine/{pid}/study-request", json=study, headers=auth(other)).status_code == 404
assert client.post(f"/api/projects/mine/{pid}/study-request", json=study, headers=auth(com_t)).status_code == 403
print("OK demande d'étude gratuite")

# --- Commercial : appel au client (=> « Contacté ») avec relance, puis étude planifiée
detail = ok(client.get(f"/api/projects/{pid}/detail", headers=auth(com_t)))
assert detail["project"]["study_request"]["phone"] == "0612345678"
assert any("étude gratuite" in x["summary"] for x in detail["interactions"])
ok(client.post(f"/api/projects/{pid}/interactions", json={"kind": "call_out", "summary": "Client joint, RDV mardi 10h.",
                                                           "next_action_at": "2026-12-01T09:00"}, headers=auth(com_t)), 201)
assert user_store.get_project(pid)["status"] == "contacted"
followups = ok(client.get("/api/followups", headers=auth(com_t)))
assert len(followups) == 1 and followups[0]["client_name"] == "Hôtel Atlas"
assert client.get("/api/followups", headers=auth(tech_t)).status_code == 403
# Installation impossible avant l'acceptation du devis
plan_install = {"kind": "installation", "scheduled_at": "2026-12-10T09:00", "technician_id": tech["id"], "address": study["site_address"]}
assert client.post(f"/api/projects/{pid}/interventions", json=plan_install, headers=auth(com_t)).status_code == 400
visit = ok(client.post(f"/api/projects/{pid}/interventions", json={
    "kind": "study", "scheduled_at": "2026-12-02T10:00", "technician_id": tech["id"], "address": study["site_address"],
    "instructions": "Demander le responsable technique à l'accueil."}, headers=auth(com_t)), 201)
assert user_store.get_project(pid)["status"] == "study_scheduled"
assert client.post(f"/api/projects/{pid}/interventions", json=plan_install, headers=auth(tech_t)).status_code == 403
ok(client.patch(f"/api/interactions/{followups[0]['id']}", json={"next_action_done": True}, headers=auth(com_t)))
assert ok(client.get("/api/followups", headers=auth(com_t))) == []
print("OK appel, relance et étude planifiée")

# --- Client : voit et confirme son rendez-vous (sans les consignes internes)
space = ok(client.get("/api/client/space", headers=auth(client_t)))
rdv = space["projects"][0]["interventions"][0]
assert rdv["kind_label"] == "Étude gratuite" and "instructions" not in rdv and "note" not in space["projects"][0]
ok(client.post(f"/api/interventions/{visit['id']}/confirm", headers=auth(client_t)))
assert client.post(f"/api/interventions/{visit['id']}/confirm", headers=auth(other)).status_code == 404
print("OK rendez-vous confirmé par le client")

# --- Technicien : ses interventions seulement, relevé d'étude et clôture
mine = ok(client.get("/api/interventions", headers=auth(tech_t)))
assert len(mine) == 1 and mine[0]["client_confirmed"] and mine[0]["instructions"]
assert ok(client.get("/api/interventions", headers=auth(tech2_t))) == []
assert client.get(f"/api/projects/{pid}/detail", headers=auth(tech2_t)).status_code == 404
assert client.patch(f"/api/interventions/{visit['id']}", json={"status": "done"}, headers=auth(tech2_t)).status_code == 404
assert client.patch(f"/api/interventions/{visit['id']}", json={"scheduled_at": "2026-12-03T10:00"}, headers=auth(tech_t)).status_code == 403
findings = {"lamps": 118, "avg_lamp_power_w": 18, "hours_per_day": 14, "recommended_modules": 16,
            "electrical_board_ok": True, "observations": "Tableau récent, couloirs allumés 24 h/24."}
done = ok(client.patch(f"/api/interventions/{visit['id']}", json={"status": "done", "report": "Étude réalisée.", "findings": findings},
                       headers=auth(tech_t)))
assert done["status"] == "done" and done["findings"]["recommended_modules"] == 16
assert user_store.get_project(pid)["status"] == "study_done"
assert client.patch(f"/api/interventions/{visit['id']}", json={"status": "cancelled"}, headers=auth(com_t)).status_code == 400
ok(client.post(f"/api/projects/{pid}/interactions", json={"kind": "note", "summary": "Prévoir 2 modules de plus."}, headers=auth(tech_t)), 201)
print("OK étude réalisée par le technicien")

# --- Devis accepté, installation planifiée puis réalisée
ok(client.patch(f"/api/projects/{pid}", json={"status": "won"}, headers=auth(com_t)))
assert user_store.get_project(pid)["won_at"]
install = ok(client.post(f"/api/projects/{pid}/interventions", json=plan_install, headers=auth(com_t)), 201)
p = user_store.get_project(pid)
assert p["status"] == "scheduled" and p["visit_at"] == "2026-12-10T09:00" and p["technician_id"] == tech["id"]
moved = ok(client.patch(f"/api/interventions/{install['id']}", json={"scheduled_at": "2026-12-11T09:00", "client_confirmed": True},
                        headers=auth(com_t)))
assert moved["scheduled_at"] == "2026-12-11T09:00" and not moved["client_confirmed"]  # nouveau créneau : à reconfirmer
ok(client.patch(f"/api/interventions/{install['id']}", json={"status": "done", "report": "16 modules posés."}, headers=auth(tech_t)))
p = user_store.get_project(pid)
assert p["status"] == "installed" and p["installed_at"] and p["report"] == "16 modules posés."
print("OK installation planifiée, déplacée et réalisée")

# --- SAV : le client signale un problème, le commercial planifie un dépannage, le technicien le résout
ticket = ok(client.post("/api/tickets", json={"project_id": pid, "subject": "Couloir 2 reste allumé",
                                              "description": "Depuis hier soir.", "urgent": True}, headers=auth(client_t)), 201)
assert client.post("/api/tickets", json={"project_id": pid, "subject": "Test", "description": "Pas mon dossier"},
                   headers=auth(other)).status_code == 404
assert ok(client.get("/api/tickets", headers=auth(com_t)))[0]["urgent"]
repair = ok(client.post(f"/api/projects/{pid}/interventions", json={
    "kind": "repair", "scheduled_at": "2026-12-15T15:00", "technician_id": tech["id"], "address": study["site_address"],
    "ticket_id": ticket["id"], "instructions": "Vérifier le module du couloir 2 (posé le 11/12)."}, headers=auth(com_t)), 201)
assert ok(client.get("/api/tickets", headers=auth(com_t)))[0]["status"] == "in_progress"
assert [t["id"] for t in ok(client.get("/api/tickets", headers=auth(tech_t)))] == [ticket["id"]]
assert ok(client.get("/api/tickets", headers=auth(tech2_t))) == []
ok(client.patch(f"/api/interventions/{repair['id']}", json={"status": "done", "report": "Module reprogrammé."}, headers=auth(tech_t)))
assert ok(client.get("/api/client/space", headers=auth(client_t)))["projects"][0]["tickets"][0]["status"] == "resolved"
print("OK demande d'assistance et dépannage")

# --- Administrateur : compte de résultat et avancement ; interdit aux autres profils
fin = ok(client.get("/api/admin/finance", headers=auth(admin_t)))
row = fin["projects"][0]
assert row["reference"] == "DEV-20261128-AAAAAA" and row["revenue"] > 0
costs = fin["costs"]
expected_material = row["modules"] * costs["module_cost"]
assert row["material_cost"] == round(expected_material, 2) and row["intervention_cost"] == 3 * costs["intervention_cost"]
assert fin["totals"]["realized_revenue"] == row["revenue"] and fin["conversion"]["rate_percent"] == 100.0
new_costs = ok(client.patch("/api/admin/costs", json={"module_cost": 250, "commission_percent": 0}, headers=auth(admin_t)))
assert new_costs["module_cost"] == 250 and new_costs["intervention_cost"] == costs["intervention_cost"]
fin2 = ok(client.get("/api/admin/finance", headers=auth(admin_t)))
assert fin2["projects"][0]["material_cost"] == row["modules"] * 250 and fin2["projects"][0]["commission"] == 0
perf = ok(client.get("/api/admin/performance", headers=auth(admin_t)))
assert perf["pipeline"]["installed"] == 1
assert next(t for t in perf["technicians"] if t["name"] == "Technicien Test")["done"] == 3
assert next(c for c in perf["commercials"] if c["name"] == "Commercial Test")["calls"] == 1
for token in (com_t, tech_t, client_t):
    assert client.get("/api/admin/finance", headers=auth(token)).status_code == 403
    assert client.patch("/api/admin/costs", json={"module_cost": 1}, headers=auth(token)).status_code == 403
assert client.get("/api/admin/finance").status_code == 401
print("OK compte de résultat et avancement (administrateur seulement)")

print("\nTEST PARCOURS CLIENT HORS-LIGNE RÉUSSI")
