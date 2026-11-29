// Administrateur : compte de résultat (P&L) calculé sur les dossiers clients réels, coûts réglables,
// avancement des dossiers et activité de l'équipe (commerciaux, techniciens).
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { BarChart3, Info, PiggyBank, Settings2, TrendingDown, TrendingUp, Users, Wrench } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getJSON, patchJSON } from "./api";
import { shortDateTime } from "./crm";
import { StatusBadge } from "./MySpace";
import { PROJECT_STATUS } from "./roles";
import { fmt } from "./simulation";

type Costs = { module_cost: number; intervention_cost: number; commission_percent: number };
type Finance = {
  currency: string;
  costs: Costs;
  totals: Record<"signed_revenue" | "realized_revenue" | "material_cost" | "intervention_cost" | "commission_cost"
    | "unconverted_study_cost" | "pipeline_value" | "total_costs" | "result", number>;
  conversion: { studied: number; won: number; rate_percent: number | null };
  months: { month: string; signed: number; realized: number; costs: number }[];
  projects: {
    id: number; reference: string; client_name: string; status: string; building_label: string; city_label: string; modules: number;
    revenue: number; material_cost: number; intervention_cost: number; commission: number; margin: number; margin_percent: number | null;
  }[];
};
type Performance = {
  pipeline: Record<string, number>;
  commercials: { id: number; name: string; active: boolean; exchanges: number; calls: number; followups_pending: number }[];
  technicians: { id: number; name: string; active: boolean; planned: number; done: number; study: number; installation: number; repair: number; next: string | null }[];
  open_tickets: number;
  study_requests: number;
};

const card = "rounded-3xl border border-gray-100 bg-white p-6 shadow-sm";
const input = "mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500";
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString("fr-FR", { month: "short", year: "numeric" });

export default function FinancePage() {
  const [data, setData] = useState<Finance | null>(null);
  const [perf, setPerf] = useState<Performance | null>(null);
  const [costs, setCosts] = useState({ module_cost: "", intervention_cost: "", commission_percent: "" });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    const fail = (e: unknown) => setError(e instanceof Error ? e.message : "Erreur.");
    getJSON<Finance>("/api/admin/finance").then((d) => {
      setData(d);
      setCosts({ module_cost: String(d.costs.module_cost), intervention_cost: String(d.costs.intervention_cost), commission_percent: String(d.costs.commission_percent) });
    }).catch(fail);
    getJSON<Performance>("/api/admin/performance").then(setPerf).catch(fail);
  }, []);
  useEffect(load, [load]);

  const saveCosts = async (event: FormEvent) => {
    event.preventDefault();
    setMessage("");
    try {
      await patchJSON("/api/admin/costs", {
        module_cost: Number(costs.module_cost), intervention_cost: Number(costs.intervention_cost), commission_percent: Number(costs.commission_percent),
      });
      setMessage("Coûts enregistrés : le compte de résultat est recalculé.");
      load();
    } catch (e: unknown) { setError(e instanceof Error ? e.message : "Erreur."); }
  };

  if (error && !data) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!data) return <p className="text-sm text-gray-400">Chargement…</p>;
  const t = data.totals;
  const cur = data.currency;
  const positive = t.result >= 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Chiffre d'affaires signé", value: t.signed_revenue, hint: `dont ${fmt(t.realized_revenue, 0)} ${cur} déjà installés`, icon: TrendingUp, color: "text-blue-600" },
          { label: "Coûts totaux", value: t.total_costs, hint: "matériel, déplacements, commissions, études", icon: TrendingDown, color: "text-rose-500" },
          { label: positive ? "Bénéfice" : "Perte", value: t.result, hint: t.signed_revenue ? `marge de ${fmt(t.result / t.signed_revenue * 100, 1)} %` : "aucun devis signé", icon: PiggyBank, color: positive ? "text-emerald-600" : "text-rose-600" },
          { label: "Potentiel en cours", value: t.pipeline_value, hint: `taux de signature après étude : ${data.conversion.rate_percent ?? "—"} %`, icon: BarChart3, color: "text-gray-800" },
        ].map(({ label, value, hint, icon: Icon, color }) => (
          <div key={label} className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
            <p className="mb-3 flex items-center gap-2 text-sm text-gray-400"><Icon size={15} /> {label}</p>
            <p className={`text-2xl font-semibold ${color}`}>{fmt(value, 0)} {cur}</p>
            <p className="mt-2 text-xs text-gray-400">{hint}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[2fr_1fr]">
        <section className={card}>
          <h3 className="font-semibold">Évolution mensuelle</h3>
          <p className="mb-5 text-xs text-gray-400">Chiffre d'affaires signé et installé, coûts engagés ({cur})</p>
          {data.months.length === 0 ? <p className="text-sm text-gray-500">Aucun dossier signé pour l'instant.</p> : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.months.map((m) => ({ ...m, label: monthLabel(m.month) }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={70} tickFormatter={(v) => fmt(Number(v), 0)} />
                  <Tooltip formatter={(v, n) => [`${fmt(Number(v), 0)} ${cur}`, String(n)]} />
                  <Legend />
                  <Bar dataKey="signed" name="CA signé" fill="#2563eb" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="realized" name="CA installé" fill="#10b981" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="costs" name="Coûts" fill="#E76F6F" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <dl className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div><dt className="text-gray-400">Achat des modules</dt><dd className="font-medium">{fmt(t.material_cost, 0)} {cur}</dd></div>
            <div><dt className="text-gray-400">Déplacements techniciens</dt><dd className="font-medium">{fmt(t.intervention_cost, 0)} {cur}</dd></div>
            <div><dt className="text-gray-400">Commissions</dt><dd className="font-medium">{fmt(t.commission_cost, 0)} {cur}</dd></div>
            <div><dt className="text-gray-400">Études non converties</dt><dd className="font-medium">{fmt(t.unconverted_study_cost, 0)} {cur}</dd></div>
          </dl>
        </section>

        <form onSubmit={saveCosts} className={card}>
          <h3 className="flex items-center gap-2 font-semibold"><Settings2 size={17} className="text-blue-600" /> Coûts de l'entreprise</h3>
          <p className="mb-4 mt-1 text-xs text-gray-400">Valeurs indicatives, à remplacer par vos vrais coûts.</p>
          <div className="space-y-3">
            <label className="block text-xs text-gray-500">Prix d'achat d'un module Shelly ({cur})
              <input className={input} type="number" min="0" step="any" required value={costs.module_cost} onChange={(e) => setCosts({ ...costs, module_cost: e.target.value })} /></label>
            <label className="block text-xs text-gray-500">Coût d'une intervention (main-d'œuvre + transport, {cur})
              <input className={input} type="number" min="0" step="any" required value={costs.intervention_cost} onChange={(e) => setCosts({ ...costs, intervention_cost: e.target.value })} /></label>
            <label className="block text-xs text-gray-500">Commission commerciale (% du CA signé)
              <input className={input} type="number" min="0" max="100" step="any" required value={costs.commission_percent} onChange={(e) => setCosts({ ...costs, commission_percent: e.target.value })} /></label>
            <button type="submit" className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">Recalculer</button>
            {message && <p role="status" className="text-xs text-emerald-700">{message}</p>}
          </div>
          <p className="mt-4 flex gap-2 text-xs text-gray-400"><Info size={13} className="mt-0.5 shrink-0" />
            Chiffre d'affaires = devis acceptés (modules + pose). Chaque intervention réalisée (étude gratuite, installation, dépannage) compte comme un déplacement.</p>
        </form>
      </div>

      <section className={card}>
        <h3 className="mb-4 font-semibold">Résultat par dossier signé</h3>
        {data.projects.length === 0 ? <p className="text-sm text-gray-500">Aucun dossier signé. Le compte de résultat se remplit dès qu'un devis passe en « Accepté ».</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-gray-400">
                <tr><th className="py-2 pr-3">Dossier</th><th className="pr-3">Client</th><th className="pr-3">Étape</th><th className="pr-3 text-right">CA</th>
                  <th className="pr-3 text-right">Matériel</th><th className="pr-3 text-right">Déplacements</th><th className="pr-3 text-right">Commission</th><th className="text-right">Marge</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.projects.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 pr-3"><p className="font-medium">{p.reference}</p><p className="text-xs text-gray-400">{p.building_label} · {p.city_label} · {p.modules} modules</p></td>
                    <td className="pr-3">{p.client_name}</td>
                    <td className="pr-3"><StatusBadge status={p.status} /></td>
                    <td className="pr-3 text-right">{fmt(p.revenue, 0)}</td>
                    <td className="pr-3 text-right text-gray-500">{fmt(p.material_cost, 0)}</td>
                    <td className="pr-3 text-right text-gray-500">{fmt(p.intervention_cost, 0)}</td>
                    <td className="pr-3 text-right text-gray-500">{fmt(p.commission, 0)}</td>
                    <td className={`text-right font-medium ${p.margin >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{fmt(p.margin, 0)}{p.margin_percent !== null && <span className="ml-1 text-xs font-normal text-gray-400">({fmt(p.margin_percent, 0)} %)</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {perf && (
        <>
          <section className={card}>
            <h3 className="mb-4 font-semibold">Avancement des dossiers</h3>
            <div className="grid gap-3 sm:grid-cols-4 xl:grid-cols-8">
              {Object.entries(PROJECT_STATUS).map(([key, s]) => (
                <div key={key} className={`rounded-2xl p-3 ${s.className}`}><p className="text-xs">{s.label}</p><p className="mt-1 text-2xl font-semibold">{perf.pipeline[key] ?? 0}</p></div>
              ))}
            </div>
            <p className="mt-3 text-xs text-gray-500">{perf.study_requests} demande(s) d'étude à traiter · {perf.open_tickets} demande(s) d'assistance ouverte(s)</p>
          </section>
          <div className="grid gap-6 xl:grid-cols-2">
            <section className={card}>
              <h3 className="mb-4 flex items-center gap-2 font-semibold"><Users size={17} className="text-blue-600" /> Équipe commerciale</h3>
              {perf.commercials.length === 0 ? <p className="text-sm text-gray-500">Aucun commercial.</p> : (
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-gray-400"><tr><th className="py-2">Commercial</th><th className="text-right">Échanges</th><th className="text-right">Appels</th><th className="text-right">Relances en attente</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {perf.commercials.map((c) => (
                      <tr key={c.id}><td className="py-2">{c.name}{!c.active && <span className="ml-1 text-xs text-gray-400">(désactivé)</span>}</td>
                        <td className="text-right">{c.exchanges}</td><td className="text-right">{c.calls}</td><td className="text-right">{c.followups_pending}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            <section className={card}>
              <h3 className="mb-4 flex items-center gap-2 font-semibold"><Wrench size={17} className="text-blue-600" /> Techniciens</h3>
              {perf.technicians.length === 0 ? <p className="text-sm text-gray-500">Aucun technicien.</p> : (
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-gray-400"><tr><th className="py-2">Technicien</th><th className="text-right">À venir</th><th className="text-right">Études</th><th className="text-right">Installations</th><th className="text-right">Dépannages</th><th className="text-right">Prochaine</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {perf.technicians.map((t) => (
                      <tr key={t.id}><td className="py-2">{t.name}</td><td className="text-right">{t.planned}</td><td className="text-right">{t.study}</td>
                        <td className="text-right">{t.installation}</td><td className="text-right">{t.repair}</td><td className="text-right text-xs text-gray-500">{t.next ? shortDateTime(t.next) : "—"}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
