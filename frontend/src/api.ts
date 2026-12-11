import type {
  CalculationResult,
  CalibrationResult,
  EmployeeProfile,
  ParsedSlipResponse,
  SimulationConfig,
  SimulationResult,
  SymbolicKbResponse,
} from "./types";
import {
  pyApplyRuleUpdate,
  pyBuildAuditExcelBytes,
  pyCalculateRetirement,
  pyCompareJurisdictions,
  pyFetchCalibration,
  pyFetchPresets,
  pyFetchRules,
  pyFetchSymbolicKb,
  pyGenerateReconciliationLetterHtml,
  pyParseNotificationPdf,
  pyParseSalarySlip,
  pyRunMonteCarlo,
} from "./pyodideRuntime";

const API_BASE = import.meta.env.VITE_API_BASE || "";
export const IS_STATIC_PYODIDE = import.meta.env.VITE_STATIC_PYODIDE === "true";

export async function fetchPresets(): Promise<EmployeeProfile[]> {
  if (IS_STATIC_PYODIDE) return pyFetchPresets();
  const res = await fetch(`${API_BASE}/api/presets`);
  if (!res.ok) throw new Error(`Failed to fetch presets (${res.status})`);
  return res.json();
}

export async function fetchRules(): Promise<Record<string, any>> {
  if (IS_STATIC_PYODIDE) return pyFetchRules();
  const res = await fetch(`${API_BASE}/api/rules`);
  if (!res.ok) throw new Error(`Failed to fetch rules (${res.status})`);
  return res.json();
}

export async function fetchSymbolicKb(): Promise<SymbolicKbResponse> {
  if (IS_STATIC_PYODIDE) return pyFetchSymbolicKb();
  const res = await fetch(`${API_BASE}/api/kb`);
  if (!res.ok) throw new Error(`Failed to fetch symbolic knowledge base (${res.status})`);
  return res.json();
}

export async function fetchCalibration(): Promise<CalibrationResult> {
  if (IS_STATIC_PYODIDE) return pyFetchCalibration();
  const res = await fetch(`${API_BASE}/api/calibration`);
  if (!res.ok) throw new Error(`Failed to fetch calibration (${res.status})`);
  return res.json();
}

export async function calculateRetirement(
  profile: EmployeeProfile
): Promise<CalculationResult> {
  if (IS_STATIC_PYODIDE) return pyCalculateRetirement(profile);
  const res = await fetch(`${API_BASE}/api/calculate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Calculation failed" }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function compareJurisdictions(
  profile: EmployeeProfile
): Promise<Record<string, any>> {
  if (IS_STATIC_PYODIDE) return pyCompareJurisdictions(profile);
  const res = await fetch(`${API_BASE}/api/compare-jurisdictions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Comparison failed" }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function runMonteCarloSimulation(
  profile: EmployeeProfile,
  config: SimulationConfig
): Promise<SimulationResult> {
  if (IS_STATIC_PYODIDE) return pyRunMonteCarlo(profile, config);
  const res = await fetch(`${API_BASE}/api/simulate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profile, config }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Simulation failed" }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function downloadAuditExcel(profile: EmployeeProfile): Promise<void> {
  let blob: Blob;
  if (IS_STATIC_PYODIDE) {
    const bytes = await pyBuildAuditExcelBytes(profile);
    blob = new Blob([bytes.buffer as ArrayBuffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  } else {
    const res = await fetch(`${API_BASE}/api/export/excel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    });
    if (!res.ok) throw new Error(`Failed to export Excel (${res.status})`);
    blob = await res.blob();
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `sindh_retirement_audit_${profile.id}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function parseSalarySlip(file: File): Promise<ParsedSlipResponse> {
  if (IS_STATIC_PYODIDE) return pyParseSalarySlip(file);
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch(`${API_BASE}/api/parse-slip`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) {
    const err = await res
      .json()
      .catch(() => ({ detail: `Salary slip parsing failed (${res.status})` }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function parseNotificationPdf(file: File): Promise<Record<string, any>> {
  if (IS_STATIC_PYODIDE) return pyParseNotificationPdf(file);
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch(`${API_BASE}/api/rules/parse-notification`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Notification parse failed" }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function applyRuleUpdate(
  payload: Record<string, any>
): Promise<Record<string, any>> {
  if (IS_STATIC_PYODIDE) return pyApplyRuleUpdate(payload);
  const res = await fetch(`${API_BASE}/api/rules/update`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Rule update failed" }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function openReconciliationLetter(profile: EmployeeProfile): Promise<void> {
  const popup = window.open("", "_blank");

  try {
    let html: string;
    if (IS_STATIC_PYODIDE) {
      html = await pyGenerateReconciliationLetterHtml(profile);
    } else {
      const res = await fetch(`${API_BASE}/api/export/reconciliation-letter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
      });

      if (!res.ok) {
        const err = await res
          .json()
          .catch(() => ({ detail: `Failed to generate reconciliation letter (${res.status})` }));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }
      html = await res.text();
    }

    if (popup && !popup.closed) {
      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      return;
    }

    const safeId = profile.id.replace(/[^a-zA-Z0-9_-]/g, "_") || "profile";
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ag_sindh_reconciliation_${safeId}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    if (popup && !popup.closed) {
      popup.close();
    }
    throw err;
  }
}
