"""Schémas d'entrée partagés (validation stricte et bornée de tout ce que le client envoie)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ID_PATTERN = r"^[a-z_]{1,32}$"


class ApplianceInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: str = Field(pattern=ID_PATTERN)
    quantity: int = Field(gt=0, le=1_000_000)
    power_w: float | None = Field(None, gt=0, le=50_000)
    hours_per_day: float | None = Field(None, gt=0, le=24)


class SimulationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    monthly_bill: float = Field(gt=0, le=100_000_000, description="Facture mensuelle TTC (MAD)")
    building_type: str = Field(pattern=ID_PATTERN)
    city: str = Field(pattern=ID_PATTERN)
    appliances: list[ApplianceInput] = Field(min_length=1, max_length=30)
    tariff_mode: Literal["flat", "tiered"] = "flat"
    price_per_kwh: float | None = Field(None, gt=0, le=100)
    days_per_month: float | None = Field(None, gt=0, le=31)
    module_price: float | None = Field(None, ge=0, le=100_000)
    installation_price: float | None = Field(None, ge=0, le=100_000)


class SendDevisRequest(BaseModel):
    """Envoi du devis par e-mail : le résumé de l'e-mail est recalculé côté serveur à partir de `simulation`."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=5, max_length=120, pattern=r"^[^@\s<>,;\"]+@[^@\s<>,;\"]+\.[^@\s<>,;\"]{2,}$")
    name: str = Field("", max_length=80)
    reference: str = Field(pattern=r"^DEV-\d{8}-[0-9A-F]{6}$")
    # Un devis pèse ~10 Ko ; 400 000 caractères base64 ≈ 300 Ko.
    pdf_base64: str = Field(min_length=8, max_length=400_000)
    simulation: SimulationRequest


# --- Comptes et dossiers clients ---------------------------------------------

EMAIL_PATTERN = r"^[^@\s<>,;\"]+@[^@\s<>,;\"]+\.[^@\s<>,;\"]{2,}$"
ROLE_PATTERN = r"^(client|commercial|technicien|admin)$"


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=120)
    password: str = Field(min_length=1, max_length=200)
    # Profil choisi sur l'écran de connexion (formulaire client ou « Espace staff ») : doit correspondre au compte.
    role: str | None = Field(None, pattern=ROLE_PATTERN)


class RegisterRequest(BaseModel):
    """Inscription publique : crée toujours un compte client."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(max_length=120, pattern=EMAIL_PATTERN)
    name: str = Field(min_length=2, max_length=80)
    password: str = Field(min_length=8, max_length=200)
    phone: str = Field("", max_length=30)
    company: str = Field("", max_length=80)
    address: str = Field("", max_length=200)


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(None, min_length=2, max_length=80)
    phone: str | None = Field(None, max_length=30)
    company: str | None = Field(None, max_length=80)
    address: str | None = Field(None, max_length=200)


class PasswordChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=8, max_length=200)


class UserCreate(RegisterRequest):
    """Création d'un compte par l'administrateur (tous profils)."""

    role: str = Field(pattern=ROLE_PATTERN)


class UserUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(None, min_length=2, max_length=80)
    email: str | None = Field(None, max_length=120, pattern=EMAIL_PATTERN)
    role: str | None = Field(None, pattern=ROLE_PATTERN)
    phone: str | None = Field(None, max_length=30)
    company: str | None = Field(None, max_length=80)
    address: str | None = Field(None, max_length=200)
    active: bool | None = None
    password: str | None = Field(None, min_length=8, max_length=200)


class ProjectCreate(BaseModel):
    """Enregistrement d'une simulation par un client : le résumé est recalculé côté serveur."""

    model_config = ConfigDict(extra="forbid")

    reference: str = Field(pattern=r"^DEV-\d{8}-[0-9A-F]{6}$")
    simulation: SimulationRequest
    site_address: str = Field("", max_length=200)


class ProjectUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: str | None = Field(None, pattern=r"^(new|contacted|study_scheduled|study_done|won|lost|scheduled|installed)$")
    note: str | None = Field(None, max_length=2000)
    # 0 = retirer le technicien affecté
    technician_id: int | None = Field(None, ge=0)
    site_address: str | None = Field(None, max_length=200)
    # Date et heure de la visite (AAAA-MM-JJTHH:MM) ; chaîne vide = retirer la date
    visit_at: str | None = Field(None, pattern=r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})?$")
    report: str | None = Field(None, max_length=2000)


# --- Suivi commercial, interventions, SAV, finances ------------------------------

DATETIME_PATTERN = r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$"


class StudyRequest(BaseModel):
    """Demande d'étude gratuite envoyée par le client depuis une simulation enregistrée."""

    model_config = ConfigDict(extra="forbid")

    phone: str = Field(min_length=6, max_length=30)
    site_address: str = Field(min_length=5, max_length=200)
    preferred_slots: str = Field("", max_length=300)
    message: str = Field("", max_length=1000)


class InteractionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: str = Field(pattern=r"^(call_out|call_in|email|sms|meeting|note)$")
    summary: str = Field(min_length=2, max_length=2000)
    # Relance : date et heure de la prochaine action (facultatif).
    next_action_at: str | None = Field(None, pattern=DATETIME_PATTERN)


class InterventionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: str = Field(pattern=r"^(study|installation|repair)$")
    scheduled_at: str = Field(pattern=DATETIME_PATTERN)
    technician_id: int = Field(gt=0)
    address: str = Field(min_length=5, max_length=200)
    instructions: str = Field("", max_length=2000)
    ticket_id: int | None = Field(None, gt=0)


class StudyFindings(BaseModel):
    """Relevé du technicien pendant l'étude gratuite."""

    model_config = ConfigDict(extra="forbid")

    lamps: int | None = Field(None, ge=0, le=100_000)
    avg_lamp_power_w: float | None = Field(None, ge=0, le=5000)
    hours_per_day: float | None = Field(None, ge=0, le=24)
    recommended_modules: int | None = Field(None, ge=0, le=10_000)
    electrical_board_ok: bool | None = None
    observations: str = Field("", max_length=2000)


class InterventionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scheduled_at: str | None = Field(None, pattern=DATETIME_PATTERN)
    technician_id: int | None = Field(None, gt=0)
    address: str | None = Field(None, min_length=5, max_length=200)
    instructions: str | None = Field(None, max_length=2000)
    status: str | None = Field(None, pattern=r"^(planned|done|cancelled)$")
    client_confirmed: bool | None = None
    report: str | None = Field(None, max_length=2000)
    findings: StudyFindings | None = None


class TicketCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_id: int = Field(gt=0)
    subject: str = Field(min_length=3, max_length=120)
    description: str = Field(min_length=5, max_length=2000)
    urgent: bool = False


class TicketUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: str | None = Field(None, pattern=r"^(open|in_progress|resolved)$")
    urgent: bool | None = None


class CostSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    module_cost: float | None = Field(None, ge=0, le=100_000)
    intervention_cost: float | None = Field(None, ge=0, le=100_000)
    commission_percent: float | None = Field(None, ge=0, le=100)
