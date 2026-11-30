"""
Test hors ligne des comptes et données d'exemple créés au démarrage depuis backend/.env (base temporaire).
Lancer depuis la racine :
    backend/.venv/Scripts/python.exe backend/tests/test_demo_seed_offline.py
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
PASSWORD = "Exemple-Test-2026"
os.environ.update({
    "ENSA_DB_PATH": str(Path(tmp.name) / "test.db"), "ENSA_LOGIN_RATE_PER_MINUTE": "1000",
    "ENSA_ADMIN_EMAIL": "", "ENSA_ADMIN_PASSWORD": "", "ENSA_DEMO_DATA": "true",
    "ENSA_DEMO_ADMIN_EMAIL": "admin.demo@energyos.ma", "ENSA_DEMO_ADMIN_PASSWORD": PASSWORD,
    "ENSA_DEMO_COMMERCIAL_EMAIL": "commercial.demo@energyos.ma", "ENSA_DEMO_COMMERCIAL_PASSWORD": PASSWORD,
    "ENSA_DEMO_TECHNICIEN_EMAIL": "technicien.demo@energyos.ma", "ENSA_DEMO_TECHNICIEN_PASSWORD": PASSWORD,
    "ENSA_DEMO_CLIENT_EMAIL": "client.demo@energyos.ma", "ENSA_DEMO_CLIENT_PASSWORD": "court",  # trop court : ignoré
})

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.services import demo_seed, user_store  # noqa: E402

client = TestClient(app, base_url="http://localhost")
roles = {u["email"]: u["role"] for u in user_store.list_users()}
assert roles == {"admin.demo@energyos.ma": "admin", "commercial.demo@energyos.ma": "commercial",
                 "technicien.demo@energyos.ma": "technicien"}, roles
assert user_store.list_projects() == []  # pas de client d'exemple : pas de dossiers
print("OK mot de passe trop court ignoré, pas de données sans client")

os.environ["ENSA_DEMO_CLIENT_PASSWORD"] = PASSWORD
demo_seed.ensure_demo()
demo_seed.ensure_demo()  # redémarrage : rien n'est recréé
assert len(user_store.list_users()) == 4
projects = user_store.list_projects()
assert sorted(p["status"] for p in projects) == ["installed", "new", "study_scheduled"], [p["status"] for p in projects]
print("OK 4 comptes et 3 dossiers, sans doublon au redémarrage")


def login(email, role):
    r = client.post("/api/auth/login", json={"email": email, "password": PASSWORD, "role": role})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


tech = login("technicien.demo@energyos.ma", "technicien")
assert any(i["status"] == "planned" for i in client.get("/api/interventions", headers=tech).json())
com = login("commercial.demo@energyos.ma", "commercial")
assert len(client.get("/api/followups", headers=com).json()) == 1
assert len(client.get("/api/tickets", headers=com).json()) == 1
cli = login("client.demo@energyos.ma", "client")
assert len(client.get("/api/client/space", headers=cli).json()["projects"]) == 3
adm = login("admin.demo@energyos.ma", "admin")
fin = client.get("/api/admin/finance", headers=adm).json()
assert fin["totals"]["signed_revenue"] > 0 and len(fin["projects"]) == 1
print("OK chaque profil voit ses données d'exemple")
print("\nTEST COMPTES D'EXEMPLE HORS-LIGNE RÉUSSI")
