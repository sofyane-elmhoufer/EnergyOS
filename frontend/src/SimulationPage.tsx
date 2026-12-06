// Simulation (client connecté) : un onglet pour simuler, un onglet pour l'historique des simulations enregistrées.
import { useState } from "react";
import { Calculator, History } from "lucide-react";
import ClientSpace from "./ClientSpace";
import ClientProjects from "./ClientProjects";

export default function SimulationPage() {
  const [tab, setTab] = useState<"new" | "history">("new");
  const tabs = [
    { id: "new" as const, label: "Nouvelle simulation", icon: Calculator },
    { id: "history" as const, label: "Historique", icon: History },
  ];
  return (
    <div className="space-y-6">
      <div className="inline-flex rounded-2xl border border-gray-200 bg-white p-1 shadow-sm">
        {tabs.map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ${tab === t.id ? "bg-blue-600 text-white" : "text-gray-600 hover:bg-gray-50"}`}>
            <t.icon size={16} /> {t.label}
          </button>
        ))}
      </div>
      {tab === "new" ? <ClientSpace /> : <ClientProjects mode="history" onSimulate={() => setTab("new")} />}
    </div>
  );
}
