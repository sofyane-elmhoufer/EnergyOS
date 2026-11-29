"""
Profils et droits d'accès.

- guest (invité) : visiteur sans compte. Tableaux de bord, simulation et devis PDF.
- client : + agent IA, sauvegarde de ses simulations / devis, suivi de son dossier.
- commercial : + suivi de tous les dossiers clients (contacté, accepté, perdu), affectation d'un technicien.
- technicien : + dossiers acceptés à installer (planifié, installé), état du système.
- admin : tout, dont la gestion des utilisateurs.
"""

GUEST = "guest"
CLIENT = "client"
COMMERCIAL = "commercial"
TECHNICIEN = "technicien"
ADMIN = "admin"

# Profils qui existent en base (l'invité n'a pas de compte).
ACCOUNT_ROLES = (CLIENT, COMMERCIAL, TECHNICIEN, ADMIN)
STAFF_ROLES = (COMMERCIAL, TECHNICIEN, ADMIN)

ROLE_LABELS = {
    GUEST: "Invité",
    CLIENT: "Client",
    COMMERCIAL: "Commercial",
    TECHNICIEN: "Technicien",
    ADMIN: "Administrateur",
}

# Étapes d'un dossier client (une simulation enregistrée par un client), dans l'ordre du parcours :
# demande -> appel du commercial -> étude gratuite sur place -> devis accepté -> installation -> installé.
PROJECT_STATUSES = {
    "new": "Nouveau",
    "contacted": "Contacté",
    "study_scheduled": "Étude planifiée",
    "study_done": "Étude réalisée",
    "won": "Accepté",
    "lost": "Perdu",
    "scheduled": "Installation planifiée",
    "installed": "Installé",
}

# Statuts qu'un profil peut attribuer à un dossier.
# Le commercial suit le client et planifie les interventions ; le technicien ne voit que ses
# interventions et les clôture (étude réalisée, installation terminée).
STATUS_RIGHTS = {
    COMMERCIAL: {"new", "contacted", "study_scheduled", "study_done", "won", "lost", "scheduled"},
    TECHNICIEN: {"study_done", "installed"},
    ADMIN: set(PROJECT_STATUSES),
}

# Interventions sur place, planifiées par le commercial et réalisées par un technicien.
INTERVENTION_KINDS = {
    "study": "Étude gratuite",
    "installation": "Installation",
    "repair": "Dépannage",
}
INTERVENTION_STATUSES = {
    "planned": "Planifiée",
    "done": "Réalisée",
    "cancelled": "Annulée",
}

# Échanges avec le client, notés par le commercial (et le technicien).
INTERACTION_KINDS = {
    "call_out": "Appel sortant",
    "call_in": "Appel entrant",
    "email": "E-mail",
    "sms": "SMS / WhatsApp",
    "meeting": "Rendez-vous",
    "note": "Note interne",
    "system": "Événement",
}

# Demandes d'assistance (service après-vente) ouvertes par les clients.
TICKET_STATUSES = {
    "open": "Ouvert",
    "in_progress": "En cours",
    "resolved": "Résolu",
}
