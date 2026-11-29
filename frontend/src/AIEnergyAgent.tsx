import { useState } from "react";
import { Bot, LogIn, ShieldCheck, Sparkles } from "lucide-react";
import ChatPanel, { ChartView, Markdown, type AgentChart } from "./ChatPanel";
import { useAuth } from "./auth";
import { useSettings } from "./settings";

const SUGGESTIONS = [
  "Quelle salle gaspille le plus entre 12h30 et 14h30 ?",
  "Compare la consommation d'une petite salle TD et d'une salle TP",
  "Quel étage économise le plus grâce à Shelly ? Fais un graphique",
  "Consommation par jour de la semaine, avec et sans Shelly",
];

// Exemples pour les visiteurs sans compte : réponses calculées sur les données ENSA Fès (aucun appel à l'IA).
const EXAMPLES: { question: string; answer: string; chart?: AgentChart }[] = [
  {
    question: "Quel étage économise le plus grâce à Shelly ? Fais un graphique",
    answer: "**Hypothèse :** consommation d'éclairage par étage, du 1er au 21 octobre 2026, sans et avec Shelly.\n\n"
      + "- **En kWh économisés : le RDC**, avec **239,96 kWh** (767,93 → 527,97 kWh, soit 31,3 %).\n"
      + "- **En pourcentage : le 1er étage**, avec **32,9 %** (558,32 → 374,41 kWh).\n"
      + "- Sous-sol : 233,81 kWh (32,3 %) ; 2ème étage : 27,73 kWh (19,4 %).\n\n(voir le graphique ci-dessous)",
    chart: {
      type: "bar", title: "Consommation par étage (kWh)", x: "Étage", series: ["Sans Shelly (kWh)", "Avec Shelly (kWh)"],
      data: [
        { "Étage": "Sous-sol", "Sans Shelly (kWh)": 723.35, "Avec Shelly (kWh)": 489.55 },
        { "Étage": "RDC", "Sans Shelly (kWh)": 767.93, "Avec Shelly (kWh)": 527.97 },
        { "Étage": "1er Étage", "Sans Shelly (kWh)": 558.32, "Avec Shelly (kWh)": 374.41 },
        { "Étage": "2ème Étage", "Sans Shelly (kWh)": 142.84, "Avec Shelly (kWh)": 115.11 },
      ],
    },
  },
  {
    question: "Combien de kWh sont gaspillés pendant la pause de midi ?",
    answer: "**Hypothèse :** lampes allumées en mode manuel alors que Shelly les aurait éteintes, du lundi au vendredi entre 12h30 et 14h30.\n\n"
      + "Le gaspillage de la pause de midi atteint **190,88 kWh** sur la période, réparti sur les **43 salles**. "
      + "Avec Shelly, ces lampes s'éteignent automatiquement à la fin de la séance.",
  },
  {
    question: "Quelle salle gaspille le plus le soir après 18h30 ?",
    answer: "**Hypothèse :** créneau soir et nuit (18h30-8h30), du lundi au vendredi.\n\n"
      + "La salle **TD SS-G1** gaspille le plus : **24,62 kWh** (61,5 heures allumée inutilement). "
      + "Suivent l'**Amphi** (20,16 kWh) et **TD SS-G3** (19 kWh). Au total, le soir et la nuit représentent **406,02 kWh** de gaspillage.",
    chart: {
      type: "bar", title: "Gaspillage le soir et la nuit (kWh)", x: "Salle", series: ["Gaspillage (kWh)"],
      data: [
        { "Salle": "TD SS-G1", "Gaspillage (kWh)": 24.62 }, { "Salle": "Amphi", "Gaspillage (kWh)": 20.16 },
        { "Salle": "TD SS-G3", "Gaspillage (kWh)": 19.0 }, { "Salle": "TD 1E-P7", "Gaspillage (kWh)": 18.1 },
        { "Salle": "TP S6", "Gaspillage (kWh)": 16.17 },
      ],
    },
  },
  {
    question: "Consommation moyenne par jour de la semaine, avec et sans Shelly",
    answer: "**Hypothèse :** consommation moyenne d'une journée, par jour de la semaine, pour les 43 salles.\n\n"
      + "En semaine, Shelly ramène la consommation à environ **100,5 kWh par jour**, contre **129,48 à 151,54 kWh** en mode manuel "
      + "(le vendredi est le jour le plus gaspilleur). Le week-end, Shelly éteint tout (0 kWh) alors que 14,7 kWh restent consommés en manuel.",
    chart: {
      type: "line", title: "Consommation moyenne par jour (kWh)", x: "Jour", series: ["Sans Shelly (kWh)", "Avec Shelly (kWh)"],
      data: [
        { "Jour": "Lundi", "Sans Shelly (kWh)": 129.48, "Avec Shelly (kWh)": 100.48 },
        { "Jour": "Mardi", "Sans Shelly (kWh)": 142.39, "Avec Shelly (kWh)": 100.49 },
        { "Jour": "Mercredi", "Sans Shelly (kWh)": 140.72, "Avec Shelly (kWh)": 100.42 },
        { "Jour": "Jeudi", "Sans Shelly (kWh)": 137.24, "Avec Shelly (kWh)": 100.46 },
        { "Jour": "Vendredi", "Sans Shelly (kWh)": 151.54, "Avec Shelly (kWh)": 100.49 },
        { "Jour": "Samedi", "Sans Shelly (kWh)": 14.72, "Avec Shelly (kWh)": 0 },
        { "Jour": "Dimanche", "Sans Shelly (kWh)": 14.73, "Avec Shelly (kWh)": 0 },
      ],
    },
  },
];

function GuestExamples({ onSignIn }: { onSignIn?: () => void }) {
  const [open, setOpen] = useState(0);
  const example = EXAMPLES[open];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {EXAMPLES.map((e, i) => (
          <button key={e.question} type="button" onClick={() => setOpen(i)}
            className={`rounded-full border px-3 py-1.5 text-xs ${open === i ? "border-blue-600 bg-blue-50 text-blue-700" : "border-gray-200 bg-white text-gray-600 hover:border-blue-300"}`}>
            {e.question}
          </button>
        ))}
      </div>
      <div className="space-y-4 rounded-2xl bg-gray-50 p-4">
        <div className="flex justify-end">
          <p className="max-w-[85%] rounded-2xl bg-blue-600 px-4 py-2.5 text-sm text-white">{example.question}</p>
        </div>
        <div className="flex gap-3">
          <div className="mt-1 h-7 w-7 shrink-0 rounded-full bg-blue-600 p-1.5 text-white"><Bot size={16} /></div>
          <div className="max-w-[85%] rounded-2xl border border-gray-100 bg-white px-4 py-2.5 text-sm text-gray-700">
            <Markdown text={example.answer} />
            {example.chart && <ChartView chart={example.chart} />}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-blue-50 p-4">
        <p className="flex items-center gap-2 text-sm text-blue-800"><Sparkles size={16} /> Créez un compte gratuit pour poser vos propres questions à l'agent.</p>
        {onSignIn && (
          <button type="button" onClick={onSignIn} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
            <LogIn size={15} /> Se connecter / s'inscrire</button>
        )}
      </div>
    </div>
  );
}

export default function AIEnergyAgent({ onSignIn }: { onSignIn?: () => void }) {
  const { showSuggestions } = useSettings();
  const { role } = useAuth();
  const staff = role === "technicien" || role === "admin" || role === "commercial";
  return (
    <div className="mx-auto max-w-5xl">
      <section className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm">
        <div className="mb-5">
          <h3 className="font-semibold">{role === "guest" ? "Exemples de questions posées à l'agent IA" : "Posez une question sur la consommation de l'ENSA Fès"}</h3>
          <p className="mt-1 text-xs text-gray-400">
            L'agent calcule la réponse sur les vraies données de l'étude ENSA Fès et peut tracer un graphique.
            {role === "client" && " Démonstration : 5 questions par jour et par compte."}
            {staff && " Vous pouvez aussi joindre un fichier (Excel, CSV, Word) ou la photo d'une facture."}
          </p>
        </div>
        {role === "guest" ? (
          <GuestExamples onSignIn={onSignIn} />
        ) : (
          <ChatPanel
            endpoint="chat"
            allowFiles={role === "technicien" || role === "admin"}
            suggestions={showSuggestions ? SUGGESTIONS : []}
            placeholder="Ex : Quelle salle a consommé le plus d'énergie le week-end ?"
          />
        )}
        <p className="mt-4 flex gap-2 text-xs text-gray-400">
          <ShieldCheck size={14} className="mt-0.5 shrink-0 text-emerald-600" />
          Le code généré par l'IA est vérifié puis exécuté dans un environnement isolé, et chaque chiffre de la réponse est contrôlé.
        </p>
      </section>
    </div>
  );
}
