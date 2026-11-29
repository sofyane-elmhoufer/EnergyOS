// Suivi client : interventions (étude gratuite, installation, dépannage), échanges, demandes d'assistance.
import type { Project } from "./projects";

export type InterventionKind = "study" | "installation" | "repair";

export type Intervention = {
  id: number;
  project_id: number;
  kind: InterventionKind;
  scheduled_at: string;
  technician_id: number | null;
  technician_name: string | null;
  technician_phone?: string | null;
  status: "planned" | "done" | "cancelled";
  address: string;
  instructions: string;
  client_confirmed: boolean;
  report: string;
  findings: StudyFindings;
  ticket_id: number | null;
  done_at: string | null;
  reference: string;
  project_status: string;
  client_id: number;
  client_name: string;
  client_email: string;
  client_phone: string;
  client_company: string;
  summary: Project["summary"];
  request: Project["request"];
};

export type StudyFindings = {
  lamps?: number | null;
  avg_lamp_power_w?: number | null;
  hours_per_day?: number | null;
  recommended_modules?: number | null;
  electrical_board_ok?: boolean | null;
  observations?: string;
};

export type ClientIntervention = Pick<Intervention, "id" | "kind" | "scheduled_at" | "status" | "address" | "client_confirmed" | "technician_name" | "done_at" | "report"> & { kind_label: string };

export type Interaction = {
  id: number;
  project_id: number;
  author_name: string;
  author_role: string;
  kind: string;
  summary: string;
  next_action_at: string | null;
  next_action_done: boolean;
  created_at: string;
  reference?: string;
  client_name?: string;
  client_phone?: string;
  client_email?: string;
  project_status?: string;
};

export type Ticket = {
  id: number;
  project_id: number;
  subject: string;
  description: string;
  status: "open" | "in_progress" | "resolved";
  urgent: boolean;
  created_at: string;
  resolved_at: string | null;
  reference: string;
  client_id: number;
  client_name: string;
  client_phone: string;
  client_email: string;
  site_address: string;
};

export type ProjectDetail = {
  project: Project;
  interactions: Interaction[];
  interventions: Intervention[];
  tickets: Ticket[];
  other_projects: { id: number; reference: string; status: string; created_at: string; building_label: string }[];
};

export const KIND_LABELS: Record<InterventionKind, string> = {
  study: "Étude gratuite",
  installation: "Installation",
  repair: "Dépannage",
};

export const KIND_STYLE: Record<InterventionKind, string> = {
  study: "bg-violet-50 text-violet-700",
  installation: "bg-blue-50 text-blue-700",
  repair: "bg-rose-50 text-rose-700",
};

export const INTERVENTION_STATUS: Record<string, { label: string; className: string }> = {
  planned: { label: "Planifiée", className: "bg-amber-50 text-amber-800" },
  done: { label: "Réalisée", className: "bg-emerald-50 text-emerald-700" },
  cancelled: { label: "Annulée", className: "bg-gray-100 text-gray-500" },
};

export const INTERACTION_LABELS: Record<string, string> = {
  call_out: "Appel sortant",
  call_in: "Appel entrant",
  email: "E-mail",
  sms: "SMS / WhatsApp",
  meeting: "Rendez-vous",
  note: "Note interne",
  system: "Événement",
};

export const TICKET_STATUS: Record<string, { label: string; className: string }> = {
  open: { label: "Ouverte", className: "bg-rose-50 text-rose-700" },
  in_progress: { label: "En cours", className: "bg-amber-50 text-amber-800" },
  resolved: { label: "Résolue", className: "bg-emerald-50 text-emerald-700" },
};

/** « mar. 2 déc. 10:00 » */
export function shortDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })} ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
}

export function isToday(iso: string | null): boolean {
  if (!iso) return false;
  const d = new Date(iso), n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}

export function isPast(iso: string | null): boolean {
  return Boolean(iso) && new Date(iso as string).getTime() < Date.now();
}

/** Valeur par défaut d'un champ datetime-local : demain à 10:00. */
export function tomorrowAt(hour = 10): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(hour, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}
