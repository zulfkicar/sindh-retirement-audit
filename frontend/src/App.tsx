import React, { useEffect, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  RotateCcw,
  Settings2,
  Sparkles,
  Users,
} from "lucide-react";
import {
  calculateRetirement,
  downloadAuditExcel,
  fetchPresets,
  fetchRules,
} from "./api";
import type { CalculationResult, EmployeeProfile } from "./types";
import { formatMonthLabel } from "./format";
import { OverviewTab } from "./components/OverviewTab";
import { DetailedAuditTab } from "./components/DetailedAuditTab";
import { GpFundAuditTab } from "./components/GpFundAuditTab";
import { LeaveAccountTab } from "./components/LeaveAccountTab";
import { SimulationTab } from "./components/SimulationTab";
import { ProfileSettingsTab } from "./components/ProfileSettingsTab";
import { RulesReferenceTab } from "./components/RulesReferenceTab";

const STORAGE_KEY = "sindh_retirement_audit_profiles_v1";

type TabId = "overview" | "detailed-audit" | "gp-audit" | "leave" | "simulate" | "settings" | "rules";

export function App() {
  const [profiles, setProfiles] = useState<EmployeeProfile[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [result, setResult] = useState<CalculationResult | null>(null);
  const [rules, setRules] = useState<Record<string, any> | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<boolean>(false);

  const activeProfile = profiles.find((p) => p.id === activeId) || profiles[0] || null;

  useEffect(() => {
    async function init() {
      try {
        setLoading(true);
        const [presets, rulesData] = await Promise.all([fetchPresets(), fetchRules()]);
        setRules(rulesData);

        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          try {
            const parsed: EmployeeProfile[] = JSON.parse(saved);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setProfiles(parsed);
              setActiveId(parsed[0].id);
              return;
            }
          } catch {
            // Fall through to presets
          }
        }
        setProfiles(presets);
        if (presets.length > 0) setActiveId(presets[0].id);
      } catch (err: any) {
        setError(
          err?.message ||
            "Unable to reach FastAPI backend on port 8000. Start the backend server first."
        );
      } finally {
        setLoading(false);
      }
    }
    init();
  }, []);

  useEffect(() => {
    if (!activeProfile) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await calculateRetirement(activeProfile);
        if (!cancelled) {
          setResult(res);
          setError(null);
        }
      } catch (err: any) {
        if (!cancelled) setError(err?.message || "Calculation error");
      }
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeProfile]);

  const handleUpdateProfile = (next: EmployeeProfile) => {
    setProfiles((prev) => {
      const updated = prev.map((p) => (p.id === next.id ? next : p));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      return updated;
    });
  };

  const handleResetPresets = async () => {
    const presets = await fetchPresets();
    localStorage.removeItem(STORAGE_KEY);
    setProfiles(presets);
    if (presets.length > 0) setActiveId(presets[0].id);
  };

  const handleExport = async () => {
    if (!activeProfile) return;
    try {
      setExporting(true);
      await downloadAuditExcel(activeProfile);
    } catch (err: any) {
      setError(err?.message || "Excel export failed");
    } finally {
      setExporting(false);
    }
  };

  const tabs: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: "overview", label: "Overview", icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: "detailed-audit", label: "Pay & Formula Audit", icon: <ClipboardCheck className="w-4 h-4" /> },
    { id: "gp-audit", label: "GP Fund Audit", icon: <FileSpreadsheet className="w-4 h-4" /> },
    { id: "leave", label: "Leave & LPR", icon: <CalendarDays className="w-4 h-4" /> },
    { id: "simulate", label: "Monte Carlo", icon: <Sparkles className="w-4 h-4" /> },
    { id: "settings", label: "Profile Inputs", icon: <Settings2 className="w-4 h-4" /> },
    { id: "rules", label: "Sindh Rules", icon: <BookOpen className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                Sindh Govt Retirement & GP Fund Audit
              </h1>
            </div>
            <p className="text-xs text-slate-500">
              Government of Sindh · BPS-1–22 Audit &amp; Projection Engine (RBPS-2026)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Parent Switcher */}
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl">
              <Users className="w-3.5 h-3.5 text-slate-400 mx-2" />
              {profiles.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActiveId(p.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors active:scale-[0.96] ${
                    p.id === activeId
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {p.relation} · {formatMonthLabel(p.retirement_ym)}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExport}
              disabled={!activeProfile || exporting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white px-3.5 py-2 text-xs font-medium hover:bg-slate-800 disabled:opacity-50 active:scale-[0.96] transition-transform"
            >
              <Download className="w-3.5 h-3.5" />
              {exporting ? "Exporting..." : "Export Audit Excel"}
            </button>

            <button
              type="button"
              onClick={handleResetPresets}
              title="Reset sample profiles"
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:text-slate-900 active:scale-[0.96] transition-transform"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tab Bar */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center gap-1 overflow-x-auto pb-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap transition-colors active:scale-[0.96] ${
                activeTab === t.id
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {error && (
          <div className="mb-5 rounded-2xl bg-rose-50 ring-1 ring-rose-200 px-4 py-3 text-sm text-rose-800">
            {error}
          </div>
        )}

        {loading || !activeProfile || !result ? (
          <div className="bg-white rounded-2xl p-10 shadow-card text-center text-sm text-slate-500">
            Initializing Sindh Retirement Audit Engine...
          </div>
        ) : (
          <>
            {activeTab === "overview" && (
              <OverviewTab
                profile={activeProfile}
                result={result}
                rules={rules}
                onUpdateProfile={handleUpdateProfile}
                onNavigateTab={(t) => setActiveTab(t as TabId)}
              />
            )}
            {activeTab === "detailed-audit" && (
              <DetailedAuditTab profile={activeProfile} result={result} />
            )}
            {activeTab === "gp-audit" && (
              <GpFundAuditTab
                profile={activeProfile}
                result={result}
                onUpdateProfile={handleUpdateProfile}
              />
            )}
            {activeTab === "leave" && (
              <LeaveAccountTab
                profile={activeProfile}
                result={result}
                onUpdateProfile={handleUpdateProfile}
              />
            )}
            {activeTab === "simulate" && <SimulationTab profile={activeProfile} />}
            {activeTab === "settings" && (
              <ProfileSettingsTab
                profile={activeProfile}
                onUpdateProfile={handleUpdateProfile}
              />
            )}
            {activeTab === "rules" && <RulesReferenceTab rules={rules} />}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
