// Mes Shelly : le client connecte les modules déjà installés chez lui (compte Shelly Cloud),
// voit leur état en direct et peut allumer / éteindre à distance.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Cable, KeyRound, Lightbulb, LightbulbOff, Link2Off, Plug, Power, RefreshCw, Wifi, WifiOff, Zap } from "lucide-react";
import { deleteJSON, getJSON, postJSON } from "./api";

type Device = { id: string; name: string; online: boolean; channel: number; on: boolean | null; power_w: number | null; energy_kwh: number | null; kind?: string; position?: number | null };
type Status =
  | { connected: false }
  | { connected: true; server: string; connected_at: string; last_sync: string | null;
      summary: { devices: number; on: number; online: number; power_w: number }; devices: Device[] };

const card = "rounded-3xl border border-gray-100 bg-white p-6 shadow-sm";
const input = "mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700 outline-none focus:border-blue-500";
const label = "block text-xs font-medium text-gray-500";
const n = (v: number | null, d = 1) => (v === null ? "–" : v.toLocaleString("fr-FR", { maximumFractionDigits: d }));

function ConnectForm({ onDone }: { onDone: () => void }) {
  const [server, setServer] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const connect = async (payload: { server: string; auth_key?: string }) => {
    setBusy(true); setError("");
    try { await postJSON("/api/shelly/connect", payload); onDone(); }
    catch (e) { setError(e instanceof Error ? e.message : "Connexion impossible."); }
    finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void connect({ server, auth_key: key }); };

  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
      <form onSubmit={submit} className={card}>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900"><Cable size={18} className="text-blue-600" /> Connecter mes Shelly</h2>
        <p className="mt-1 text-sm text-gray-500">Vos modules sont déjà installés et visibles dans l'application Shelly ? Reliez-les à EnergyOS en deux champs.</p>
        <label className={`${label} mt-5`}>Adresse du serveur
          <input className={input} required placeholder="shelly-123-eu.shelly.cloud" value={server} onChange={(e) => setServer(e.target.value)} />
        </label>
        <label className={`${label} mt-4`}>Clé « Authorization cloud key »
          <input className={input} required type="password" autoComplete="off" placeholder="Collez la clé copiée depuis l'application Shelly" value={key} onChange={(e) => setKey(e.target.value)} />
        </label>
        {error && <p role="alert" className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{error}</p>}
        <div className="mt-5 flex flex-wrap gap-3">
          <button disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
            <Plug size={16} /> {busy ? "Connexion…" : "Connecter"}
          </button>
        </div>
        <p className="mt-4 flex items-start gap-2 text-xs text-gray-400"><KeyRound size={14} className="mt-0.5 shrink-0" />
          La clé est chiffrée sur notre serveur et n'est jamais réaffichée. Vous pouvez la révoquer à tout moment dans l'application Shelly ou déconnecter ici.</p>
      </form>
      <div className={card}>
        <h3 className="font-semibold text-gray-900">Où trouver ces informations ?</h3>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-gray-600">
          <li>Ouvrez l'application <b>Shelly</b> (ou control.shelly.cloud).</li>
          <li>Allez dans <b>Paramètres utilisateur</b> → <b>Authorization cloud key</b>.</li>
          <li>Copiez la <b>clé</b> et l'<b>adresse du serveur</b> affichées (ex. shelly-123-eu.shelly.cloud).</li>
          <li>Collez-les ici : tous les modules de votre compte apparaissent avec leur état et leur consommation.</li>
        </ol>
        <p className="mt-4 rounded-xl bg-blue-50 px-4 py-3 text-xs text-blue-900">
          Une seule clé suffit : elle donne accès à <b>tous les modules</b> du compte Shelly. Si vous changez le mot de passe
          de votre compte Shelly, la clé change aussi : générez-la à nouveau et reconnectez-vous ici.
        </p>
      </div>
    </div>
  );
}

export default function ShellyPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState<string>("");

  const load = useCallback(async (refresh = false) => {
    setLoading(true); setError("");
    try { setStatus(await getJSON<Status>(`/api/shelly${refresh ? "?refresh=true" : ""}`)); }
    catch (e) { setError(e instanceof Error ? e.message : "Chargement impossible."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!status?.connected) return;
    const timer = window.setInterval(() => void load(), 30000);
    return () => window.clearInterval(timer);
  }, [status?.connected, load]);

  const toggle = async (d: Device) => {
    const key = `${d.id}:${d.channel}`;
    setPending(key); setError("");
    try { await postJSON(`/api/shelly/devices/${encodeURIComponent(d.id)}/switch`, { channel: d.channel, on: !d.on }); await load(true); }
    catch (e) { setError(e instanceof Error ? e.message : "Commande refusée."); }
    finally { setPending(""); }
  };
  const disconnect = async () => {
    if (!window.confirm("Déconnecter votre compte Shelly d'EnergyOS ? La clé sera effacée de notre serveur.")) return;
    await deleteJSON("/api/shelly"); await load();
  };

  if (!status) return <div className={card}>{error || "Chargement…"}</div>;
  if (!status.connected) return <ConnectForm onDone={() => void load()} />;

  const s = status.summary;
  const kpis = [
    { label: "Modules", value: String(s.devices), sub: `${s.online} en ligne`, icon: Wifi, color: "text-blue-600" },
    { label: "Lampes allumées", value: String(s.on), sub: `sur ${s.devices}`, icon: Lightbulb, color: "text-amber-500" },
    { label: "Puissance actuelle", value: `${n(s.power_w, 0)} W`, sub: "toutes sorties", icon: Zap, color: "text-rose-500" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">
          Compte Shelly connecté · <b>{status.server}</b>
          {status.last_sync && <> · mis à jour {new Date(status.last_sync).toLocaleTimeString("fr-FR")}</>}
        </p>
        <div className="flex gap-2">
          <button onClick={() => void load(true)} disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60">
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Actualiser
          </button>
          <button onClick={() => void disconnect()}
            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50">
            <Link2Off size={15} /> Déconnecter
          </button>
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{error}</p>}

      <div className="grid gap-4 sm:grid-cols-3">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-3xl border border-gray-100 bg-white p-5 shadow-sm">
            <p className="flex items-center gap-2 text-sm text-gray-500"><k.icon size={16} className={k.color} /> {k.label}</p>
            <p className="mt-2 text-2xl font-semibold text-gray-900">{k.value}</p>
            <p className="text-xs text-gray-400">{k.sub}</p>
          </div>
        ))}
      </div>

      <div className={card}>
        <h2 className="font-semibold text-gray-900">Mes modules</h2>
        {status.devices.length === 0 ? (
          <p className="mt-3 text-sm text-gray-500">Aucun module trouvé sur ce compte Shelly.</p>
        ) : (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {status.devices.map((d) => {
              const key = `${d.id}:${d.channel}`;
              return (
                <div key={key} className="flex items-center justify-between gap-4 rounded-2xl border border-gray-100 p-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${d.on ? "bg-amber-100 text-amber-600" : "bg-gray-100 text-gray-400"}`}>
                      {d.on ? <Lightbulb size={18} /> : <LightbulbOff size={18} />}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-gray-900">{d.name}</p>
                      <p className="flex items-center gap-1 text-xs text-gray-500">
                        {d.online ? <Wifi size={12} className="text-emerald-500" /> : <WifiOff size={12} className="text-rose-500" />}
                        {d.online ? "En ligne" : "Hors ligne"} · {n(d.power_w, 0)} W · {n(d.energy_kwh)} kWh cumulés
                      </p>
                    </div>
                  </div>
                  {d.kind === "cover" ? (
                    <span className="shrink-0 rounded-xl bg-gray-100 px-3 py-2 text-sm font-medium text-gray-600">Volet · {n(d.position ?? null, 0)} %</span>
                  ) : d.kind === "sensor" ? (
                    <span className="shrink-0 rounded-xl bg-gray-100 px-3 py-2 text-sm font-medium text-gray-600">Capteur</span>
                  ) : (
                  <button onClick={() => void toggle(d)} disabled={pending === key || !d.online || d.on === null}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-50 ${d.on ? "bg-gray-900 text-white hover:bg-gray-800" : "bg-blue-600 text-white hover:bg-blue-700"}`}>
                    <Power size={15} /> {pending === key ? "…" : d.on ? "Éteindre" : "Allumer"}
                  </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
