"""
Suivi commercial et terrain : interventions (étude gratuite, installation, dépannage),
échanges avec le client (appels, e-mails, notes, relances), demandes d'assistance (SAV)
et réglages financiers. Même base que les comptes, SQLite ou PostgreSQL (voir user_store.py).
Toutes les requêtes SQL sont paramétrées ; les noms de colonnes viennent de listes fixes.
"""

from __future__ import annotations

import json

from app.services.user_store import connect, now

# --- Interventions ------------------------------------------------------------

INTERVENTION_SELECT = """
SELECT i.id, i.project_id, i.kind, i.scheduled_at, i.technician_id, i.status, i.address, i.instructions,
       i.client_confirmed, i.report, i.findings_json, i.ticket_id, i.created_at, i.updated_at, i.done_at,
       p.reference, p.status AS project_status, p.summary_json, p.request_json,
       c.id AS client_id, c.name AS client_name, c.email AS client_email, c.phone AS client_phone,
       c.company AS client_company,
       t.name AS technician_name, t.phone AS technician_phone
FROM interventions i
JOIN projects p ON p.id = i.project_id
JOIN users c ON c.id = p.user_id
LEFT JOIN users t ON t.id = i.technician_id
"""

INTERVENTION_FIELDS = {"scheduled_at", "technician_id", "status", "address", "instructions",
                       "client_confirmed", "report", "findings_json", "done_at", "ticket_id"}


def _intervention(row) -> dict:
    item = dict(row)
    item["client_confirmed"] = bool(item["client_confirmed"])
    item["findings"] = json.loads(item.pop("findings_json") or "{}")
    item["summary"] = json.loads(item.pop("summary_json"))
    item["request"] = json.loads(item.pop("request_json"))
    return item


def create_intervention(project_id: int, kind: str, scheduled_at: str, technician_id: int | None,
                        address: str, instructions: str, created_by: int, ticket_id: int | None = None) -> dict:
    stamp = now()
    with connect() as conn:
        cursor = conn.execute(
            "INSERT INTO interventions (project_id, kind, scheduled_at, technician_id, address, instructions, ticket_id, "
            "created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
            (project_id, kind, scheduled_at, technician_id, address.strip(), instructions.strip(), ticket_id,
             created_by, stamp, stamp),
        )
        new_id = cursor.fetchone()[0]
        return _intervention(conn.execute(INTERVENTION_SELECT + " WHERE i.id = ?", (new_id,)).fetchone())


def get_intervention(intervention_id: int) -> dict | None:
    with connect() as conn:
        row = conn.execute(INTERVENTION_SELECT + " WHERE i.id = ?", (intervention_id,)).fetchone()
    return _intervention(row) if row else None


def list_interventions(project_id: int | None = None, technician_id: int | None = None,
                       client_id: int | None = None, statuses: tuple[str, ...] | None = None) -> list[dict]:
    clauses, values = [], []
    if project_id is not None:
        clauses.append("i.project_id = ?")
        values.append(project_id)
    if technician_id is not None:
        clauses.append("i.technician_id = ?")
        values.append(technician_id)
    if client_id is not None:
        clauses.append("p.user_id = ?")
        values.append(client_id)
    if statuses:
        clauses.append(f"i.status IN ({', '.join('?' for _ in statuses)})")
        values.extend(statuses)
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""
    with connect() as conn:
        rows = conn.execute(INTERVENTION_SELECT + where + " ORDER BY i.scheduled_at", values).fetchall()
    return [_intervention(row) for row in rows]


def update_intervention(intervention_id: int, **fields) -> dict | None:
    updates = {key: value for key, value in fields.items() if key in INTERVENTION_FIELDS}
    if "findings" in fields:
        updates["findings_json"] = json.dumps(fields["findings"], ensure_ascii=False)
    if "client_confirmed" in updates:
        updates["client_confirmed"] = int(bool(updates["client_confirmed"]))
    if updates:
        assignments = ", ".join(f"{key} = ?" for key in updates)
        with connect() as conn:
            conn.execute(f"UPDATE interventions SET {assignments}, updated_at = ? WHERE id = ?",
                         (*updates.values(), now(), intervention_id))
    return get_intervention(intervention_id)


# --- Échanges avec le client (journal de suivi) -----------------------------------

def add_interaction(project_id: int, author: dict | None, kind: str, summary: str, next_action_at: str | None = None) -> dict:
    with connect() as conn:
        cursor = conn.execute(
            "INSERT INTO interactions (project_id, author_id, author_name, author_role, kind, summary, next_action_at, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
            (project_id, author["id"] if author else None, author["name"] if author else "",
             author["role"] if author else "", kind, summary.strip()[:2000], next_action_at or None, now()),
        )
        new_id = cursor.fetchone()[0]
        row = conn.execute("SELECT * FROM interactions WHERE id = ?", (new_id,)).fetchone()
    return _interaction(row)


def _interaction(row) -> dict:
    item = dict(row)
    item["next_action_done"] = bool(item["next_action_done"])
    return item


def list_interactions(project_id: int) -> list[dict]:
    with connect() as conn:
        rows = conn.execute("SELECT * FROM interactions WHERE project_id = ? ORDER BY id DESC", (project_id,)).fetchall()
    return [_interaction(row) for row in rows]


def get_interaction(interaction_id: int) -> dict | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM interactions WHERE id = ?", (interaction_id,)).fetchone()
    return _interaction(row) if row else None


def set_followup_done(interaction_id: int, done: bool = True) -> dict | None:
    with connect() as conn:
        conn.execute("UPDATE interactions SET next_action_done = ? WHERE id = ?", (int(done), interaction_id))
    return get_interaction(interaction_id)


def list_followups() -> list[dict]:
    """Relances à faire (prochaine action non traitée), de la plus ancienne à la plus lointaine."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT x.*, p.reference, p.status AS project_status, c.name AS client_name, c.phone AS client_phone, "
            "c.email AS client_email FROM interactions x JOIN projects p ON p.id = x.project_id "
            "JOIN users c ON c.id = p.user_id WHERE x.next_action_at IS NOT NULL AND x.next_action_done = 0 "
            "ORDER BY x.next_action_at"
        ).fetchall()
    return [_interaction(row) for row in rows]


def interaction_stats() -> list[dict]:
    """Nombre d'échanges par auteur (avancement de l'équipe)."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT author_id, MAX(author_name) AS author_name, MAX(author_role) AS author_role, COUNT(*) AS total, "
            "SUM(CASE WHEN kind IN ('call_out', 'call_in') THEN 1 ELSE 0 END) AS calls FROM interactions "
            "WHERE author_id IS NOT NULL AND kind != 'system' GROUP BY author_id"
        ).fetchall()
    return [dict(row) for row in rows]


# --- Demandes d'assistance (SAV) ----------------------------------------------------

TICKET_SELECT = """
SELECT k.*, p.reference, p.status AS project_status, p.site_address, c.id AS client_id, c.name AS client_name,
       c.phone AS client_phone, c.email AS client_email
FROM tickets k JOIN projects p ON p.id = k.project_id JOIN users c ON c.id = p.user_id
"""


def _ticket(row) -> dict:
    item = dict(row)
    item["urgent"] = bool(item["urgent"])
    return item


def create_ticket(project_id: int, subject: str, description: str, urgent: bool) -> dict:
    stamp = now()
    with connect() as conn:
        cursor = conn.execute(
            "INSERT INTO tickets (project_id, subject, description, urgent, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
            (project_id, subject.strip(), description.strip(), int(urgent), stamp, stamp),
        )
        new_id = cursor.fetchone()[0]
        return _ticket(conn.execute(TICKET_SELECT + " WHERE k.id = ?", (new_id,)).fetchone())


def get_ticket(ticket_id: int) -> dict | None:
    with connect() as conn:
        row = conn.execute(TICKET_SELECT + " WHERE k.id = ?", (ticket_id,)).fetchone()
    return _ticket(row) if row else None


def list_tickets(client_id: int | None = None, project_id: int | None = None, ticket_ids: list[int] | None = None) -> list[dict]:
    clauses, values = [], []
    if client_id is not None:
        clauses.append("p.user_id = ?")
        values.append(client_id)
    if project_id is not None:
        clauses.append("k.project_id = ?")
        values.append(project_id)
    if ticket_ids is not None:
        if not ticket_ids:
            return []
        clauses.append(f"k.id IN ({', '.join('?' for _ in ticket_ids)})")
        values.extend(ticket_ids)
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""
    with connect() as conn:
        rows = conn.execute(TICKET_SELECT + where + " ORDER BY k.status = 'resolved', k.urgent DESC, k.id DESC", values).fetchall()
    return [_ticket(row) for row in rows]


def update_ticket(ticket_id: int, status: str | None = None, urgent: bool | None = None) -> dict | None:
    updates: dict = {}
    if status is not None:
        updates["status"] = status
        updates["resolved_at"] = now() if status == "resolved" else None
    if urgent is not None:
        updates["urgent"] = int(urgent)
    if updates:
        assignments = ", ".join(f"{key} = ?" for key in updates)
        with connect() as conn:
            conn.execute(f"UPDATE tickets SET {assignments}, updated_at = ? WHERE id = ?", (*updates.values(), now(), ticket_id))
    return get_ticket(ticket_id)


# --- Réglages (coûts utilisés pour le compte de résultat) --------------------------

# Valeurs INDICATIVES, modifiables par l'administrateur dans l'application.
DEFAULT_COSTS = {
    "module_cost": 220.0,        # prix d'achat d'un module Shelly (MAD)
    "intervention_cost": 150.0,  # coût d'un déplacement de technicien : main-d'œuvre + transport (MAD)
    "commission_percent": 5.0,   # commission commerciale sur le chiffre d'affaires signé (%)
}


def get_costs() -> dict:
    with connect() as conn:
        rows = conn.execute("SELECT key, value FROM app_settings WHERE key IN ({})".format(
            ", ".join("?" for _ in DEFAULT_COSTS)), tuple(DEFAULT_COSTS)).fetchall()
    stored = {row["key"]: float(row["value"]) for row in rows}
    return {key: stored.get(key, default) for key, default in DEFAULT_COSTS.items()}


def set_costs(values: dict) -> dict:
    with connect() as conn:
        for key, value in values.items():
            if key in DEFAULT_COSTS and value is not None:
                conn.execute("INSERT INTO app_settings (key, value) VALUES (?, ?) "
                             "ON CONFLICT(key) DO UPDATE SET value = excluded.value", (key, str(float(value))))
    return get_costs()
