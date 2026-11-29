// Fiche dossier (commercial, administrateur) : demande du client, journal des échanges et relances,
// interventions (étude gratuite, installation, dépannage) avec consignes pour le technicien, assistance.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle, CalendarCheck, CalendarClock, CalendarPlus, ClipboardList, History, LifeBuoy, MessageSquarePlus, Phone,
} from "lucide-react";
import { getJSON, patchJSON, postJSON } from "./api";
import {
  INTERACTION_LABELS, INTERVENTION_STATUS, KIND_LABELS, KIND_STYLE, TICKET_STATUS, shortDateTime, tomorrowAt,
  type Intervention, type InterventionKind, type ProjectDetail,
} from "./crm";
import { StatusBadge } from "./MySpace";
import { day, mapsLink } from "./projects";

const input = "mt-1 w-full rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm text-gray-700 outline-none focus:border-blue-500";
const label = "block text-xs text-gray-500";
const SIGNED = ["won", "scheduled", "installed"];

function Findings({ item }: { item: Intervention }) {
  const f = item.findings ?? {};
  const rows: [string, string | number | null | undefined][] = [
    ["Lampes relevées", f.lamps], ["Puissance moyenne", f.avg_lamp_power_w ? `${f.avg_lamp_power_w} W` : null],
    ["Heures / jour", f.hours_per_day], ["Modules recommandés", f.recommended_modules],
    ["Tableau électrique", f.electrical_board_ok == null ? null : f.electrical_board_ok ? "conforme" : "à revoir"],
  ];
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== "");
  if (!shown.length && !f.observations) return null;
  return (
    <div className="mt-2 rounded-xl bg-violet-50/60 p-3 text-xs text-gray-700">
      <p className="mb-1 font-semibold text-violet-800">Relevé de l'étude</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">{shown.map(([k, v]) => <span key={k}>{k} : <strong>{v}</strong></span>)}</div>
      {f.observations && <p className="mt-1">{f.observations}</p>}
    </div>
  );
}

function InterventionRow({ item, technicians, onChanged }: {
  item: Intervention; technicians: { id: number; name: string }[]; onChanged: () => void;
}) {
  const [edit, setEdit] = useState(false);
  const [when, setWhen] = useState(item.scheduled_at);
  const [tech, setTech] = useState(item.technician_id ?? 0);
  const [error, setError] = useState("");
  const patch = async (changes: Record<string, unknown>) => {
    setError("");
    try { await patchJSON(`/api/interventions/${item.id}`, changes); setEdit(false); onChanged(); }
    catch (e: unknown) { setError(e instanceof Error ? e.message : "Erreur."); }
  };
  const planned = item.status === "planned";
  return (
    <li className="rounded-2xl border border-gray-100 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${KIND_STYLE[item.kind]}`}>{KIND_LABELS[item.kind]}</span>
          <strong className="first-letter:uppercase">{shortDateTime(item.scheduled_at)}</strong>
          <span className="text-xs text-gray-500">· {item.technician_name ?? "—"}</span>
        </span>
        <span className="flex items-center gap-2">
          {planned && (item.client_confirmed
            ? <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><CalendarCheck size={13} /> Confirmé par le client</span>
            : <button type="button" onClick={() => patch({ client_confirmed: true })} className="rounded-lg bg-emerald-50 px-2 py-1 text-xs text-emerald-700 hover:bg-emerald-100">Client a confirmé</button>)}
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${INTERVENTION_STATUS[item.status].className}`}>{INTERVENTION_STATUS[item.status].label}</span>
        </span>
      </div>
      <p className="mt-1 text-xs text-gray-500">{item.address}{item.instructions && <> · <em>Consignes : {item.instructions}</em></>}</p>
      {item.report && <p className="mt-2 rounded-xl bg-gray-50 p-2 text-xs"><strong>Compte rendu :</strong> {item.report}</p>}
      {item.kind === "study" && <Findings item={item} />}
      {planned && (edit ? (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className={label}>Nouvelle date<input type="datetime-local" className={input} value={when} onChange={(e) => setWhen(e.target.value)} /></label>
          <label className={label}>Technicien
            <select className={input} value={tech} onChange={(e) => setTech(Number(e.target.value))}>
              {technicians.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          <button type="button" onClick={() => patch({ ...(when !== item.scheduled_at ? { scheduled_at: when } : {}), ...(tech !== item.technician_id ? { technician_id: tech } : {}) })}
            className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white">Enregistrer</button>
          <button type="button" onClick={() => setEdit(false)} className="rounded-lg bg-gray-100 px-3 py-2 text-xs">Annuler</button>
        </div>
      ) : (
        <div className="mt-2 flex gap-3 text-xs">
          <button type="button" onClick={() => setEdit(true)} className="text-blue-600 hover:underline">Déplacer / changer de technicien</button>
          <button type="button" onClick={() => { if (window.confirm("Annuler cette intervention ?")) void patch({ status: "cancelled" }); }} className="text-gray-500 hover:text-rose-600">Annuler l'intervention</button>
        </div>
      ))}
      {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
    </li>
  );
}

export default function ProjectFile({ projectId, technicians, onProjectChange }: {
  projectId: number; technicians: { id: number; name: string }[]; onProjectChange?: () => void;
}) {
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState({ kind: "call_out", summary: "", next_action_at: "" });
  const [plan, setPlan] = useState({ kind: "" as InterventionKind | "", scheduled_at: tomorrowAt(10), technician_id: 0, address: "", instructions: "", ticket_id: 0 });

  const load = useCallback(() => {
    getJSON<ProjectDetail>(`/api/projects/${projectId}/detail`).then((d) => {
      setDetail(d);
      const p = d.project;
      setPlan((current) => ({
        ...current,
        kind: current.kind || (SIGNED.includes(p.status) ? (p.status === "installed" ? "repair" : "installation") : "study"),
        address: current.address || p.site_address || p.study_request?.site_address || p.client_address || "",
      }));
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : "Erreur."));
  }, [projectId]);
  useEffect(load, [load]);
  const refresh = () => { load(); onProjectChange?.(); };

  const addNote = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    try {
      await postJSON(`/api/projects/${projectId}/interactions`, { kind: note.kind, summary: note.summary.trim(), next_action_at: note.next_action_at || null });
      setNote({ kind: "call_out", summary: "", next_action_at: "" });
      refresh();
    } catch (e: unknown) { setError(e instanceof Error ? e.message : "Erreur."); }
  };
  const planIntervention = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    try {
      await postJSON(`/api/projects/${projectId}/interventions`, {
        kind: plan.kind, scheduled_at: plan.scheduled_at, technician_id: plan.technician_id, address: plan.address.trim(),
        instructions: plan.instructions.trim(), ticket_id: plan.kind === "repair" && plan.ticket_id ? plan.ticket_id : null,
      });
      setPlan((p) => ({ ...p, instructions: "", ticket_id: 0 }));
      refresh();
    } catch (e: unknown) { setError(e instanceof Error ? e.message : "Erreur."); }
  };
  const setTicket = async (id: number, status: string) => {
    try { await patchJSON(`/api/tickets/${id}`, { status }); refresh(); } catch (e: unknown) { setError(e instanceof Error ? e.message : "Erreur."); }
  };

  if (!detail) return <p className="p-4 text-sm text-gray-400">{error || "Chargement de la fiche…"}</p>;
  const { project, interactions, interventions, tickets, other_projects } = detail;
  const signed = SIGNED.includes(project.status);
  const kinds: InterventionKind[] = signed ? ["installation", "repair"] : ["study"];
  const openTickets = tickets.filter((t) => t.status !== "resolved");
  const req = project.study_request ?? {};

  return (
    <div className="mt-4 grid gap-4 rounded-2xl bg-gray-50 p-4 xl:grid-cols-2">
      {/* Colonne 1 : demande, échanges */}
      <div className="space-y-4">
        {project.study_requested_at && (
          <section className="rounded-2xl bg-white p-4 text-sm">
            <p className="mb-2 flex items-center gap-2 font-semibold text-blue-700"><ClipboardList size={15} /> Demande d'étude gratuite · {day(project.study_requested_at)}</p>
            <p>Tél. <a href={`tel:${req.phone}`} className="font-medium text-blue-600">{req.phone}</a> · {req.site_address}
              {req.site_address && <a href={mapsLink(req.site_address)} target="_blank" rel="noopener noreferrer" className="ml-2 text-xs text-gray-500 hover:text-blue-600">carte</a>}</p>
            {req.preferred_slots && <p className="mt-1 text-gray-600">Disponibilités : {req.preferred_slots}</p>}
            {req.message && <p className="mt-1 text-gray-600">« {req.message} »</p>}
          </section>
        )}
        <section className="rounded-2xl bg-white p-4">
          <p className="mb-3 flex items-center gap-2 text-sm font-semibold"><MessageSquarePlus size={15} className="text-blue-600" /> Journal des échanges</p>
          <form onSubmit={addNote} className="space-y-2">
            <div className="grid gap-2 sm:grid-cols-[150px_1fr]">
              <select className={input} value={note.kind} onChange={(e) => setNote({ ...note, kind: e.target.value })} aria-label="Type d'échange">
                {["call_out", "call_in", "email", "sms", "meeting", "note"].map((k) => <option key={k} value={k}>{INTERACTION_LABELS[k]}</option>)}
              </select>
              <input className={input} required minLength={2} maxLength={2000} placeholder="Ex : client joint, disponible mardi matin pour l'étude"
                value={note.summary} onChange={(e) => setNote({ ...note, summary: e.target.value })} />
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className={label}>Relance (facultatif)
                <input type="datetime-local" className={input} value={note.next_action_at} onChange={(e) => setNote({ ...note, next_action_at: e.target.value })} />
              </label>
              <button type="submit" className="rounded-lg bg-gray-900 px-3 py-2 text-xs font-semibold text-white">Ajouter</button>
              {project.client_phone && <a href={`tel:${project.client_phone}`} className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700"><Phone size={13} /> Appeler {project.client_phone}</a>}
            </div>
          </form>
          <ol className="mt-4 max-h-72 space-y-2 overflow-y-auto">
            {interactions.length === 0 && <li className="text-xs text-gray-400">Aucun échange pour l'instant.</li>}
            {interactions.map((x) => (
              <li key={x.id} className={`rounded-xl p-2.5 text-xs ${x.kind === "system" ? "bg-gray-50 text-gray-500" : "bg-blue-50/50 text-gray-700"}`}>
                <p><strong>{INTERACTION_LABELS[x.kind] ?? x.kind}</strong>{x.author_name && ` · ${x.author_name}`} · {shortDateTime(x.created_at)}</p>
                <p className="mt-0.5 whitespace-pre-wrap">{x.summary}</p>
                {x.next_action_at && <p className={`mt-1 ${x.next_action_done ? "text-gray-400 line-through" : "text-amber-700"}`}>Relance : {shortDateTime(x.next_action_at)}</p>}
              </li>
            ))}
          </ol>
        </section>
      </div>

      {/* Colonne 2 : interventions, assistance, historique */}
      <div className="space-y-4">
        <section className="rounded-2xl bg-white p-4">
          <p className="mb-3 flex items-center gap-2 text-sm font-semibold"><CalendarClock size={15} className="text-blue-600" /> Interventions</p>
          <ul className="space-y-2">
            {interventions.length === 0 && <li className="text-xs text-gray-400">Aucune intervention planifiée.</li>}
            {interventions.map((i) => <InterventionRow key={i.id} item={i} technicians={technicians} onChanged={refresh} />)}
          </ul>
          {project.status !== "lost" && (
            <form onSubmit={planIntervention} className="mt-4 space-y-2 border-t border-gray-100 pt-3">
              <p className="flex items-center gap-2 text-xs font-semibold text-gray-700"><CalendarPlus size={14} /> Planifier une intervention et prévenir le technicien</p>
              <div className="grid gap-2 sm:grid-cols-3">
                <label className={label}>Type
                  <select className={input} value={plan.kind} onChange={(e) => setPlan({ ...plan, kind: e.target.value as InterventionKind })}>
                    {kinds.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
                  </select>
                </label>
                <label className={label}>Date et heure
                  <input type="datetime-local" required className={input} value={plan.scheduled_at} onChange={(e) => setPlan({ ...plan, scheduled_at: e.target.value })} />
                </label>
                <label className={label}>Technicien
                  <select required className={input} value={plan.technician_id} onChange={(e) => setPlan({ ...plan, technician_id: Number(e.target.value) })}>
                    <option value={0}>Choisir…</option>
                    {technicians.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </label>
              </div>
              <label className={label}>Adresse d'intervention
                <input required minLength={5} maxLength={200} className={input} value={plan.address} onChange={(e) => setPlan({ ...plan, address: e.target.value })} />
              </label>
              {plan.kind === "repair" && openTickets.length > 0 && (
                <label className={label}>Demande d'assistance concernée
                  <select className={input} value={plan.ticket_id} onChange={(e) => setPlan({ ...plan, ticket_id: Number(e.target.value) })}>
                    <option value={0}>—</option>
                    {openTickets.map((t) => <option key={t.id} value={t.id}>{t.subject}</option>)}
                  </select>
                </label>
              )}
              <label className={label}>Informations pour le technicien
                <textarea rows={2} maxLength={2000} className={input} placeholder="Ex : accès par le parking, demander M. Alami, tableau au sous-sol, client disponible jusqu'à 12h"
                  value={plan.instructions} onChange={(e) => setPlan({ ...plan, instructions: e.target.value })} />
              </label>
              <button type="submit" disabled={!plan.technician_id || !plan.kind}
                className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40">Planifier</button>
              {!signed && <p className="text-xs text-gray-400">L'installation se planifie après l'acceptation du devis (statut « Accepté »).</p>}
            </form>
          )}
        </section>

        <section className="rounded-2xl bg-white p-4">
          <p className="mb-3 flex items-center gap-2 text-sm font-semibold"><LifeBuoy size={15} className="text-rose-600" /> Demandes d'assistance</p>
          {tickets.length === 0 ? <p className="text-xs text-gray-400">Aucune demande.</p> : (
            <ul className="space-y-2">
              {tickets.map((t) => (
                <li key={t.id} className="rounded-xl border border-gray-100 p-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>{t.urgent && <AlertTriangle size={12} className="mr-1 inline text-rose-600" />}{t.subject}</strong>
                    <select className="rounded-lg border border-gray-200 px-2 py-1 text-xs" value={t.status} onChange={(e) => setTicket(t.id, e.target.value)} aria-label="Statut de la demande">
                      {Object.entries(TICKET_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                  </div>
                  <p className="mt-1 text-gray-600">{t.description}</p>
                  <p className="mt-1 text-gray-400">{day(t.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {other_projects.length > 0 && (
          <section className="rounded-2xl bg-white p-4 text-xs">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><History size={15} /> Autres dossiers du client</p>
            {other_projects.map((o) => (
              <p key={o.id} className="flex items-center justify-between gap-2 py-1"><span>{o.reference} · {o.building_label} · {day(o.created_at)}</span><StatusBadge status={o.status} /></p>
            ))}
          </section>
        )}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}
