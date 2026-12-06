// Fiche d'un module Shelly, calculée sur ses relevés RÉELS (toutes les 5 minutes) :
// économies, gaspillage, profil d'allumage, prévisions et pannes — comme l'étude ENSA, mais pour CE module.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { AlertTriangle, ArrowLeft, Blinds, Info, Lightbulb, LightbulbOff, Save, Wifi, WifiOff } from "lucide-react";
import { getJSON, postJSON } from "./api";

export type ShellyDevice = {
  id: string; name: string; online: boolean; channel: number; on: boolean | null; power_w: number | null; energy_kwh: number | null;
  kind?: "switch" | "cover" | "sensor"; metered?: boolean; position?: number | null;
};

type Stats = {
  readings: number; since: string | null; kind: string | null; metered: boolean;
  reference_power_w: number | null; measured_power_w?: number | null; covered_hours: number;
  baseline: { hours_per_day: number; price_per_kwh: number; power_w: number | null; occ_start: number; occ_end: number; declared: boolean };
  days: { date: string; measured_kwh: number; baseline_kwh: number | null; on_hours: number; covered_hours: number; waste_kwh: number }[];
  power_24h: { ts: string; power_w: number }[];
  hourly_profile: { hour: number; on_percent: number | null }[];
  totals: { measured_kwh: number; baseline_kwh: number; saved_kwh: number; saved_mad: number; measured_mad: number; saved_percent: number | null; on_hours_per_day: number; on_share_percent: number } | null;
  waste: { kwh: number; mad: number; hours: number; percent: number | null; by_slot: { slot: string; label: string; kwh: number }[] } | null;
  forecast: { confidence: string; based_on_hours: number; month_kwh: number; month_mad: number; year_kwh: number; year_mad: number; year_saved_kwh: number; year_saved_mad: number } | null;
  alerts: { level: "high" | "medium"; title: string; detail: string }[];
  cover: { position: number | null; moves: number; motor_kwh: number } | null;
};

const card = "rounded-3xl border border-gray-100 bg-white p-6 shadow-sm";
const input = "mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none focus:border-blue-500";
const label = "block text-xs font-medium text-gray-500";
const n = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? "–" : v.toLocaleString("fr-FR", { maximumFractionDigits: d }));
const kwh = (v: number | null | undefined) => (v !== null && v !== undefined && v < 1 ? `${n(v * 1000, 0)} Wh` : `${n(v)} kWh`);
const dayLabel = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit" });
const toNum = (s: string) => Number(s.replace(",", "."));

function Kpi({ title, value, sub, color }: { title: string; value: string; sub: string; color: string }) {
  return (
    <div className="rounded-3xl border border-gray-100 bg-white p-5 shadow-sm">
      <p className="text-sm text-gray-500">{title}</p>
      <p className={`mt-2 text-2xl font-semibold ${color}`}>{value}</p>
      <p className="text-xs text-gray-400">{sub}</p>
    </div>
  );
}

export default function ShellyModuleStats({ device, onBack }: { device: ShellyDevice; onBack: () => void }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ hours: "", price: "", power: "", start: "", end: "" });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");

  const load = useCallback(() => {
    getJSON<Stats>(`/api/shelly/devices/${encodeURIComponent(device.id)}/stats?channel=${device.channel}`)
      .then((s) => {
        setStats(s);
        setForm({ hours: String(s.baseline.hours_per_day), price: String(s.baseline.price_per_kwh), power: s.baseline.power_w ? String(s.baseline.power_w) : "",
                  start: String(s.baseline.occ_start), end: String(s.baseline.occ_end) });
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Chargement impossible."));
  }, [device.id, device.channel]);
  useEffect(load, [load]);

  const save = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true); setError(""); setSavedMsg("");
    try {
      await postJSON(`/api/shelly/devices/${encodeURIComponent(device.id)}/baseline`, {
        channel: device.channel, hours_per_day: toNum(form.hours), price_per_kwh: toNum(form.price),
        power_w: form.power.trim() ? toNum(form.power) : null, occ_start: toNum(form.start), occ_end: toNum(form.end),
      });
      setSavedMsg("Paramètres enregistrés : calcul mis à jour.");
      load();
    } catch (err) { setError(err instanceof Error ? err.message : "Enregistrement impossible."); }
    finally { setSaving(false); }
  };

  const kind = stats?.kind ?? device.kind ?? "switch";
  const t = stats?.totals;
  const daily = (stats?.days ?? []).map((d) => ({ jour: dayLabel(d.date), "Avec Shelly (réel)": d.measured_kwh, "Sans Shelly": d.baseline_kwh, "Gaspillé": d.waste_kwh }));
  const power = (stats?.power_24h ?? []).map((p) => ({ heure: new Date(p.ts).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }), W: p.power_w }));
  const profile = (stats?.hourly_profile ?? []).filter((h) => h.on_percent !== null).map((h) => ({ heure: `${h.hour}h`, "% du temps allumé": h.on_percent }));

  return (
    <div className="space-y-6">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-2 text-sm font-medium text-blue-600 hover:underline">
        <ArrowLeft size={16} /> Retour à mes modules
      </button>

      <div className={`${card} flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex items-center gap-3">
          <span className={`flex h-11 w-11 items-center justify-center rounded-full ${device.on ? "bg-amber-100 text-amber-600" : "bg-gray-100 text-gray-400"}`}>
            {kind === "cover" ? <Blinds size={20} /> : device.on ? <Lightbulb size={20} /> : <LightbulbOff size={20} />}
          </span>
          <div>
            <h2 className="text-lg font-semibold text-gray-900">{device.name}</h2>
            <p className="flex items-center gap-1 text-xs text-gray-500">
              {device.online ? <Wifi size={12} className="text-emerald-500" /> : <WifiOff size={12} className="text-rose-500" />}
              {device.online ? "En ligne" : "Hors ligne"} · {n(device.power_w, 0)} W maintenant
              {device.energy_kwh !== null && <> · compteur {n(device.energy_kwh)} kWh</>}
              {kind === "cover" && device.position != null && <> · ouvert à {n(device.position, 0)} %</>}
            </p>
          </div>
        </div>
        {stats?.since && (
          <p className="text-xs text-gray-400">
            Relevés réels depuis le {new Date(stats.since).toLocaleString("fr-FR")} · {stats.readings} relevés · {n(stats.covered_hours, 1)} h analysées
          </p>
        )}
      </div>

      {error && <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{error}</p>}
      {!stats && !error && <div className={card}>Chargement…</div>}

      {stats && stats.alerts.length > 0 && (
        <div className={card}>
          <h3 className="flex items-center gap-2 font-semibold text-gray-900"><AlertTriangle size={18} className="text-rose-500" /> Pannes et anomalies détectées</h3>
          <ul className="mt-3 space-y-2">
            {stats.alerts.map((a) => (
              <li key={a.title} className={`rounded-2xl px-4 py-3 text-sm ${a.level === "high" ? "bg-rose-50 text-rose-900" : "bg-amber-50 text-amber-900"}`}>
                <b>{a.title}</b> — {a.detail}
              </li>
            ))}
          </ul>
        </div>
      )}

      {stats && kind === "sensor" && (
        <div className={`${card} flex items-start gap-3 text-sm text-gray-600`}>
          <Info size={18} className="mt-0.5 shrink-0 text-blue-600" />
          <p>Ce module est un capteur : il ne commande aucun appareil et ne mesure pas d'énergie, il n'y a donc pas d'économie à calculer.</p>
        </div>
      )}

      {stats && kind === "cover" && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Kpi title="Position actuelle" value={`${n(stats.cover?.position ?? device.position ?? null, 0)} %`} sub="0 % = fermé · 100 % = ouvert" color="text-blue-600" />
            <Kpi title="Mouvements relevés" value={String(stats.cover?.moves ?? 0)} sub="depuis le début des relevés" color="text-gray-900" />
            <Kpi title="Énergie du moteur" value={kwh(stats.cover?.motor_kwh ?? 0)} sub="mesurée par le module" color="text-gray-900" />
          </div>
          <div className={`${card} flex items-start gap-3 text-sm text-gray-600`}>
            <Info size={18} className="mt-0.5 shrink-0 text-blue-600" />
            <p>Ce module pilote un <b>volet roulant</b>, pas un éclairage : il n'y a pas d'économie d'électricité à calculer comme pour une lampe.
              EnergyOS suit sa position, ses mouvements, la consommation de son moteur et les anomalies (surchauffe, tension, module injoignable).</p>
          </div>
        </>
      )}

      {stats && kind === "switch" && (
        <>
          <form onSubmit={save} className={card}>
            <p className="font-semibold text-gray-900">Comparaison « sans Shelly »</p>
            <p className="text-xs text-gray-500">
              « Avec Shelly » vient des relevés réels du module. « Sans Shelly » = le même appareil allumé chaque jour à partir du début d'occupation pendant vos heures habituelles, comparé sur exactement les mêmes heures que les relevés.
              {!stats.metered && " Ce module n'a pas de compteur : indiquez aussi la puissance de l'appareil (W)."}
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <label className={label}>Heures / jour sans Shelly
                <input className={input} inputMode="decimal" value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })} required />
              </label>
              <label className={label}>Puissance de l'appareil (W)
                <input className={input} inputMode="decimal" value={form.power} onChange={(e) => setForm({ ...form, power: e.target.value })}
                  placeholder={stats.measured_power_w ? `mesurée : ${n(stats.measured_power_w, 0)} W` : "ex. 60"} required={!stats.measured_power_w} />
              </label>
              <label className={label}>Prix du kWh (MAD)
                <input className={input} inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required />
              </label>
              <label className={label}>Occupation : début (h)
                <input className={input} inputMode="decimal" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} required />
              </label>
              <label className={label}>Occupation : fin (h)
                <input className={input} inputMode="decimal" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} required />
              </label>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
                <Save size={15} /> {saving ? "Calcul…" : "Recalculer"}
              </button>
              {savedMsg && <span className="text-sm text-emerald-600">{savedMsg}</span>}
            </div>
          </form>

          {!t ? (
            <div className={`${card} flex items-start gap-3 text-sm text-gray-600`}>
              <Info size={18} className="mt-0.5 shrink-0 text-blue-600" />
              <p>{!stats.reference_power_w
                ? "Indiquez la puissance de l'appareil ci-dessus : ce module n'a pas de compteur d'énergie."
                : "Les relevés de ce module viennent de commencer (un relevé toutes les 5 minutes). Les résultats apparaissent dès les premiers relevés consécutifs."}</p>
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Kpi title="Avec Shelly (réel)" value={kwh(t.measured_kwh)} sub={stats.covered_hours >= 24 ? `allumé ${n(t.on_hours_per_day, 1)} h/jour en moyenne · ${n(t.measured_mad)} MAD` : `allumé ${n(t.on_share_percent, 0)} % du temps relevé · ${n(t.measured_mad)} MAD`} color="text-blue-600" />
                <Kpi title="Sans Shelly" value={kwh(t.baseline_kwh)} sub={`allumé de ${n(stats.baseline.occ_start, 1)} h pendant ${n(stats.baseline.hours_per_day, 1)} h/jour × ${n(stats.reference_power_w, 0)} W, mêmes heures`} color="text-rose-500" />
                <Kpi title="Énergie économisée" value={kwh(t.saved_kwh)} sub={t.saved_percent !== null ? `${n(t.saved_percent, 1)} % d'économie` : "–"} color="text-emerald-600" />
                <Kpi title="Argent économisé" value={`${n(t.saved_mad)} MAD`} sub={`sur ${n(stats.covered_hours, 1)} h de relevés`} color="text-emerald-600" />
              </div>

              <div className={card}>
                <h3 className="font-semibold text-gray-900">Consommation par jour : avec Shelly (réel) et sans Shelly</h3>
                <div className="mt-4 h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={daily}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="jour" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} unit=" kWh" width={70} />
                      <Tooltip formatter={(v) => `${n(Number(v), 3)} kWh`} />
                      <Legend />
                      <Bar dataKey="Sans Shelly" fill="#e5737a" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="Avec Shelly (réel)" fill="#2563eb" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {stats.waste && (
                <div className="grid gap-6 lg:grid-cols-2">
                  <div className={card}>
                    <h3 className="font-semibold text-gray-900">Gaspillage</h3>
                    <p className="mt-1 text-xs text-gray-500">Énergie consommée hors des heures d'occupation ({n(stats.baseline.occ_start, 1)} h – {n(stats.baseline.occ_end, 1)} h en semaine), comme dans l'étude ENSA.</p>
                    <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                      <div><p className="text-xl font-semibold text-rose-500">{kwh(stats.waste.kwh)}</p><p className="text-xs text-gray-400">gaspillés</p></div>
                      <div><p className="text-xl font-semibold text-rose-500">{n(stats.waste.mad)} MAD</p><p className="text-xs text-gray-400">perdus</p></div>
                      <div><p className="text-xl font-semibold text-gray-900">{n(stats.waste.percent, 1)} %</p><p className="text-xs text-gray-400">de la conso.</p></div>
                    </div>
                    <div className="mt-4 h-44">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={stats.waste.by_slot.map((s) => ({ créneau: s.label, kWh: s.kwh }))} layout="vertical">
                          <XAxis type="number" tick={{ fontSize: 11 }} />
                          <YAxis type="category" dataKey="créneau" tick={{ fontSize: 11 }} width={170} />
                          <Tooltip formatter={(v) => `${n(Number(v), 3)} kWh`} />
                          <Bar dataKey="kWh" fill="#e5737a" radius={[0, 6, 6, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                  <div className={card}>
                    <h3 className="font-semibold text-gray-900">Profil d'allumage par heure</h3>
                    <p className="mt-1 text-xs text-gray-500">Part du temps où l'appareil était allumé, pour chaque heure de la journée (relevés réels).</p>
                    <div className="mt-4 h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={profile}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} />
                          <XAxis dataKey="heure" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} unit=" %" domain={[0, 100]} width={50} />
                          <Tooltip formatter={(v) => `${n(Number(v), 0)} %`} />
                          <Bar dataKey="% du temps allumé" fill="#f5a623" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              )}

              {stats.forecast && (
                <div className={card}>
                  <h3 className="font-semibold text-gray-900">Prévisions</h3>
                  <p className="mt-1 text-xs text-gray-500">
                    Moyenne journalière réelle projetée · basée sur {n(stats.forecast.based_on_hours, 1)} h de relevés · fiabilité <b>{stats.forecast.confidence}</b>
                    {stats.forecast.confidence !== "bonne" && " (elle augmente avec les jours de relevés)"}.
                  </p>
                  <div className="mt-4 grid gap-4 sm:grid-cols-3">
                    <Kpi title="Consommation sur 30 jours" value={`${n(stats.forecast.month_kwh, 1)} kWh`} sub={`≈ ${n(stats.forecast.month_mad)} MAD`} color="text-blue-600" />
                    <Kpi title="Consommation sur 1 an" value={`${n(stats.forecast.year_kwh, 0)} kWh`} sub={`≈ ${n(stats.forecast.year_mad, 0)} MAD`} color="text-blue-600" />
                    <Kpi title="Économie sur 1 an" value={`${n(stats.forecast.year_saved_kwh, 0)} kWh`} sub={`≈ ${n(stats.forecast.year_saved_mad, 0)} MAD`} color="text-emerald-600" />
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {stats && power.length > 1 && (
        <div className={card}>
          <h3 className="font-semibold text-gray-900">Puissance mesurée sur les dernières 24 h</h3>
          <div className="mt-4 h-60">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={power}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="heure" tick={{ fontSize: 12 }} minTickGap={30} />
                <YAxis tick={{ fontSize: 12 }} unit=" W" width={60} />
                <Tooltip formatter={(v) => `${n(Number(v), 0)} W`} />
                <Line type="stepAfter" dataKey="W" stroke="#2563eb" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
