// Technicien : ses interventions (étude gratuite, installation, dépannage), consignes du commercial,
// historique du client, relevé d'étude, compte rendu et clôture.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle, CalendarCheck, CalendarClock, CheckCircle2, ClipboardList, History, MapPin, MessageSquarePlus, Navigation, Phone, User, Wrench,
} from "lucide-react";
import { getJSON, patchJSON, postJSON } from "./api";
import {
  INTERACTION_LABELS, KIND_LABELS, KIND_STYLE, isToday, shortDateTime,
  type Intervention, type ProjectDetail, type Ticket,
} from "./crm";
import { APPLIANCE_LABELS, mapsLink, visitLabel } from "./projects";

const card = "rounded-3xl border border-gray-100 bg-white p-6 shadow-sm";
const input = "mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none focus:border-blue-500";
const label = "block text-xs font-medium text-gray-500";
const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));

function ClientHistory({ projectId, currentId }: { projectId: number; currentId: number }) {
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    getJSON<ProjectDetail>(`/api/projects/${projectId}/detail`).then(setDetail).catch((e: unknown) => setError(e instanceof Error ? e.message : "Erreur."));
  }, [projectId]);
  if (error) return <p className="text-xs text-red-600">{error}</p>;
  if (!detail) return <p className="text-xs text-gray-400">Chargement de l'historique…</p>;
  const past = detail.interventions.filter((i) => i.id !== currentId && i.status === "done");
  const notes = detail.interactions.filter((x) => x.kind !== "system").slice(0, 6);
  return (
    <div className="space-y-3 rounded-2xl bg-gray-50 p-4 text-xs text-gray-700">
      <p className="font-semibold">Interventions précédentes</p>
      {past.length === 0 ? <p className="text-gray-400">Aucune.</p> : past.map((i) => (
        <div key={i.id} className="rounded-xl bg-white p-2.5">
          <p><strong>{KIND_LABELS[i.kind]}</strong> · {shortDateTime(i.scheduled_at)} · {i.technician_name}</p>
          {i.report && <p className="mt-1">Compte rendu : {i.report}</p>}
          {i.findings?.observations && <p className="mt-1">Observations : {i.findings.observations}</p>}
          {i.findings?.recommended_modules != null && <p className="mt-1">Modules recommandés : {i.findings.recommended_modules}</p>}
        </div>
      ))}
      {detail.tickets.length > 0 && (
        <>
          <p className="font-semibold">Demandes d'assistance</p>
          {detail.tickets.map((t) => <p key={t.id}>• {t.subject} ({t.status === "resolved" ? "résolue" : "en cours"}) : {t.description}</p>)}
        </>
      )}
      {notes.length > 0 && (
        <>
          <p className="font-semibold">Derniers échanges avec le client</p>
          {notes.map((x) => <p key={x.id}>• {INTERACTION_LABELS[x.kind]} ({x.author_name}, {shortDateTime(x.created_at)}) : {x.summary}</p>)}
        </>
      )}
    </div>
  );
}

function InterventionCard({ item, ticket, onChanged }: { item: Intervention; ticket?: Ticket; onChanged: () => void }) {
  const [closing, setClosing] = useState(false);
  const [history, setHistory] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const [report, setReport] = useState(item.report ?? "");
  const [f, setF] = useState({
    lamps: "", avg_lamp_power_w: "", hours_per_day: "", recommended_modules: String(item.summary.modules ?? ""), electrical_board_ok: true, observations: "",
  });
  const [error, setError] = useState("");
  const done = item.status === "done";
  const today = isToday(item.scheduled_at) && !done;

  const close = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    const body: Record<string, unknown> = { status: "done", report: report.trim() };
    if (item.kind === "study") {
      body.findings = {
        lamps: num(f.lamps), avg_lamp_power_w: num(f.avg_lamp_power_w), hours_per_day: num(f.hours_per_day),
        recommended_modules: num(f.recommended_modules), electrical_board_ok: f.electrical_board_ok, observations: f.observations.trim(),
      };
    }
    try { await patchJSON(`/api/interventions/${item.id}`, body); setClosing(false); onChanged(); }
    catch (e: unknown) { setError(e instanceof Error ? e.message : "Erreur."); }
  };
  const sendNote = async (event: FormEvent) => {
    event.preventDefault();
    try { await postJSON(`/api/projects/${item.project_id}/interactions`, { kind: "note", summary: note.trim() }); setNote(""); setNoteOpen(false); }
    catch (e: unknown) { setError(e instanceof Error ? e.message : "Erreur."); }
  };

  return (
    <article className={`${card} ${done ? "opacity-80" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`rounded-2xl p-3 ${done ? "bg-emerald-50 text-emerald-600" : today ? "bg-blue-600 text-white" : "bg-blue-50 text-blue-600"}`}>
            {done ? <CheckCircle2 size={22} /> : <CalendarClock size={22} />}
          </span>
          <div>
            <p className="text-lg font-semibold first-letter:uppercase">{visitLabel(item.scheduled_at)}</p>
            <p className="text-xs text-gray-400">{today ? "Aujourd'hui · " : ""}Dossier {item.reference}</p>
          </div>
        </div>
        <span className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-3 py-1 text-xs font-medium ${KIND_STYLE[item.kind]}`}>{KIND_LABELS[item.kind]}</span>
          {!done && (item.client_confirmed
            ? <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><CalendarCheck size={13} /> Client confirmé</span>
            : <span className="text-xs text-amber-700">Non confirmé par le client</span>)}
        </span>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <div className="space-y-3 text-sm">
          <p className="flex items-start gap-2"><User size={16} className="mt-0.5 shrink-0 text-gray-400" />
            <span><strong>{item.client_name}</strong>{item.client_company && <span className="text-gray-500"> · {item.client_company}</span>}</span></p>
          {item.client_phone && <a href={`tel:${item.client_phone}`} className="flex items-center gap-2 text-blue-600 hover:underline"><Phone size={16} /> {item.client_phone}</a>}
          <div className="flex items-start gap-2"><MapPin size={16} className="mt-0.5 shrink-0 text-gray-400" />
            <div>
              <p>{item.address}</p>
              <a href={mapsLink(item.address)} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"><Navigation size={12} /> Itinéraire</a>
            </div>
          </div>
          <p className="text-xs text-gray-400">{item.summary.building_label} · {item.summary.city_label}</p>
        </div>
        <div className="space-y-3 text-sm">
          {item.instructions && (
            <p className="flex gap-2 rounded-2xl bg-amber-50 p-3 text-amber-900"><ClipboardList size={15} className="mt-0.5 shrink-0" /> <span><strong>Consignes du commercial :</strong> {item.instructions}</span></p>
          )}
          {ticket && (
            <p className="flex gap-2 rounded-2xl bg-rose-50 p-3 text-rose-900"><AlertTriangle size={15} className="mt-0.5 shrink-0" />
              <span><strong>Problème signalé :</strong> {ticket.subject}. {ticket.description}</span></p>
          )}
          <div className="rounded-2xl bg-gray-50 p-4">
            <p className="mb-2 flex items-center gap-2 font-semibold"><Wrench size={15} /> {item.kind === "study" ? "Déclaré par le client (à vérifier)" : `${item.summary.modules} module${item.summary.modules > 1 ? "s" : ""} Shelly prévus`}</p>
            <ul className="space-y-1 text-gray-600">
              {(item.request.appliances ?? []).map((a, i) => <li key={i}>• {APPLIANCE_LABELS[a.type] ?? a.type} × {a.quantity}{a.power_w ? ` (${a.power_w} W)` : ""}</li>)}
            </ul>
          </div>
        </div>
      </div>

      {done && (
        <div className="mt-4 space-y-2 text-sm">
          {item.report && <p className="rounded-2xl bg-emerald-50 p-3 text-emerald-900"><strong>Compte rendu :</strong> {item.report}</p>}
          {item.kind === "study" && item.findings?.observations && <p className="rounded-2xl bg-violet-50 p-3 text-violet-900"><strong>Relevé :</strong> {item.findings.lamps ?? "?"} lampes, {item.findings.recommended_modules ?? "?"} modules recommandés. {item.findings.observations}</p>}
        </div>
      )}

      {!done && closing && (
        <form onSubmit={close} className="mt-5 space-y-3 border-t border-gray-100 pt-4">
          {item.kind === "study" && (
            <>
              <p className="text-sm font-semibold text-violet-800">Relevé de l'étude gratuite</p>
              <div className="grid gap-3 sm:grid-cols-4">
                <label className={label}>Lampes relevées<input className={input} type="number" min="0" value={f.lamps} onChange={(e) => setF({ ...f, lamps: e.target.value })} /></label>
                <label className={label}>Puissance moyenne (W)<input className={input} type="number" min="0" step="any" value={f.avg_lamp_power_w} onChange={(e) => setF({ ...f, avg_lamp_power_w: e.target.value })} /></label>
                <label className={label}>Heures d'éclairage / jour<input className={input} type="number" min="0" max="24" step="any" value={f.hours_per_day} onChange={(e) => setF({ ...f, hours_per_day: e.target.value })} /></label>
                <label className={label}>Modules recommandés<input className={input} type="number" min="0" value={f.recommended_modules} onChange={(e) => setF({ ...f, recommended_modules: e.target.value })} /></label>
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-600"><input type="checkbox" checked={f.electrical_board_ok} onChange={(e) => setF({ ...f, electrical_board_ok: e.target.checked })} /> Tableau électrique conforme pour la pose</label>
              <label className={label}>Observations
                <textarea className={input} rows={2} maxLength={2000} placeholder="Ex : couloirs allumés 24 h/24, détecteurs de présence conseillés au sous-sol" value={f.observations} onChange={(e) => setF({ ...f, observations: e.target.value })} />
              </label>
            </>
          )}
          <label className={label}>Compte rendu {item.kind === "study" ? "pour le commercial" : "de l'intervention"}
            <textarea className={input} rows={3} maxLength={2000}
              placeholder={item.kind === "installation" ? "Ex : 8 modules posés, programmation 8h-18h testée avec le client." : item.kind === "repair" ? "Ex : module du couloir 2 reprogrammé, testé avec le client." : "Ex : client intéressé, devis à ajuster à 16 modules."}
              value={report} onChange={(e) => setReport(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"><CheckCircle2 size={16} /> Clôturer : {KIND_LABELS[item.kind].toLowerCase()} réalisée</button>
            <button type="button" onClick={() => setClosing(false)} className="rounded-xl bg-gray-100 px-4 py-2.5 text-sm text-gray-600 hover:bg-gray-200">Annuler</button>
          </div>
        </form>
      )}

      {noteOpen && (
        <form onSubmit={sendNote} className="mt-4 flex flex-wrap gap-2">
          <input className={`${input} mt-0 flex-1`} required minLength={2} maxLength={2000} placeholder="Message pour le commercial (ex : client absent, rappeler pour décaler)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="submit" className="rounded-xl bg-gray-900 px-4 py-2 text-sm font-semibold text-white">Envoyer</button>
        </form>
      )}
      {history && <div className="mt-4"><ClientHistory projectId={item.project_id} currentId={item.id} /></div>}

      <div className="mt-5 flex flex-wrap gap-2 border-t border-gray-100 pt-4">
        {!done && !closing && (
          <button type="button" onClick={() => setClosing(true)} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"><CheckCircle2 size={16} /> J'ai terminé</button>
        )}
        <button type="button" onClick={() => setHistory((v) => !v)} className="inline-flex items-center gap-2 rounded-xl bg-gray-100 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-200"><History size={15} /> {history ? "Masquer l'historique" : "Historique du client"}</button>
        <button type="button" onClick={() => setNoteOpen((v) => !v)} className="inline-flex items-center gap-2 rounded-xl bg-gray-100 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-200"><MessageSquarePlus size={15} /> Note au commercial</button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    </article>
  );
}

export default function TechnicianVisits() {
  const [items, setItems] = useState<Intervention[] | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    getJSON<Intervention[]>("/api/interventions").then(setItems).catch((e: unknown) => setError(e instanceof Error ? e.message : "Erreur."));
    getJSON<Ticket[]>("/api/tickets").then(setTickets).catch(() => {});
  }, []);
  useEffect(load, [load]);

  const upcoming = (items ?? []).filter((i) => i.status === "planned");
  const done = (items ?? []).filter((i) => i.status === "done").reverse();
  const ticketOf = (i: Intervention) => tickets.find((t) => t.id === i.ticket_id);

  return (
    <div className="space-y-6">
      <p className="text-sm text-gray-500">
        Vos interventions planifiées par l'équipe commerciale : études gratuites, installations et dépannages.
        Après chaque visite, clôturez-la avec votre relevé ou votre compte rendu.
      </p>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {items === null && !error && <p className="text-sm text-gray-400">Chargement…</p>}
      {items && upcoming.length === 0 && (
        <div className={`${card} text-center text-sm text-gray-500`}>Aucune intervention à venir. Les nouvelles interventions apparaîtront ici dès qu'elles vous seront affectées.</div>
      )}
      {upcoming.length > 0 && (
        <section className="space-y-4">
          <h3 className="font-semibold">À venir ({upcoming.length})</h3>
          {upcoming.map((i) => <InterventionCard key={i.id} item={i} ticket={ticketOf(i)} onChanged={load} />)}
        </section>
      )}
      {done.length > 0 && (
        <section className="space-y-4">
          <h3 className="font-semibold text-gray-500">Terminées ({done.length})</h3>
          {done.map((i) => <InterventionCard key={i.id} item={i} ticket={ticketOf(i)} onChanged={load} />)}
        </section>
      )}
    </div>
  );
}
