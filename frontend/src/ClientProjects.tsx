// Espace client : mes projets (simulations enregistrées), demande d'étude gratuite, rendez-vous, assistance.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle, CalendarCheck, Plug, CalendarClock, CheckCircle2, ClipboardCheck, Download, FolderOpen, LifeBuoy, Phone, Send, Trash2,
} from "lucide-react";
import { deleteJSON, getJSON, postJSON } from "./api";
import { useAuth } from "./auth";
import { KIND_STYLE, TICKET_STATUS, shortDateTime, type ClientIntervention, type Ticket } from "./crm";
import { StatusBadge } from "./MySpace";
import { day, downloadProjectDevis, type Project } from "./projects";
import { fmt, formatPayback } from "./simulation";
import ShellyModuleStats, { type ShellyDevice } from "./ShellyModuleStats";

type ClientProject = Project & { interventions: ClientIntervention[]; tickets: Ticket[] };

const card = "rounded-3xl border border-gray-100 bg-white p-6 shadow-sm";
const input = "mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700 outline-none focus:border-blue-500";
const label = "block text-xs font-medium text-gray-500";

// Parcours affiché au client, de la simulation à l'installation.
const STEPS = [
  { key: "new", label: "Simulation" },
  { key: "contacted", label: "Échange avec un conseiller" },
  { key: "study", label: "Étude gratuite" },
  { key: "won", label: "Devis accepté" },
  { key: "installed", label: "Installation" },
];
const STEP_INDEX: Record<string, number> = {
  new: 0, contacted: 1, study_scheduled: 2, study_done: 2, won: 3, scheduled: 3, installed: 4, lost: -1,
};

function Progress({ status }: { status: string }) {
  const current = STEP_INDEX[status] ?? 0;
  if (current < 0) return <p className="text-xs text-gray-400">Projet clôturé.</p>;
  return (
    <ol className="flex flex-wrap gap-x-1 gap-y-2 text-[11px]">
      {STEPS.map((step, i) => (
        <li key={step.key} className="flex items-center gap-1">
          <span className={`flex h-5 w-5 items-center justify-center rounded-full ${i <= current ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-400"}`}>
            {i < current || status === "installed" ? <CheckCircle2 size={12} /> : i + 1}
          </span>
          <span className={i <= current ? "font-medium text-gray-700" : "text-gray-400"}>{step.label}</span>
          {i < STEPS.length - 1 && <span className="mx-1 text-gray-300">›</span>}
        </li>
      ))}
    </ol>
  );
}

function StudyRequestForm({ project, onSent }: { project: ClientProject; onSent: () => void }) {
  const { user } = useAuth();
  const [form, setForm] = useState({
    phone: user?.phone ?? "", site_address: project.site_address || user?.address || "", preferred_slots: "", message: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await postJSON(`/api/projects/mine/${project.id}/study-request`, {
        phone: form.phone.trim(), site_address: form.site_address.trim(), preferred_slots: form.preferred_slots.trim(), message: form.message.trim(),
      });
      onSent();
    } catch (e: unknown) { setError(e instanceof Error ? e.message : "Erreur."); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="mt-4 space-y-3 rounded-2xl bg-blue-50/60 p-4">
      <p className="text-sm font-semibold text-blue-800">Demander une étude gratuite sur place</p>
      <p className="text-xs text-gray-500">Un conseiller vous appelle pour fixer le rendez-vous. Un technicien vient ensuite relever vos installations, sans engagement.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>Téléphone
          <input className={input} type="tel" required minLength={6} maxLength={30} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </label>
        <label className={label}>Adresse du bâtiment
          <input className={input} required minLength={5} maxLength={200} placeholder="N°, rue, quartier, ville" value={form.site_address} onChange={(e) => setForm({ ...form, site_address: e.target.value })} />
        </label>
      </div>
      <label className={label}>Vos disponibilités (facultatif)
        <input className={input} maxLength={300} placeholder="Ex : mardi ou jeudi matin" value={form.preferred_slots} onChange={(e) => setForm({ ...form, preferred_slots: e.target.value })} />
      </label>
      <label className={label}>Message (facultatif)
        <textarea className={input} rows={2} maxLength={1000} placeholder="Ex : hôtel de 40 chambres, éclairage des couloirs allumé en permanence" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
        <Send size={15} /> {busy ? "Envoi…" : "Envoyer ma demande"}
      </button>
    </form>
  );
}

function TicketForm({ project, onSent, onCancel }: { project: ClientProject; onSent: () => void; onCancel: () => void }) {
  const [form, setForm] = useState({ subject: "", description: "", urgent: false });
  const [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    try {
      await postJSON("/api/tickets", { project_id: project.id, subject: form.subject.trim(), description: form.description.trim(), urgent: form.urgent });
      onSent();
    } catch (e: unknown) { setError(e instanceof Error ? e.message : "Erreur."); }
  };
  return (
    <form onSubmit={submit} className="mt-4 space-y-3 rounded-2xl bg-rose-50/60 p-4">
      <p className="text-sm font-semibold text-rose-800">Signaler un problème</p>
      <label className={label}>Objet
        <input className={input} required minLength={3} maxLength={120} placeholder="Ex : l'éclairage du couloir reste allumé" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
      </label>
      <label className={label}>Description
        <textarea className={input} required minLength={5} maxLength={2000} rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </label>
      <label className="flex items-center gap-2 text-sm text-gray-600">
        <input type="checkbox" className="h-4 w-4 accent-rose-600" checked={form.urgent} onChange={(e) => setForm({ ...form, urgent: e.target.checked })} /> Urgent (coupure, installation hors service)
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-700">Envoyer</button>
        <button type="button" onClick={onCancel} className="rounded-xl bg-gray-100 px-4 py-2.5 text-sm text-gray-600 hover:bg-gray-200">Annuler</button>
      </div>
    </form>
  );
}

function ProjectCard({ project, reload }: { project: ClientProject; reload: () => void }) {
  const [panel, setPanel] = useState<"" | "study" | "ticket">("");
  const [error, setError] = useState("");
  const s = project.summary;
  const canRequest = ["new", "contacted"].includes(project.status) && !project.study_requested_at;
  const upcoming = project.interventions.filter((i) => i.status === "planned");
  const past = project.interventions.filter((i) => i.status !== "planned");

  const confirm = async (id: number) => {
    setError("");
    try { await postJSON(`/api/interventions/${id}/confirm`, {}); reload(); }
    catch (e: unknown) { setError(e instanceof Error ? e.message : "Erreur."); }
  };
  const remove = async () => {
    if (!window.confirm(`Supprimer la simulation ${project.reference} ?`)) return;
    try { await deleteJSON(`/api/projects/mine/${project.id}`); reload(); }
    catch (e: unknown) { setError(e instanceof Error ? e.message : "Erreur."); }
  };

  return (
    <article className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{s.building_label} · {s.city_label}</p>
          <p className="text-xs text-gray-400">Devis {project.reference} · {day(project.created_at)}</p>
        </div>
        <StatusBadge status={project.status} />
      </div>
      <div className="mt-3"><Progress status={project.status} /></div>

      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-gray-400">Facture / mois</dt><dd>{fmt(s.monthly_bill, 0)} → <span className="text-blue-600">{fmt(s.monthly_bill_with_shelly, 0)} {s.currency}</span></dd></div>
        <div><dt className="text-xs text-gray-400">Économie / an</dt><dd className="font-medium text-emerald-600">{fmt(s.yearly_saved_cost, 0)} {s.currency}</dd></div>
        <div><dt className="text-xs text-gray-400">Investissement</dt><dd>{fmt(s.investment_total, 0)} {s.currency}</dd></div>
        <div><dt className="text-xs text-gray-400">Retour</dt><dd>{formatPayback(s.payback_months)}</dd></div>
      </dl>

      {project.study_requested_at && ["new", "contacted"].includes(project.status) && (
        <p className="mt-4 flex items-center gap-2 rounded-2xl bg-blue-50 p-3 text-sm text-blue-800">
          <Phone size={15} /> Demande d'étude gratuite envoyée le {day(project.study_requested_at)} : un conseiller vous appelle pour fixer le rendez-vous.
        </p>
      )}

      {upcoming.length > 0 && (
        <div className="mt-4 space-y-2">
          <p className="flex items-center gap-2 text-sm font-semibold"><CalendarClock size={16} className="text-blue-600" /> Mes rendez-vous</p>
          {upcoming.map((i) => (
            <div key={i.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-100 p-3 text-sm">
              <div>
                <span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-medium ${KIND_STYLE[i.kind]}`}>{i.kind_label}</span>
                <strong className="first-letter:uppercase">{shortDateTime(i.scheduled_at)}</strong>
                <p className="mt-1 text-xs text-gray-500">{i.technician_name ? `Technicien : ${i.technician_name} · ` : ""}{i.address}</p>
              </div>
              {i.client_confirmed ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"><CalendarCheck size={14} /> Présence confirmée</span>
              ) : (
                <button type="button" onClick={() => confirm(i.id)} className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700">Confirmer ma présence</button>
              )}
            </div>
          ))}
        </div>
      )}
      {past.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-xs text-gray-500">Historique des interventions ({past.length})</summary>
          <ul className="mt-2 space-y-2">
            {past.map((i) => (
              <li key={i.id} className="rounded-xl bg-gray-50 p-3 text-xs text-gray-600">
                <strong>{i.kind_label}</strong> · {shortDateTime(i.scheduled_at)} · {i.status === "done" ? "réalisée" : "annulée"}
                {i.report && <p className="mt-1">Compte rendu : {i.report}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}

      {project.tickets.length > 0 && (
        <div className="mt-4 space-y-2">
          <p className="flex items-center gap-2 text-sm font-semibold"><LifeBuoy size={16} className="text-rose-600" /> Mes demandes d'assistance</p>
          {project.tickets.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gray-100 p-3 text-sm">
              <span>{t.urgent && <AlertTriangle size={13} className="mr-1 inline text-rose-600" />}{t.subject} <span className="text-xs text-gray-400">· {day(t.created_at)}</span></span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TICKET_STATUS[t.status].className}`}>{TICKET_STATUS[t.status].label}</span>
            </div>
          ))}
        </div>
      )}

      {panel === "study" && <StudyRequestForm project={project} onSent={() => { setPanel(""); reload(); }} />}
      {panel === "ticket" && <TicketForm project={project} onSent={() => { setPanel(""); reload(); }} onCancel={() => setPanel("")} />}
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-4">
        {canRequest && panel !== "study" && (
          <button type="button" onClick={() => setPanel("study")} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
            <ClipboardCheck size={15} /> Demander une étude gratuite</button>
        )}
        {panel !== "ticket" && (
          <button type="button" onClick={() => setPanel("ticket")} className="inline-flex items-center gap-2 rounded-xl bg-gray-100 px-4 py-2 text-sm text-gray-700 hover:bg-gray-200">
            <LifeBuoy size={15} /> Signaler un problème</button>
        )}
        <button type="button" onClick={() => downloadProjectDevis(project).catch((e: unknown) => setError(e instanceof Error ? e.message : "Erreur."))}
          className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-gray-500 hover:bg-gray-100 hover:text-blue-600"><Download size={15} /> Devis PDF</button>
        {project.status === "new" && !project.study_requested_at && (
          <button type="button" onClick={remove} className="ml-auto inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm text-gray-400 hover:text-rose-600"><Trash2 size={15} /> Supprimer</button>
        )}
      </div>
    </article>
  );
}

const isPlainSimulation = (p: Project) => p.status === "new" && !p.study_requested_at;

type ShellyBrief = { connected: false } | { connected: true; server: string; summary: { devices: number; on: number; online: number; power_w: number }; devices: ShellyDevice[] };

function ShellyBanner({ onShelly, onOpen }: { onShelly?: () => void; onOpen: (d: ShellyDevice) => void }) {
  const [shelly, setShelly] = useState<ShellyBrief | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    getJSON<ShellyBrief>("/api/shelly").then(setShelly).catch((e: unknown) => setError(e instanceof Error ? e.message : ""));
  }, []);
  if (!shelly) return error ? <p className="text-sm text-amber-700">Shelly : {error}</p> : null;
  return (
    <div className={card}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 text-blue-600"><Plug size={18} /></span>
          {shelly.connected ? (
            <div>
              <p className="font-semibold text-gray-900">Mes modules Shelly : économies réelles</p>
              <p className="text-sm text-gray-500">{shelly.summary.devices} modules · {shelly.summary.online} en ligne · {shelly.summary.on} allumés · {Math.round(shelly.summary.power_w)} W en ce moment. Cliquez sur un module pour voir ce qu'il vous fait économiser.</p>
            </div>
          ) : (
            <div>
              <p className="font-semibold text-gray-900">Vos Shelly ne sont pas encore connectés</p>
              <p className="text-sm text-gray-500">Reliez votre compte Shelly pour suivre vos modules réels et leurs économies.</p>
            </div>
          )}
        </div>
        {onShelly && (
          <button type="button" onClick={onShelly} className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
            {shelly.connected ? "Gérer mes Shelly" : "Connecter mes Shelly"}
          </button>
        )}
      </div>
      {shelly.connected && shelly.devices.length > 0 && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shelly.devices.map((d) => (
            <button key={`${d.id}:${d.channel}`} type="button" onClick={() => onOpen(d)}
              className="flex items-center justify-between gap-3 rounded-2xl border border-gray-100 p-4 text-left hover:border-blue-200 hover:bg-blue-50/40">
              <span className="min-w-0">
                <span className="block truncate font-medium text-gray-900">{d.name}</span>
                <span className="text-xs text-gray-500">{d.online ? "En ligne" : "Hors ligne"} · {d.power_w === null ? "–" : Math.round(d.power_w)} W</span>
              </span>
              <span className="shrink-0 text-xs font-semibold text-blue-600">Voir l'économie →</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * mode « projects » (Mes projets) : les vrais projets — étude demandée, étude, devis, installation — et l'état des Shelly connectés.
 * mode « history » (Simulation → Historique) : les simulations enregistrées qui ne sont pas encore devenues un projet.
 */
export default function ClientProjects({ onSimulate, onShelly, mode = "projects" }: { onSimulate?: () => void; onShelly?: () => void; mode?: "projects" | "history" }) {
  const [projects, setProjects] = useState<ClientProject[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    getJSON<{ projects: ClientProject[] }>("/api/client/space")
      .then((data) => setProjects(data.projects))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Erreur."));
  }, []);
  useEffect(load, [load]);
  const history = mode === "history";
  const [selected, setSelected] = useState<ShellyDevice | null>(null);
  const shown = projects?.filter((p) => (history ? isPlainSimulation(p) : !isPlainSimulation(p))) ?? null;

  if (selected) return <ShellyModuleStats device={selected} onBack={() => setSelected(null)} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-gray-500">
          <FolderOpen size={16} className="text-blue-600" />
          {history
            ? "Historique de vos simulations. Demandez une étude gratuite sur l'une d'elles pour en faire un projet."
            : "Vos projets Shelly : études, devis, installations, rendez-vous et assistance."}
        </p>
        {onSimulate && (
          <button type="button" onClick={onSimulate} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">Nouvelle simulation</button>
        )}
      </div>
      {!history && <ShellyBanner onShelly={onShelly} onOpen={setSelected} />}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {shown === null && !error && <p className="text-sm text-gray-400">Chargement…</p>}
      {shown?.length === 0 && (
        <div className={`${card} text-center text-sm text-gray-500`}>
          {history
            ? "Aucune simulation enregistrée. Lancez une simulation : elle apparaîtra ici automatiquement."
            : "Aucun projet pour l'instant. Depuis Simulation → Historique, demandez une étude gratuite sur une simulation pour lancer votre projet."}
        </div>
      )}
      {shown?.map((p) => <ProjectCard key={p.id} project={p} reload={load} />)}
    </div>
  );
}
