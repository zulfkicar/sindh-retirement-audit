from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field
from pypdf import PdfReader

from app.rules_loader import RULES_DIR, load_all_rules, reload_rules


class RuleUpdateRequest(BaseModel):
    update_type: Literal["gp_profit_rate", "adhoc_allowance", "policy_flag"]
    notification_ref: str = Field(default="User Verified Circular", min_length=1, max_length=160)
    effective_from: str = Field(default="2026-07-01")
    # For gp_profit_rate
    fiscal_year: Optional[str] = None
    profit_rate_pct: Optional[float] = Field(default=None, ge=0.0, le=35.0)
    # For adhoc_allowance
    ara_code: Optional[str] = None
    ara_year: Optional[int] = Field(default=None, ge=2020, le=2040)
    ara_percentage: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    ara_base_scale: Optional[str] = Field(default="RBPS-2026")
    ara_bps_scope: Optional[str] = Field(default="BPS-1 to BPS-22")
    # For policy_flag (e.g., Group Insurance retirement refund enabled)
    group_insurance_retirement_refund_enabled: Optional[bool] = None
    benevolent_farewell_grant_months_basic_pay: Optional[float] = Field(default=None, ge=0.0, le=12.0)


def _extract_pdf_text(pdf_bytes: bytes) -> str:
    reader = PdfReader(BytesIO(pdf_bytes))
    parts: list[str] = []
    for page in reader.pages:
        txt = page.extract_text() or ""
        parts.append(txt)
    return "\n".join(parts)


def parse_notification_text(text: str) -> dict[str, Any]:
    """
    Deterministic extractor for Government of Sindh Finance Department circulars:
    - Annual GP Fund Mark-up / Profit Rate notifications
    - Annual Budget Ad-hoc Relief Allowance (ARA) notifications
    - Group Insurance retirement payout policy notifications
    Returns a proposed RuleUpdateRequest + before/after diff preview for human verification.
    """
    rules = load_all_rules()
    cleaned = re.sub(r"[ \t]+", " ", text)

    # Extract Notification Reference (e.g. No. FD(SR-III)3-2029/26 or FD(SR-I)08(01)/2027-28)
    ref_match = re.search(
        r"(?:No\.?\s*)?(FD\([A-Z0-9-]+\)[A-Za-z0-9()/\.-]+)", cleaned, re.IGNORECASE
    )
    notification_ref = ref_match.group(1).strip() if ref_match else "Sindh Finance Circular (Unparsed Ref)"

    # 1. Detect GP Fund Profit / Mark-up Rate notification
    if re.search(r"G\.?P\.?\s*Fund|General\s+Provident\s+Fund", cleaned, re.IGNORECASE) and re.search(
        r"mark[\s-]*up|profit\s+rate|interest\s+rate", cleaned, re.IGNORECASE
    ):
        fy = None
        for m in re.finditer(r"(20\d{2})\s*[-–/]\s*(?:20)?(\d{2})", cleaned):
            start_y = int(m.group(1))
            end_yy = int(m.group(2))
            if end_yy == (start_y + 1) % 100:
                fy = f"{start_y}-{m.group(2)}"
                break
        rate_match = re.search(r"(\d{1,2}(?:\.\d{1,2})?)\s*%", cleaned)
        rate = float(rate_match.group(1)) if rate_match else None
        prev_rate = rules["gp_fund_profit_rates"]["rates"].get(fy) if fy else None

        return {
            "detected_type": "gp_profit_rate",
            "confidence": "high" if (fy and rate is not None) else "partial",
            "notification_ref": notification_ref,
            "proposed_update": {
                "update_type": "gp_profit_rate",
                "notification_ref": notification_ref,
                "effective_from": f"{fy[:4]}-07-01" if fy else "2026-07-01",
                "fiscal_year": fy,
                "profit_rate_pct": rate,
            },
            "diff_preview": {
                "target_file": "data/sindh_rules/gp_fund_profit_rates.json",
                "field": f"rates.{fy}" if fy else "rates.<FY>",
                "before": f"{prev_rate}%" if prev_rate is not None else "Not set",
                "after": f"{rate}%" if rate is not None else "Needs manual input",
            },
            "raw_excerpt": cleaned[:400].strip(),
        }

    # 2. Detect Ad-hoc Relief Allowance (ARA) notification
    if re.search(r"Ad[\s-]*hoc\s+Relief\s+Allowance", cleaned, re.IGNORECASE):
        yr_match = re.search(r"Ad[\s-]*hoc\s+Relief\s+Allowance[\s-]*(20\d{2})", cleaned, re.IGNORECASE)
        if not yr_match:
            yr_match = re.search(r"(202[6-9]|203\d)", cleaned)
        pct_match = re.search(r"(\d{1,2}(?:\.\d{1,2})?)\s*%", cleaned)
        year = int(yr_match.group(1)) if yr_match else 2027
        pct = float(pct_match.group(1)) if pct_match else None
        code = f"ARA-{year}"
        existing = next(
            (a for a in rules["adhoc_allowances"]["allowances"] if a["code"] == code),
            None,
        )
        return {
            "detected_type": "adhoc_allowance",
            "confidence": "high" if pct is not None else "partial",
            "notification_ref": notification_ref,
            "proposed_update": {
                "update_type": "adhoc_allowance",
                "notification_ref": notification_ref,
                "effective_from": f"{year}-07-01",
                "ara_code": code,
                "ara_year": year,
                "ara_percentage": pct,
                "ara_base_scale": "RBPS-2026",
                "ara_bps_scope": "BPS-1 to BPS-22",
            },
            "diff_preview": {
                "target_file": "data/sindh_rules/adhoc_allowances.json",
                "field": f"allowances[{code}]",
                "before": f"{existing['percentage']}% ({existing['status']})" if existing else "Not set",
                "after": f"{pct}% on RBPS-2026 (active_running)" if pct is not None else "Needs manual input",
            },
            "raw_excerpt": cleaned[:400].strip(),
        }

    # 3. Detect Group Insurance retirement payout policy circular
    if re.search(r"Group\s+Insurance", cleaned, re.IGNORECASE) and re.search(
        r"retirement|superannuation|maturity|refund", cleaned, re.IGNORECASE
    ):
        prev_flag = rules["pension_and_grants"]["grants"].get(
            "group_insurance_retirement_refund_enabled", False
        )
        return {
            "detected_type": "policy_flag",
            "confidence": "partial",
            "notification_ref": notification_ref,
            "proposed_update": {
                "update_type": "policy_flag",
                "notification_ref": notification_ref,
                "effective_from": "2026-07-01",
                "group_insurance_retirement_refund_enabled": True,
            },
            "diff_preview": {
                "target_file": "data/sindh_rules/pension_and_grants.json",
                "field": "grants.group_insurance_retirement_refund_enabled",
                "before": str(prev_flag),
                "after": "True",
            },
            "raw_excerpt": cleaned[:400].strip(),
        }

    return {
        "detected_type": "unknown",
        "confidence": "low",
        "notification_ref": notification_ref,
        "proposed_update": None,
        "diff_preview": {
            "target_file": "Manual selection required",
            "field": "—",
            "before": "—",
            "after": "Could not auto-classify circular; use manual update form below.",
        },
        "raw_excerpt": cleaned[:400].strip(),
    }


def parse_notification_pdf(pdf_bytes: bytes) -> dict[str, Any]:
    text = _extract_pdf_text(pdf_bytes)
    return parse_notification_text(text)


def _write_json(path: Path, data: dict[str, Any]) -> None:
    with path.open("w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2, ensure_ascii=False)
        fh.write("\n")


def apply_rule_update(req: RuleUpdateRequest) -> dict[str, Any]:
    """
    Validates and persists a structured Sindh rule update to data/sindh_rules/*.json,
    appends an auditable entry to changelog.json, and hot-reloads the rules cache.
    """
    summary = ""

    if req.update_type == "gp_profit_rate":
        if not req.fiscal_year or not re.match(r"^\d{4}-\d{2}$", req.fiscal_year):
            raise ValueError("fiscal_year must be in YYYY-YY format (e.g. '2026-27')")
        if req.profit_rate_pct is None:
            raise ValueError("profit_rate_pct is required")
        path = RULES_DIR / "gp_fund_profit_rates.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        prev = data["rates"].get(req.fiscal_year)
        data["rates"][req.fiscal_year] = round(float(req.profit_rate_pct), 2)
        _write_json(path, data)
        summary = (
            f"Updated GP Fund profit rate for FY {req.fiscal_year}: "
            f"{prev if prev is not None else 'N/A'}% -> {req.profit_rate_pct:.2f}%"
        )

    elif req.update_type == "adhoc_allowance":
        if not req.ara_code or req.ara_percentage is None or req.ara_year is None:
            raise ValueError("ara_code, ara_year, and ara_percentage are required")
        path = RULES_DIR / "adhoc_allowances.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        entry = {
            "code": req.ara_code.strip().upper(),
            "year": req.ara_year,
            "effective_from": req.effective_from,
            "percentage": round(float(req.ara_percentage), 2),
            "base_scale": req.ara_base_scale or "RBPS-2026",
            "bps_scope": req.ara_bps_scope or "BPS-1 to BPS-22",
            "status": "active_running",
            "merged_in": None,
            "notification_ref": req.notification_ref,
        }
        allowances = [a for a in data["allowances"] if a["code"] != entry["code"]]
        allowances.append(entry)
        allowances.sort(key=lambda a: (a["year"], a["code"]))
        data["allowances"] = allowances
        _write_json(path, data)
        summary = (
            f"Recorded {entry['code']} ({entry['percentage']}% on {entry['base_scale']}) "
            f"effective {entry['effective_from']}"
        )

    elif req.update_type == "policy_flag":
        path = RULES_DIR / "pension_and_grants.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        changes: list[str] = []
        if req.group_insurance_retirement_refund_enabled is not None:
            data["grants"]["group_insurance_retirement_refund_enabled"] = (
                req.group_insurance_retirement_refund_enabled
            )
            changes.append(
                f"group_insurance_retirement_refund_enabled={req.group_insurance_retirement_refund_enabled}"
            )
        if req.benevolent_farewell_grant_months_basic_pay is not None:
            data["grants"]["benevolent_farewell_grant_months_basic_pay"] = (
                req.benevolent_farewell_grant_months_basic_pay
            )
            changes.append(
                f"benevolent_farewell_grant_months_basic_pay={req.benevolent_farewell_grant_months_basic_pay}"
            )
        if not changes:
            raise ValueError("Provide at least one policy flag to update")
        _write_json(path, data)
        summary = "Updated Sindh policy flags: " + ", ".join(changes)

    # Append to audit changelog
    cl_path = RULES_DIR / "changelog.json"
    cl_data = json.loads(cl_path.read_text(encoding="utf-8"))
    cl_entry = {
        "timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "update_type": req.update_type,
        "summary": summary,
        "notification_ref": req.notification_ref,
    }
    cl_data["entries"].insert(0, cl_entry)
    _write_json(cl_path, cl_data)

    updated_rules = reload_rules()
    return {"status": "updated", "changelog_entry": cl_entry, "rules": updated_rules}
