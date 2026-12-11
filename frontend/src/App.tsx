import React, { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Bot,
  CalendarDays,
  ClipboardCheck,
  Download,
  FileJson,
  FileSpreadsheet,
  Globe2,
  LayoutDashboard,
  Plus,
  RotateCcw,
  Settings2,
  Sparkles,
  Upload,
  Users,
  X,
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
import { HouseholdTab } from "./components/HouseholdTab";
import { JurisdictionCompareTab } from "./components/JurisdictionCompareTab";
import { ProfileSettingsTab } from "./components/ProfileSettingsTab";
import { RulesReferenceTab } from "./components/RulesReferenceTab";
import {
  DEFAULT_PROJECTION_ASSUMPTIONS,
  ProfileWizardModal,
} from "./components/ProfileWizardModal";
import { AdvisorDrawer } from "./components/AdvisorDrawer";

const STORAGE_KEY = "sindh_retirement_audit_profiles_v1";
const YM_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const DOB_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isPlainObject(val: unknown): val is Record<string, any> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function deduplicateProfileId(rawId: string, usedIds: Set<string>): string {
  const cleanBase = rawId.trim() || "imported-profile";
  if (!usedIds.has(cleanBase)) {
    usedIds.add(cleanBase);
    return cleanBase;
  }
  let suffix = 2;
  while (usedIds.has(`${cleanBase}-${suffix}`)) {
    suffix += 1;
  }
  const unique = `${cleanBase}-${suffix}`;
  usedIds.add(unique);
  return unique;
}

function normalizeImportedProfile(
  raw: unknown,
  usedIds: Set<string>,
  indexLabel: string
): EmployeeProfile {
  if (!isPlainObject(raw)) {
    throw new Error(`${indexLabel}: Profile entry must be a JSON object.`);
  }

  const requiredStrings = [
    "id",
    "name",
    "date_of_birth",
    "joining_ym",
    "retirement_ym",
  ] as const;

  for (const field of requiredStrings) {
    if (typeof raw[field] !== "string" || !raw[field].trim()) {
      throw new Error(`${indexLabel}: Missing or invalid required field "${field}".`);
    }
  }

  if (!DOB_REGEX.test(raw.date_of_birth)) {
    throw new Error(`${indexLabel}: "date_of_birth" must be in YYYY-MM-DD format.`);
  }
  if (!YM_REGEX.test(raw.joining_ym)) {
    throw new Error(`${indexLabel}: "joining_ym" must be in YYYY-MM format.`);
  }
  if (!YM_REGEX.test(raw.retirement_ym)) {
    throw new Error(`${indexLabel}: "retirement_ym" must be in YYYY-MM format.`);
  }
  if (
    typeof raw.current_basic_pay !== "number" ||
    !Number.isFinite(raw.current_basic_pay) ||
    raw.current_basic_pay <= 0
  ) {
    throw new Error(
      `${indexLabel}: "current_basic_pay" must be a positive number.`
    );
  }

  const rawBps =
    typeof raw.current_bps === "number" && Number.isFinite(raw.current_bps)
      ? Math.min(22, Math.max(1, Math.round(raw.current_bps)))
      : 19;

  const deptType =
    raw.department_type === "vacation" || raw.department_type === "non_vacation"
      ? raw.department_type
      : "non_vacation";

  const asOfYm =
    typeof raw.current_pay_as_of_ym === "string" && YM_REGEX.test(raw.current_pay_as_of_ym)
      ? raw.current_pay_as_of_ym
      : "2026-12";

  const uniqueId = deduplicateProfileId(raw.id, usedIds);

  return {
    id: uniqueId,
    name: raw.name.trim(),
    relation:
      typeof raw.relation === "string" && raw.relation.trim()
        ? raw.relation.trim()
        : raw.name.trim().split(/\s+/)[0] || "Officer",
    department:
      typeof raw.department === "string" && raw.department.trim()
        ? raw.department.trim()
        : "College Education Department, Govt of Sindh",
    department_type: deptType,
    personnel_number:
      typeof raw.personnel_number === "string" ? raw.personnel_number : "",
    gpf_account_no:
      typeof raw.gpf_account_no === "string" ? raw.gpf_account_no : "",
    gpf_section:
      typeof raw.gpf_section === "string" ? raw.gpf_section : "",
    ddo_code: typeof raw.ddo_code === "string" ? raw.ddo_code : "",
    ddo_designation:
      typeof raw.ddo_designation === "string" && raw.ddo_designation.trim()
        ? raw.ddo_designation
        : "Drawing & Disbursing Officer (DDO)",
    date_of_birth: raw.date_of_birth,
    joining_ym: raw.joining_ym,
    contract_joining_ym:
      typeof raw.contract_joining_ym === "string" && YM_REGEX.test(raw.contract_joining_ym)
        ? raw.contract_joining_ym
        : null,
    retirement_ym: raw.retirement_ym,
    current_bps: rawBps,
    current_basic_pay: raw.current_basic_pay,
    current_pay_as_of_ym: asOfYm,
    additional_pensionable_pay:
      typeof raw.additional_pensionable_pay === "number" &&
      Number.isFinite(raw.additional_pensionable_pay)
        ? Math.max(0, raw.additional_pensionable_pay)
        : 0,
    senior_post_allowance:
      typeof raw.senior_post_allowance === "number" &&
      Number.isFinite(raw.senior_post_allowance)
        ? Math.max(0, raw.senior_post_allowance)
        : 0,
    ara_2023_frozen:
      typeof raw.ara_2023_frozen === "number" && Number.isFinite(raw.ara_2023_frozen)
        ? Math.max(0, raw.ara_2023_frozen)
        : 0,
    ara_2024_frozen:
      typeof raw.ara_2024_frozen === "number" && Number.isFinite(raw.ara_2024_frozen)
        ? Math.max(0, raw.ara_2024_frozen)
        : 0,
    interest_free_gp_fund: Boolean(raw.interest_free_gp_fund),
    stop_gp_deductions_months_before_retirement:
      typeof raw.stop_gp_deductions_months_before_retirement === "number" &&
      Number.isFinite(raw.stop_gp_deductions_months_before_retirement)
        ? Math.min(12, Math.max(0, Math.round(raw.stop_gp_deductions_months_before_retirement)))
        : 0,
    opening_gp_balance:
      typeof raw.opening_gp_balance === "number" && Number.isFinite(raw.opening_gp_balance)
        ? Math.max(0, raw.opening_gp_balance)
        : 0,
    bps_history: Array.isArray(raw.bps_history) ? raw.bps_history : [],
    subscription_overrides: Array.isArray(raw.subscription_overrides)
      ? raw.subscription_overrides
      : [],
    gp_advances: Array.isArray(raw.gp_advances) ? raw.gp_advances : [],
    profit_rate_overrides: isPlainObject(raw.profit_rate_overrides)
      ? raw.profit_rate_overrides
      : {},
    ag_sindh_slips: Array.isArray(raw.ag_sindh_slips) ? raw.ag_sindh_slips : [],
    leave_periods: Array.isArray(raw.leave_periods) ? raw.leave_periods : [],
    assumptions: {
      ...DEFAULT_PROJECTION_ASSUMPTIONS,
      ...(isPlainObject(raw.assumptions) ? raw.assumptions : {}),
    },
  };
}

type TabId =
  | "overview"
  | "detailed-audit"
  | "gp-audit"
  | "leave"
  | "simulate"
  | "household"
  | "compare"
  | "settings"
  | "rules";

export function App() {
  const [profiles, setProfiles] = useState<EmployeeProfile[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [result, setResult] = useState<CalculationResult | null>(null);
  const [rules, setRules] = useState<Record<string, any> | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<boolean>(false);
  const [wizardOpen, setWizardOpen] = useState<boolean>(false);
  const [advisorOpen, setAdvisorOpen] = useState<boolean>(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const activeProfile = profiles.find((p) => p.id === activeId) || profiles[0] || null;
  const advisoryCount = result?.advisories?.length ?? 0;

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

  const handleCreateProfile = (next: EmployeeProfile) => {
    setProfiles((prev) => {
      const updated = [...prev, next];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      return updated;
    });
    setActiveId(next.id);
    setError(null);
  };

  const handleDeleteProfile = (idToRemove: string) => {
    setProfiles((prev) => {
      if (prev.length <= 1) return prev;
      const updated = prev.filter((p) => p.id !== idToRemove);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      if (activeId === idToRemove && updated.length > 0) {
        setActiveId(updated[0].id);
      }
      return updated;
    });
  };

  const handleExportJson = () => {
    if (!activeProfile) return;
    const safeId = activeProfile.id.replace(/[^a-zA-Z0-9_-]/g, "_") || "profile";
    const json = JSON.stringify(activeProfile, null, 2);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sindh_profile_${safeId}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error("Invalid JSON file: could not parse JSON syntax.");
      }

      const rawList = Array.isArray(parsed) ? parsed : [parsed];
      if (rawList.length === 0) {
        throw new Error("Imported JSON array is empty.");
      }

      const usedIds = new Set(profiles.map((p) => p.id));
      const normalized = rawList.map((item, idx) =>
        normalizeImportedProfile(
          item,
          usedIds,
          rawList.length > 1 ? `Profile #${idx + 1}` : "Imported profile"
        )
      );

      setProfiles((prev) => {
        const updated = [...prev, ...normalized];
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
        return updated;
      });
      setActiveId(normalized[0].id);
      setError(null);
    } catch (err: any) {
      setError(err?.message || "Failed to import profile JSON.");
    }
  };

  const handleResetPresets = async () => {
    const presets = await fetchPresets();
    localStorage.removeItem(STORAGE_KEY);
    setProfiles(presets);
    if (presets.length > 0) setActiveId(presets[0].id);
    setError(null);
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
    { id: "household", label: "Household & Real PKR", icon: <Users className="w-4 h-4" /> },
    { id: "compare", label: "Compare Provinces", icon: <Globe2 className="w-4 h-4" /> },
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
                Pakistan Civil Service Retirement &amp; GP Fund Audit
              </h1>
              {activeProfile && (
                <select
                  aria-label="Select jurisdiction"
                  value={activeProfile.jurisdiction || "sindh"}
                  onChange={(e) =>
                    handleUpdateProfile({
                      ...activeProfile,
                      jurisdiction: e.target.value as any,
                    })
                  }
                  className="ml-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="sindh">Sindh (AG Sindh)</option>
                  <option value="federal">Federal (AGPR)</option>
                  <option value="punjab">Punjab (AG Punjab)</option>
                  <option value="kp">KP (AG KP)</option>
                  <option value="balochistan">Balochistan</option>
                </select>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Federal &amp; Provincial Audit, Neuro-Symbolic Rules &amp; Monte Carlo Engine (BPS-1 to BPS-22)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Profile Switcher */}
            <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-xl gap-0.5">
              <Users className="w-3.5 h-3.5 text-slate-400 mx-2" />
              {profiles.map((p) => {
                const isActive = p.id === activeId;
                return (
                  <div
                    key={p.id}
                    className={`inline-flex items-center rounded-lg transition-colors ${
                      isActive
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveId(p.id)}
                      className="px-2.5 py-1.5 text-xs font-medium active:scale-[0.97]"
                    >
                      {p.relation} · {formatMonthLabel(p.retirement_ym)}
                    </button>
                    {profiles.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteProfile(p.id)}
                        title={`Delete profile ${p.name}`}
                        aria-label={`Delete profile ${p.name}`}
                        className="pr-2 pl-0.5 py-1.5 text-slate-400 hover:text-rose-600 transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setWizardOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-3 py-2 text-xs font-medium hover:bg-emerald-700 active:scale-[0.96] transition-transform"
            >
              <Plus className="w-3.5 h-3.5" />
              New Employee Profile
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              disabled={!activeProfile}
              title="Export active profile as JSON"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 active:scale-[0.96] transition-transform"
            >
              <FileJson className="w-3.5 h-3.5" />
              Export JSON
            </button>

            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              title="Import EmployeeProfile JSON"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 active:scale-[0.96] transition-transform"
            >
              <Upload className="w-3.5 h-3.5" />
              Import JSON
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJson}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => setAdvisorOpen(true)}
              disabled={!activeProfile || !result}
              title="Open offline BM25 Sindh Rule Advisor"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 text-white px-3 py-2 text-xs font-medium hover:bg-indigo-700 disabled:opacity-50 active:scale-[0.96] transition-transform"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>Rule Advisor</span>
              {advisoryCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-white/20 text-[10px] font-bold tabular-nums">
                  {advisoryCount}
                </span>
              )}
            </button>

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
          <div className="mb-5 rounded-2xl bg-rose-50 ring-1 ring-rose-200 px-4 py-3 text-sm text-rose-800 flex items-center justify-between gap-3">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss error"
              className="rounded-lg p-1 text-rose-500 hover:text-rose-800 hover:bg-rose-100 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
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
            {activeTab === "household" && <HouseholdTab profiles={profiles} />}
            {activeTab === "compare" && (
              <JurisdictionCompareTab
                profile={activeProfile}
                onSelectJurisdiction={(j) =>
                  handleUpdateProfile({ ...activeProfile, jurisdiction: j })
                }
              />
            )}
            {activeTab === "settings" && (
              <ProfileSettingsTab
                profile={activeProfile}
                onUpdateProfile={handleUpdateProfile}
              />
            )}
            {activeTab === "rules" && (
              <RulesReferenceTab
                rules={rules}
                onRulesUpdated={async (updated) => {
                  setRules(updated);
                  if (activeProfile) {
                    const res = await calculateRetirement(activeProfile);
                    setResult(res);
                  }
                }}
              />
            )}
          </>
        )}
      </main>

      <ProfileWizardModal
        open={wizardOpen}
        existingIds={profiles.map((p) => p.id)}
        onClose={() => setWizardOpen(false)}
        onCreateProfile={handleCreateProfile}
      />

      <AdvisorDrawer
        open={advisorOpen}
        onClose={() => setAdvisorOpen(false)}
        profile={activeProfile}
        result={result}
        fallbackRules={rules?.symbolic_kb?.rules ?? []}
      />
    </div>
  );
}

export default App;
