import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Briefcase, LogIn, ShieldCheck, UserPlus } from "lucide-react";
import { useAuth } from "./auth";

const inputClass = "mt-2 w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm text-gray-700 outline-none focus:border-blue-500";
const labelClass = "block text-xs font-medium text-gray-500";

type Mode = "login" | "register" | "staff";
type StaffRole = "admin" | "commercial" | "technicien";
const STAFF_ROLES: { id: StaffRole; label: string }[] = [
  { id: "admin", label: "Administrateur" },
  { id: "commercial", label: "Commercial" },
  { id: "technicien", label: "Technicien" },
];

export default function LoginPage({ onDone, onGuest }: { onDone: () => void; onGuest?: () => void }) {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<Mode>("login");
  const [staffRole, setStaffRole] = useState<StaffRole | "">("");
  const [form, setForm] = useState({ email: "", password: "", confirm: "", name: "", phone: "", company: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const update = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));
  const switchMode = (next: Mode) => { setMode(next); setError(""); setForm((f) => ({ ...f, password: "", confirm: "" })); };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (mode === "register") {
      if (form.password.length < 8) return setError("Le mot de passe doit contenir au moins 8 caractères.");
      if (form.password !== form.confirm) return setError("Les deux mots de passe sont différents.");
    }
    if (mode === "staff" && !staffRole) return setError("Choisissez votre profil.");
    setBusy(true);
    try {
      // Le profil est vérifié par le serveur : un compte staff ne passe pas par le formulaire client, et inversement.
      if (mode === "login") await login(form.email.trim(), form.password, "client");
      else if (mode === "staff") await login(form.email.trim(), form.password, staffRole as StaffRole);
      else await register({ email: form.email.trim(), password: form.password, name: form.name.trim(), phone: form.phone.trim(), company: form.company.trim() });
      onDone();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erreur inconnue.");
    } finally {
      setBusy(false);
    }
  };

  const tab = (active: boolean) =>
    `flex-1 rounded-xl px-4 py-2 text-sm font-medium transition ${active ? "bg-white text-blue-600 shadow-sm" : "text-gray-500 hover:text-gray-800"}`;

  // ---------- Espace staff : profil + e-mail + mot de passe ----------
  if (mode === "staff") {
    return (
      <div className="mx-auto max-w-md">
        <div className="rounded-3xl border border-gray-800 bg-gray-950 p-7 text-gray-100 shadow-lg">
          <button type="button" onClick={() => switchMode("login")} className="mb-5 inline-flex items-center gap-1 text-xs text-gray-400 hover:text-white">
            <ArrowLeft size={14} /> Retour à l'espace client
          </button>
          <div className="mb-6 flex items-center gap-3">
            <span className="rounded-xl bg-white/10 p-2.5"><ShieldCheck size={20} className="text-emerald-300" /></span>
            <div>
              <h3 className="font-semibold text-white">Espace staff</h3>
              <p className="text-xs text-gray-400">Administration, équipe commerciale et techniciens</p>
            </div>
          </div>
          <form onSubmit={submit} className="space-y-4">
            <label className="block text-xs font-medium text-gray-400">Je suis
              <select required value={staffRole} onChange={(e) => setStaffRole(e.target.value as StaffRole | "")}
                className="mt-2 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-sm text-white outline-none focus:border-emerald-400">
                <option value="" className="text-gray-900">Choisir mon profil…</option>
                {STAFF_ROLES.map((r) => <option key={r.id} value={r.id} className="text-gray-900">{r.label}</option>)}
              </select>
            </label>
            <label className="block text-xs font-medium text-gray-400">E-mail professionnel
              <input type="email" required maxLength={120} autoComplete="username" value={form.email} onChange={(e) => update("email", e.target.value)}
                className="mt-2 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-sm text-white outline-none focus:border-emerald-400" />
            </label>
            <label className="block text-xs font-medium text-gray-400">Mot de passe
              <input type="password" required maxLength={200} autoComplete="current-password" value={form.password} onChange={(e) => update("password", e.target.value)}
                className="mt-2 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-sm text-white outline-none focus:border-emerald-400" />
            </label>
            {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
            <button type="submit" disabled={busy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-3 text-sm font-semibold text-gray-950 hover:bg-emerald-400 disabled:opacity-50">
              <LogIn size={16} /> {busy ? "Patientez…" : "Accéder à l'espace staff"}
            </button>
          </form>
          <p className="mt-5 text-xs text-gray-500">Les comptes du personnel sont créés par l'administrateur.</p>
        </div>
      </div>
    );
  }

  // ---------- Espace client : connexion / inscription ----------
  return (
    <div className="mx-auto max-w-md">
      <div className="rounded-3xl border border-gray-100 bg-white p-7 shadow-sm">
        <div className="mb-6 flex rounded-2xl bg-gray-100 p-1" role="tablist">
          <button type="button" role="tab" aria-selected={mode === "login"} className={tab(mode === "login")} onClick={() => switchMode("login")}>Se connecter</button>
          <button type="button" role="tab" aria-selected={mode === "register"} className={tab(mode === "register")} onClick={() => switchMode("register")}>Créer un compte client</button>
        </div>
        <form onSubmit={submit} className="space-y-4">
          {mode === "register" && (
            <label className={labelClass}>Nom complet
              <input className={inputClass} required minLength={2} maxLength={80} autoComplete="name" value={form.name} onChange={(e) => update("name", e.target.value)} />
            </label>
          )}
          <label className={labelClass}>E-mail
            <input className={inputClass} type="email" required maxLength={120} autoComplete="email" value={form.email} onChange={(e) => update("email", e.target.value)} />
          </label>
          <label className={labelClass}>Mot de passe
            <input className={inputClass} type="password" required maxLength={200} autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={form.password} onChange={(e) => update("password", e.target.value)} />
          </label>
          {mode === "register" && (
            <>
              <label className={labelClass}>Confirmer le mot de passe
                <input className={inputClass} type="password" required maxLength={200} autoComplete="new-password" value={form.confirm} onChange={(e) => update("confirm", e.target.value)} />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className={labelClass}>Téléphone (facultatif)
                  <input className={inputClass} type="tel" maxLength={30} autoComplete="tel" value={form.phone} onChange={(e) => update("phone", e.target.value)} />
                </label>
                <label className={labelClass}>Société (facultatif)
                  <input className={inputClass} maxLength={80} autoComplete="organization" value={form.company} onChange={(e) => update("company", e.target.value)} />
                </label>
              </div>
            </>
          )}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <button type="submit" disabled={busy}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            {mode === "login" ? <LogIn size={16} /> : <UserPlus size={16} />}
            {busy ? "Patientez…" : mode === "login" ? "Se connecter" : "Créer mon compte"}
          </button>
        </form>
        <p className="mt-5 text-xs text-gray-400">
          {mode === "login"
            ? "Votre espace client : simulations enregistrées, devis, étude gratuite, rendez-vous et assistance."
            : "Votre compte client vous permet d'enregistrer vos simulations, de demander une étude gratuite et de suivre votre projet."}
        </p>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {onGuest && (
          <button type="button" onClick={onGuest}
            className="inline-flex items-center justify-center gap-2 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-gray-600 hover:border-blue-300 hover:text-blue-600">
            Visiter sans compte <ArrowRight size={15} />
          </button>
        )}
        <button type="button" onClick={() => switchMode("staff")}
          className={`inline-flex items-center justify-center gap-2 rounded-2xl bg-gray-950 px-4 py-3 text-sm font-medium text-white hover:bg-gray-800 ${onGuest ? "" : "sm:col-span-2"}`}>
          <Briefcase size={15} /> Espace staff
        </button>
      </div>
      {onGuest && <p className="mt-2 text-center text-xs text-gray-400">Sans compte : démonstration ENSA Fès et simulation de vos économies.</p>}
    </div>
  );
}
