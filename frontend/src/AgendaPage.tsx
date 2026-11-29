// Commercial / administrateur : rendez-vous de l'équipe, relances à faire, demandes d'assistance (SAV).
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, BellRing, CalendarCheck, CalendarDays, CheckCircle2, LifeBuoy, Phone } from "lucide-react";
import { getJSON, patchJSON } from "./api";
import {
  INTERVENTION_STATUS, KIND_LABELS, KIND_STYLE, TICKET_STATUS, isPast, isToday, shortDateTime,
  type Interaction, type Intervention, type Ticket,
} from "./crm";
import ProjectFile from "./ProjectFile";
import { day } from "./projects";

type Tab = "agenda" | "followups" | "tickets";
const card = "rounded-3xl border border-gray-100 bg-white p-6 shadow-sm";

function dayKey(iso: string) {
  return new Date(iso).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}

export default function AgendaPage({ initialTab = "agenda" }: { initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [items, setItems] = useState<Intervention[] | null>(null);
  const [followups, setFollowups] = useState<Interaction[] | null>(null);
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [technicians, setTechnicians] = useState<{ id: number; name: string }[]>([]);
  const [techFilter, setTechFilter] = useState(0);
  const [showPast, setShowPast] = useState(false);
  const [openProject, setOpenProject] = useState<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    const fail = (e: unknown) => setError(e instanceof Error ? e.message : "Erreur.");
    getJSON<Intervention[]>("/api/interventions").then(setItems).catch(fail);
    getJSON<Interaction[]>("/api/followups").then(setFollowups).catch(fail);
    getJSON<Ticket[]>("/api/tickets").then(setTickets).catch(fail);
    getJSON<{ id: number; name: string }[]>("/api/users/technicians").then(setTechnicians).catch(() => {});
  }, []);
  useEffect(load, [load]);

  const agenda = useMemo(() => {
    const list = (items ?? []).filter((i) => (showPast ? true : i.status === "planned") && (!techFilter || i.technician_id === techFilter));
    const groups = new Map<string, Intervention[]>();
    for (const i of list) {
      const key = dayKey(i.scheduled_at);
      groups.set(key, [...(groups.get(key) ?? []), i]);
    }
    return [...groups.entries()];
  }, [items, techFilter, showPast]);

  const dueFollowups = (followups ?? []).filter((f) => isPast(f.next_action_at) || isToday(f.next_action_at)).length;
  const openTickets = (tickets ?? []).filter((t) => t.status !== "resolved").length;
  const tabClass = (active: boolean) => `inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm ${active ? "bg-gray-900 text-white" : "bg-white text-gray-600 shadow-sm hover:bg-gray-50"}`;

  const confirm = async (id: number) => {
    try { await patchJSON(`/api/interventions/${id}`, { client_confirmed: true }); load(); } catch (e: unknown) { setError(e instanceof Error ? e.message : "Erreur."); }
  };
  const doneFollowup = async (id: number) => {
    try { await patchJSON(`/api/interactions/${id}`, { next_action_done: true }); load(); } catch (e: unknown) { setError(e instanceof Error ? e.message : "Erreur."); }
  };
  const fileFor = (projectId: number) => openProject === projectId && (
    <ProjectFile projectId={projectId} technicians={technicians} onProjectChange={load} />
  );
  const fileButton = (projectId: number) => (
    <button type="button" onClick={() => setOpenProject(openProject === projectId ? null : projectId)} className="text-xs font-medium text-blue-600 hover:underline">
      {openProject === projectId ? "Fermer la fiche" : "Ouvrir la fiche"}
    </button>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={tabClass(tab === "agenda")} onClick={() => setTab("agenda")}><CalendarDays size={15} /> Rendez-vous</button>
        <button type="button" className={tabClass(tab === "followups")} onClick={() => setTab("followups")}>
          <BellRing size={15} /> Relances {dueFollowups > 0 && <span className="rounded-full bg-amber-400 px-2 text-xs font-bold text-gray-900">{dueFollowups}</span>}</button>
        <button type="button" className={tabClass(tab === "tickets")} onClick={() => setTab("tickets")}>
          <LifeBuoy size={15} /> Assistance {openTickets > 0 && <span className="rounded-full bg-rose-500 px-2 text-xs font-bold text-white">{openTickets}</span>}</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      {tab === "agenda" && (
        <section className={card}>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <select className="rounded-xl border border-gray-200 px-3 py-2 text-sm" value={techFilter} onChange={(e) => setTechFilter(Number(e.target.value))} aria-label="Technicien">
              <option value={0}>Tous les techniciens</option>
              {technicians.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <label className="flex items-center gap-2 text-sm text-gray-600"><input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} /> Inclure les interventions terminées</label>
          </div>
          {items === null && <p className="text-sm text-gray-400">Chargement…</p>}
          {items && agenda.length === 0 && <p className="text-sm text-gray-500">Aucun rendez-vous. Planifiez une étude gratuite depuis la fiche d'un dossier.</p>}
          <div className="space-y-6">
            {agenda.map(([dayLabel, list]) => (
              <div key={dayLabel}>
                <p className="mb-2 text-sm font-semibold first-letter:uppercase">{dayLabel}</p>
                <ul className="space-y-2">
                  {list.map((i) => (
                    <li key={i.id} className="rounded-2xl border border-gray-100 p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex flex-wrap items-center gap-2">
                          <strong>{new Date(i.scheduled_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</strong>
                          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${KIND_STYLE[i.kind]}`}>{KIND_LABELS[i.kind]}</span>
                          <span>{i.client_name}</span><span className="text-xs text-gray-400">· {i.technician_name}</span>
                        </span>
                        <span className="flex items-center gap-2">
                          {i.status === "planned" && (i.client_confirmed
                            ? <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><CalendarCheck size={13} /> Confirmé</span>
                            : <button type="button" onClick={() => confirm(i.id)} className="rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-800 hover:bg-amber-100">À confirmer · marquer confirmé</button>)}
                          <span className={`rounded-full px-2 py-0.5 text-xs ${INTERVENTION_STATUS[i.status].className}`}>{INTERVENTION_STATUS[i.status].label}</span>
                        </span>
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-3 text-xs text-gray-500">
                        <span>{i.address}</span>
                        {i.client_phone && <a href={`tel:${i.client_phone}`} className="inline-flex items-center gap-1 text-blue-600"><Phone size={12} /> {i.client_phone}</a>}
                        {fileButton(i.project_id)}
                      </p>
                      {fileFor(i.project_id)}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === "followups" && (
        <section className={card}>
          <p className="mb-4 text-sm text-gray-500">Relances programmées depuis le journal des échanges : rappeler un client, envoyer un devis, confirmer un rendez-vous…</p>
          {followups === null && <p className="text-sm text-gray-400">Chargement…</p>}
          {followups?.length === 0 && <p className="text-sm text-gray-500">Aucune relance en attente.</p>}
          <ul className="space-y-2">
            {followups?.map((f) => {
              const late = isPast(f.next_action_at) && !isToday(f.next_action_at);
              return (
                <li key={f.id} className={`rounded-2xl border p-3 text-sm ${late ? "border-rose-200 bg-rose-50/50" : isToday(f.next_action_at) ? "border-amber-200 bg-amber-50/50" : "border-gray-100"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span><strong className={late ? "text-rose-700" : ""}>{shortDateTime(f.next_action_at)}</strong> · {f.client_name} <span className="text-xs text-gray-400">({f.reference})</span></span>
                    <button type="button" onClick={() => doneFollowup(f.id)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-xs text-emerald-700 hover:bg-emerald-100"><CheckCircle2 size={13} /> Fait</button>
                  </div>
                  <p className="mt-1 text-xs text-gray-600">{f.summary}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                    {f.client_phone && <a href={`tel:${f.client_phone}`} className="inline-flex items-center gap-1 text-blue-600"><Phone size={12} /> {f.client_phone}</a>}
                    <span className="text-gray-400">par {f.author_name}</span>
                    {fileButton(f.project_id)}
                  </p>
                  {fileFor(f.project_id)}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {tab === "tickets" && (
        <section className={card}>
          <p className="mb-4 text-sm text-gray-500">Problèmes signalés par les clients. Ouvrez la fiche pour rappeler le client et planifier un dépannage : le technicien voit l'historique de l'installation.</p>
          {tickets === null && <p className="text-sm text-gray-400">Chargement…</p>}
          {tickets?.length === 0 && <p className="text-sm text-gray-500">Aucune demande d'assistance.</p>}
          <ul className="space-y-2">
            {tickets?.map((t) => (
              <li key={t.id} className="rounded-2xl border border-gray-100 p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{t.urgent && <AlertTriangle size={14} className="mr-1 inline text-rose-600" />}<strong>{t.subject}</strong> · {t.client_name} <span className="text-xs text-gray-400">· {day(t.created_at)}</span></span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TICKET_STATUS[t.status].className}`}>{TICKET_STATUS[t.status].label}</span>
                </div>
                <p className="mt-1 text-xs text-gray-600">{t.description}</p>
                <p className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                  {t.client_phone && <a href={`tel:${t.client_phone}`} className="inline-flex items-center gap-1 text-blue-600"><Phone size={12} /> {t.client_phone}</a>}
                  {fileButton(t.project_id)}
                </p>
                {fileFor(t.project_id)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
