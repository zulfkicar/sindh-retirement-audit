from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from app.engine.calibration import calibrate_from_rules
from app.engine.monte_carlo import SimulationRequest, run_monte_carlo
from app.engine.notification_parser import (
    RuleUpdateRequest,
    apply_rule_update,
    parse_notification_pdf,
)
from app.engine.orchestrator import (
    compare_across_jurisdictions,
    evaluate_with_scenarios,
    get_starter_presets,
)
from app.engine.slip_parser import MAX_PDF_BYTES, parse_slip_pdf
from app.export_excel import build_audit_workbook
from app.export_letter import generate_reconciliation_letter_html
from app.models import EmployeeProfile, ParsedSlipResponse
from app.rules_loader import (
    list_jurisdictions,
    load_all_rules,
    load_rules_for_jurisdiction,
    reload_rules,
)

app = FastAPI(
    title="Sindh Govt Retirement & GP Fund Audit API",
    version="1.0.0",
    description="Deterministic accounting engine for Govt of Sindh College Education Department retirement audit and projection.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "sindh-retirement-audit"}


@app.get("/api/rules")
def get_rules(jurisdiction: str = "sindh") -> dict:
    return load_rules_for_jurisdiction(jurisdiction)


@app.get("/api/jurisdictions")
def get_jurisdictions() -> list[dict]:
    return list_jurisdictions()


@app.post("/api/compare-jurisdictions")
def compare_jurisdictions(profile: EmployeeProfile) -> dict:
    try:
        return compare_across_jurisdictions(profile)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/kb")
def get_symbolic_kb() -> dict:
    """Standalone Symbolic AI Knowledge Base endpoint for lightweight / in-browser agents."""
    return load_all_rules()["symbolic_kb"]


@app.post("/api/rules/reload")
def refresh_rules() -> dict:
    return reload_rules()


@app.post("/api/rules/parse-notification")
async def parse_notification(file: UploadFile = File(...)) -> dict:
    try:
        pdf_bytes = await file.read(MAX_PDF_BYTES + 1)
        if len(pdf_bytes) > MAX_PDF_BYTES:
            raise ValueError("Uploaded PDF exceeds the 10 MB maximum size limit.")
        return parse_notification_pdf(pdf_bytes)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/rules/update")
def update_rules(req: RuleUpdateRequest) -> dict:
    try:
        return apply_rule_update(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/presets")
def get_presets() -> list[dict]:
    return [p.model_dump() for p in get_starter_presets()]


@app.get("/api/calibration")
def get_calibration() -> dict:
    """Empirical Vasicek AR(1) calibration on 2000-01..2025-26 Sindh GP Fund profit rates."""
    try:
        rules = load_all_rules()
        return calibrate_from_rules(rules)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/calculate")
def calculate(profile: EmployeeProfile) -> dict:
    try:
        rules = load_rules_for_jurisdiction(profile.jurisdiction)
        return evaluate_with_scenarios(profile, rules)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/simulate")
def simulate(req: SimulationRequest) -> dict:
    try:
        rules = load_rules_for_jurisdiction(req.profile.jurisdiction)
        return run_monte_carlo(req.profile, rules, req.config)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def _safe_filename_id(profile_id: str) -> str:
    cleaned = "".join(
        c if (c.isascii() and (c.isalnum() or c in "-_")) else "_"
        for c in profile_id
    )
    return cleaned or "profile"


@app.post("/api/export/excel")
def export_excel(profile: EmployeeProfile) -> Response:
    try:
        rules = load_all_rules()
        result = evaluate_with_scenarios(profile, rules)
        xlsx_bytes = build_audit_workbook(result)
        safe_id = _safe_filename_id(profile.id)
        return Response(
            content=xlsx_bytes,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={
                "Content-Disposition": f'attachment; filename="sindh_retirement_audit_{safe_id}.xlsx"'
            },
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/export/reconciliation-letter")
def export_reconciliation_letter(profile: EmployeeProfile) -> Response:
    try:
        rules = load_all_rules()
        html_str = generate_reconciliation_letter_html(profile, rules)
        safe_id = _safe_filename_id(profile.id)
        return Response(
            content=html_str,
            media_type="text/html; charset=utf-8",
            headers={
                "Content-Disposition": f'inline; filename="ag_sindh_reconciliation_{safe_id}.html"'
            },
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/parse-slip", response_model=ParsedSlipResponse)
async def parse_slip(file: UploadFile = File(...)) -> ParsedSlipResponse:
    try:
        pdf_bytes = await file.read(MAX_PDF_BYTES + 1)
        if len(pdf_bytes) > MAX_PDF_BYTES:
            raise ValueError("Uploaded PDF exceeds the 10 MB maximum size limit.")
        rules = load_all_rules()
        return parse_slip_pdf(pdf_bytes, rules["pay_scales"])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# Serve built React SPA when frontend/dist exists (e.g. inside Docker / Hugging Face Spaces)
_FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if _FRONTEND_DIST.is_dir():
    _assets_dir = _FRONTEND_DIST / "assets"
    if _assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str) -> Response:
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API route not found")
        candidate = (_FRONTEND_DIST / full_path).resolve()
        if full_path and candidate.is_file() and _FRONTEND_DIST.resolve() in candidate.parents:
            return FileResponse(str(candidate))
        return FileResponse(str(_FRONTEND_DIST / "index.html"))
