import type {
  CalculationResult,
  CalibrationResult,
  EmployeeProfile,
  ParsedSlipResponse,
  SimulationConfig,
  SimulationResult,
  SymbolicKbResponse,
} from "./types";

declare global {
  interface Window {
    loadPyodide?: (opts: { indexURL: string }) => Promise<any>;
  }
}

const PYODIDE_INDEX_URL = "https://cdn.jsdelivr.net/pyodide/v0.27.5/full/";

let pyodidePromise: Promise<any> | null = null;
const installedExtras = new Set<string>();

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve();
      return;
    }
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load Pyodide runtime from ${src}`));
    document.head.appendChild(s);
  });
}

async function getPyodide(): Promise<any> {
  if (pyodidePromise) return pyodidePromise;
  pyodidePromise = (async () => {
    await loadScript(`${PYODIDE_INDEX_URL}pyodide.js`);
    if (!window.loadPyodide) {
      throw new Error("Pyodide loader not found on window");
    }
    const py = await window.loadPyodide({ indexURL: PYODIDE_INDEX_URL });
    await py.loadPackage(["pydantic", "micropip"]);

    const base = import.meta.env.BASE_URL || "/";
    const res = await fetch(`${base}pybundle.json`);
    if (!res.ok) throw new Error(`Failed to load pybundle.json (${res.status})`);
    const bundle: { files: Record<string, string> } = await res.json();

    // Write bundled Python modules & Sindh rules JSON into Pyodide FS at /app/...
    for (const [relPath, content] of Object.entries(bundle.files)) {
      const fullPath = `/app/${relPath}`;
      const dir = fullPath.substring(0, fullPath.lastIndexOf("/"));
      py.FS.mkdirTree(dir);
      py.FS.writeFile(fullPath, content, { encoding: "utf8" });
    }

    await py.runPythonAsync(`
import sys, json
if "/app/backend" not in sys.path:
    sys.path.insert(0, "/app/backend")
from app.rules_loader import load_all_rules, load_rules_for_jurisdiction, reload_rules
from app.models import EmployeeProfile
from app.engine.orchestrator import (
    compare_across_jurisdictions,
    evaluate_with_scenarios,
    get_starter_presets,
)
from app.engine.calibration import calibrate_from_rules
from app.engine.monte_carlo import SimulationConfig, run_monte_carlo
from app.export_letter import generate_reconciliation_letter_html
`);
    return py;
  })();
  return pyodidePromise;
}

async function ensurePipPackage(py: any, pkg: string): Promise<void> {
  if (installedExtras.has(pkg)) return;
  await py.runPythonAsync(`
import micropip
await micropip.install("${pkg}")
`);
  installedExtras.add(pkg);
}

export async function pyFetchPresets(): Promise<EmployeeProfile[]> {
  const py = await getPyodide();
  const out: string = await py.runPythonAsync(
    `json.dumps([p.model_dump() for p in get_starter_presets()])`
  );
  return JSON.parse(out);
}

export async function pyFetchRules(): Promise<Record<string, any>> {
  const py = await getPyodide();
  const out: string = await py.runPythonAsync(`json.dumps(load_all_rules())`);
  return JSON.parse(out);
}

export async function pyFetchSymbolicKb(): Promise<SymbolicKbResponse> {
  const py = await getPyodide();
  const out: string = await py.runPythonAsync(`json.dumps(load_all_rules()["symbolic_kb"])`);
  return JSON.parse(out);
}

export async function pyFetchCalibration(): Promise<CalibrationResult> {
  const py = await getPyodide();
  const out: string = await py.runPythonAsync(
    `json.dumps(calibrate_from_rules(load_all_rules()))`
  );
  return JSON.parse(out);
}

export async function pyCalculateRetirement(
  profile: EmployeeProfile
): Promise<CalculationResult> {
  const py = await getPyodide();
  py.globals.set("_profile_json", JSON.stringify(profile));
  const out: string = await py.runPythonAsync(`
_p = EmployeeProfile.model_validate_json(_profile_json)
json.dumps(evaluate_with_scenarios(_p, load_rules_for_jurisdiction(_p.jurisdiction)))
`);
  return JSON.parse(out);
}

export async function pyCompareJurisdictions(
  profile: EmployeeProfile
): Promise<Record<string, any>> {
  const py = await getPyodide();
  py.globals.set("_profile_json", JSON.stringify(profile));
  const out: string = await py.runPythonAsync(`
_p = EmployeeProfile.model_validate_json(_profile_json)
json.dumps(compare_across_jurisdictions(_p))
`);
  return JSON.parse(out);
}

export async function pyRunMonteCarlo(
  profile: EmployeeProfile,
  config: SimulationConfig
): Promise<SimulationResult> {
  const py = await getPyodide();
  py.globals.set("_profile_json", JSON.stringify(profile));
  py.globals.set("_config_json", JSON.stringify(config));
  const out: string = await py.runPythonAsync(`
_p = EmployeeProfile.model_validate_json(_profile_json)
_c = SimulationConfig.model_validate_json(_config_json)
json.dumps(run_monte_carlo(_p, load_all_rules(), _c))
`);
  return JSON.parse(out);
}

export async function pyGenerateReconciliationLetterHtml(
  profile: EmployeeProfile
): Promise<string> {
  const py = await getPyodide();
  py.globals.set("_profile_json", JSON.stringify(profile));
  return await py.runPythonAsync(`
_p = EmployeeProfile.model_validate_json(_profile_json)
generate_reconciliation_letter_html(_p, load_all_rules())
`);
}

export async function pyBuildAuditExcelBytes(profile: EmployeeProfile): Promise<Uint8Array> {
  const py = await getPyodide();
  await ensurePipPackage(py, "openpyxl");
  py.globals.set("_profile_json", JSON.stringify(profile));
  const pyBytes = await py.runPythonAsync(`
from app.export_excel import build_audit_workbook
_p = EmployeeProfile.model_validate_json(_profile_json)
_res = evaluate_with_scenarios(_p, load_all_rules())
build_audit_workbook(_res)
`);
  const arr = pyBytes.toJs({ create_proxies: false });
  pyBytes.destroy?.();
  return new Uint8Array(arr);
}

export async function pyParseSalarySlip(file: File): Promise<ParsedSlipResponse> {
  const py = await getPyodide();
  await ensurePipPackage(py, "pypdf");
  const buf = new Uint8Array(await file.arrayBuffer());
  py.globals.set("_pdf_bytes", buf);
  const out: string = await py.runPythonAsync(`
from app.engine.slip_parser import parse_slip_pdf
_res = parse_slip_pdf(bytes(_pdf_bytes), load_all_rules()["pay_scales"])
_res.model_dump_json()
`);
  return JSON.parse(out);
}

export async function pyParseNotificationPdf(file: File): Promise<Record<string, any>> {
  const py = await getPyodide();
  await ensurePipPackage(py, "pypdf");
  const buf = new Uint8Array(await file.arrayBuffer());
  py.globals.set("_pdf_bytes", buf);
  const out: string = await py.runPythonAsync(`
from app.engine.notification_parser import parse_notification_pdf
json.dumps(parse_notification_pdf(bytes(_pdf_bytes)))
`);
  return JSON.parse(out);
}

export async function pyApplyRuleUpdate(
  payload: Record<string, any>
): Promise<Record<string, any>> {
  const py = await getPyodide();
  await ensurePipPackage(py, "pypdf");
  py.globals.set("_upd_json", JSON.stringify(payload));
  const out: string = await py.runPythonAsync(`
from app.engine.notification_parser import RuleUpdateRequest, apply_rule_update
_req = RuleUpdateRequest.model_validate_json(_upd_json)
json.dumps(apply_rule_update(_req))
`);
  return JSON.parse(out);
}
