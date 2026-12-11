from __future__ import annotations

from datetime import date
from io import BytesIO
import re
from typing import Any, Optional

from pypdf import PdfReader

from app.models import ConfidenceLevel, ParsedSlipLoan, ParsedSlipResponse

MAX_PDF_BYTES = 10 * 1024 * 1024  # 10 MB

TRACKED_FIELDS: tuple[str, ...] = (
    "slip_ym",
    "scale_regime",
    "name",
    "personnel_number",
    "ddo_code",
    "gpf_account_no",
    "gpf_section",
    "date_of_birth",
    "joining_ym",
    "retirement_ym",
    "bps",
    "pay_stage",
    "basic_pay_raw",
    "basic_pay_rbps2026",
    "interest_free_gp_fund",
    "gpf_subscription",
    "gpf_balance_provisional",
    "ara_2023_frozen",
    "ara_2024_frozen",
    "active_loans_advances",
)

_MONTH_MAP: dict[str, int] = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}

# Stop capture at end-of-line or >=2 horizontal spaces followed by another SAP column label.
_COL_STOP = (
    r"(?=[ \t]{2,}(?:"
    r"[A-Za-z][A-Za-z0-9.()/&'-]*(?:[ \t][A-Za-z0-9.()/&'-]+){0,4}[ \t]*:"
    r"|(?:Pers(?:onnel)?|P\.?[ \t]*No|Emp(?:loyee)?|D\.?D\.?O|GPF|G\.?P\.?F|"
    r"Date[ \t]+of|D\.?O\.?B|DOB|Entry[ \t]+into|Pay[ \t]+Scale|Pay[ \t]+Period|"
    r"Salary[ \t]+Month|BPS|B\.?P\.?S|Basic[ \t]+Pay|Running[ \t]+Basic|"
    r"Adhoc|Ad-?hoc|ARA|Gross|Net|Total|"
    r"CNIC|Father|Designation|Department|Account|Bank|IBAN|Scale)\b"
    r")|[ \t]*(?:\n|$))"
)

_NUM_RE = re.compile(r"(?:Rs\.?\s*|PKR\s*)?([0-9]{1,3}(?:,[0-9]{2,3})+|[0-9]+)(?:\.([0-9]{1,2}))?(?!\s*/\s*\d)(?![\d%])")


def _empty_confidence() -> dict[str, ConfidenceLevel]:
    return {field: "missing" for field in TRACKED_FIELDS}


def _normalize_text(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n").replace("\xa0", " ")


def _clean_value(val: str) -> str:
    cleaned = re.sub(r"\s+", " ", val).strip(" \t:|-")
    return cleaned


def _parse_amount(raw: str) -> Optional[float]:
    if not raw:
        return None
    s = raw.replace(",", "").strip()
    try:
        return float(s)
    except ValueError:
        return None


def _extract_first_amount(fragment: str) -> Optional[float]:
    # Remove installment patterns like 12/36 and percentages like 30%
    cleaned = re.sub(r"\b\d+\s*/\s*\d+\b", " ", fragment)
    cleaned = re.sub(r"\b\d+(?:\.\d+)?\s*%", " ", cleaned)
    m = _NUM_RE.search(cleaned)
    if not m:
        return None
    whole = m.group(1).replace(",", "")
    frac = m.group(2)
    num_str = f"{whole}.{frac}" if frac is not None else whole
    try:
        return float(num_str)
    except ValueError:
        return None


def _parse_date_to_iso(raw: str) -> Optional[str]:
    s = _clean_value(raw)
    if not s:
        return None

    # YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
    m = re.match(r"^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b", s)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        try:
            return date(y, mo, d).isoformat()
        except ValueError:
            return None

    # DD.MM.YYYY or DD-MM-YYYY or DD/MM/YYYY
    m = re.match(r"^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b", s)
    if m:
        d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if mo > 12 and d <= 12:
            d, mo = mo, d
        try:
            return date(y, mo, d).isoformat()
        except ValueError:
            return None

    # DD-MMM-YYYY or DD MMM YYYY
    m = re.match(r"^(\d{1,2})[\s.-]+([A-Za-z]{3,9})[\s.,-]+(\d{4})\b", s)
    if m:
        d = int(m.group(1))
        mo = _MONTH_MAP.get(m.group(2).lower())
        y = int(m.group(3))
        if mo:
            try:
                return date(y, mo, d).isoformat()
            except ValueError:
                return None

    return None


def _parse_ym(raw: str) -> Optional[str]:
    s = _clean_value(raw)
    if not s:
        return None

    iso = _parse_date_to_iso(s)
    if iso:
        return iso[:7]

    # YYYY-MM or YYYY/MM
    m = re.match(r"^(\d{4})[-/.](\d{1,2})\b", s)
    if m:
        y, mo = int(m.group(1)), int(m.group(2))
        if 1950 <= y <= 2100 and 1 <= mo <= 12:
            return f"{y:04d}-{mo:02d}"

    # MM/YYYY or MM-YYYY
    m = re.match(r"^(\d{1,2})[-/.](\d{4})\b", s)
    if m:
        mo, y = int(m.group(1)), int(m.group(2))
        if 1950 <= y <= 2100 and 1 <= mo <= 12:
            return f"{y:04d}-{mo:02d}"

    # Month YYYY or Mon-YYYY
    m = re.match(r"^([A-Za-z]{3,9})[\s.,/-]+(\d{4})\b", s)
    if m:
        mo = _MONTH_MAP.get(m.group(1).lower())
        y = int(m.group(2))
        if mo and 1950 <= y <= 2100:
            return f"{y:04d}-{mo:02d}"

    return None


def _detect_template(text: str) -> str:
    upper = text.upper()
    if "APPM" in upper or "4.6.12.9" in upper or "ACCOUNTANT GENERAL SINDH" in upper or "AG SINDH" in upper:
        return "AG Sindh SAP APPM 4.6.12.9"
    if any(tok in upper for tok in ("SALARY STATEMENT", "PAY SLIP", "BASIC PAY", "GPF", "PERSONNEL NO")):
        return "AG Sindh SAP APPM 4.6.12.9 (Generic Match)"
    return "Unrecognized Salary Slip"


def _match_stage(pay: float, scale: dict[str, Any], tolerance: float = 10.0) -> Optional[int]:
    init = float(scale["initial"])
    inc = float(scale["increment"])
    max_stages = int(scale["stages"])
    if inc <= 0:
        return None
    raw_stage = round((pay - init) / inc)
    clamped = max(0, min(max_stages, raw_stage))
    stage_pay = init + clamped * inc
    if abs(pay - stage_pay) <= tolerance:
        return clamped
    return None


def _extract_loans(text: str) -> list[ParsedSlipLoan]:
    loan_specs: list[tuple[str, re.Pattern[str]]] = [
        ("HBA", re.compile(r"\b(?:House\s+Building\s+Advance(?:\s*\(\s*HBA\s*\))?|H\.?B\.?A\.?(?:\s+Advance)?)\b", re.IGNORECASE)),
        ("Car Advance", re.compile(r"\b(?:Motor\s*Car\s+Advance|Car\s+Advance)\b", re.IGNORECASE)),
        ("Motorcycle Advance", re.compile(r"\b(?:Motor[\s-]*Cycle\s+Advance|Motorcycle\s+Advance)\b", re.IGNORECASE)),
        ("GPF Advance", re.compile(r"\b(?:G\.?P\.?\s*F(?:und)?\.?\s*(?:Refundable\s+)?Advance(?:\s+Recovery)?)\b", re.IGNORECASE)),
    ]

    found: dict[str, ParsedSlipLoan] = {}
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        for canonical_label, pat in loan_specs:
            m = pat.search(stripped)
            if not m:
                continue
            tail = stripped[m.end() :]
            # Remove installment counters like 10/36 and percentages like 10%
            tail_clean = re.sub(r"\b\d+\s*/\s*\d+\b", " ", tail)
            tail_clean = re.sub(r"\b\d+(?:\.\d+)?\s*%", " ", tail_clean)

            bal_match = re.search(
                r"\b(?:Bal(?:ance)?|Outstanding|Rem(?:aining)?)\s*[:\-]?\s*(?:Rs\.?\s*|PKR\s*)?([0-9]{1,3}(?:,[0-9]{2,3})+|[0-9]+)(?:\.([0-9]{1,2}))?",
                tail_clean,
                re.IGNORECASE,
            )
            explicit_balance: Optional[float] = None
            if bal_match:
                whole = bal_match.group(1).replace(",", "")
                frac = bal_match.group(2)
                explicit_balance = float(f"{whole}.{frac}" if frac is not None else whole)
                tail_for_ded = tail_clean[: bal_match.start()] + " " + tail_clean[bal_match.end() :]
            else:
                tail_for_ded = tail_clean

            nums: list[float] = []
            for nm in _NUM_RE.finditer(tail_for_ded):
                whole = nm.group(1).replace(",", "")
                frac = nm.group(2)
                nums.append(float(f"{whole}.{frac}" if frac is not None else whole))

            if explicit_balance is not None:
                monthly_ded = nums[0] if nums else 0.0
                balance = explicit_balance
            elif len(nums) >= 2:
                monthly_ded = nums[0]
                balance = nums[1]
            elif len(nums) == 1:
                monthly_ded = nums[0]
                balance = 0.0
            else:
                continue

            if monthly_ded <= 0 and balance <= 0:
                continue

            if canonical_label not in found:
                found[canonical_label] = ParsedSlipLoan(
                    label=canonical_label,
                    monthly_deduction=round(monthly_ded, 2),
                    balance=round(balance, 2),
                )
    return list(found.values())


def parse_slip_text(text: str, pay_scales: dict[str, Any]) -> ParsedSlipResponse:
    confidence = _empty_confidence()
    warnings: list[str] = []

    normalized = _normalize_text(text or "")
    if not normalized.strip():
        warnings.append(
            "Extracted slip text is empty; scanned/image-only PDFs without an embedded text layer require manual entry."
        )
        return ParsedSlipResponse(
            template_detected="Scanned / Image-Only PDF",
            field_confidence=confidence,
            warnings=warnings,
        )

    template_detected = _detect_template(normalized)

    charts: dict[str, Any] = {}
    if isinstance(pay_scales, dict):
        if "charts" in pay_scales and isinstance(pay_scales["charts"], dict):
            charts = pay_scales["charts"]
        elif "pay_scales" in pay_scales and isinstance(pay_scales["pay_scales"], dict):
            charts = pay_scales["pay_scales"].get("charts", {})
        elif "RBPS-2022" in pay_scales or "RBPS-2026" in pay_scales:
            charts = pay_scales

    # 1. slip_ym
    slip_ym: Optional[str] = None
    slip_ym_patterns = [
        r"(?:Salary\s+(?:Statement\s+)?for\s+the\s+Month\s+of|For\s+the\s+Month(?:\s+of)?|Salary\s+Month|Pay\s+Month|Pay\s+Period)\s*[:\-]?\s*([A-Za-z]{3,9}[\s.,/-]+\d{4}|\d{1,2}[-/.]\d{4}|\d{4}[-/.]\d{1,2})",
        r"\bMonth\s*[:\-]\s*([A-Za-z]{3,9}[\s.,/-]+\d{4}|\d{1,2}[-/.]\d{4}|\d{4}[-/.]\d{1,2})",
    ]
    for pat in slip_ym_patterns:
        m = re.search(pat, normalized, re.IGNORECASE)
        if m:
            parsed = _parse_ym(m.group(1))
            if parsed:
                slip_ym = parsed
                confidence["slip_ym"] = "extracted"
                break

    # 2. name (avoid Father's Name, Bank Name, Office Name, DDO Name, etc.)
    name: Optional[str] = None
    name_patterns = [
        rf"(?:^|\n|\s{{2,}})(?:Employee\s+Name|Emp\.?\s*Name|Name\s+of\s+(?:the\s+)?(?:Employee|Officer))\s*[:\-]?\s*([^\n]+?){_COL_STOP}",
        rf"(?:^|\n|\s{{2,}})(?<!Father\s)(?<!Father's\s)(?<!Bank\s)(?<!Office\s)(?<!Department\s)(?<!DDO\s)(?<!Section\s)Name\s*[:\-]\s*([^\n]+?){_COL_STOP}",
    ]
    for pat in name_patterns:
        m = re.search(pat, normalized, re.IGNORECASE | re.MULTILINE)
        if m:
            cand = _clean_value(m.group(1))
            if cand and not re.match(r"^(?:of|the|employee)$", cand, re.IGNORECASE):
                name = cand
                confidence["name"] = "extracted"
                break

    # 3. personnel_number
    personnel_number: Optional[str] = None
    pers_pat = re.compile(
        r"\b(?:Personnel\s*(?:No\.?|Number|#|ID)|Pers\.?\s*No\.?|P\.?\s*No\.?)\s*[:\-]?\s*([A-Z0-9-]{4,20})\b",
        re.IGNORECASE,
    )
    m = pers_pat.search(normalized)
    if m:
        personnel_number = _clean_value(m.group(1))
        confidence["personnel_number"] = "extracted"

    # 4. ddo_code
    ddo_code: Optional[str] = None
    ddo_pat = re.compile(
        r"\b(?:D\.?D\.?O\.?\s*Code|D\.?D\.?O\.?(?:\s*No\.?)?(?!\s*(?:Name|Designation)))\s*[:\-]?\s*([A-Z0-9/-]{2,20})\b",
        re.IGNORECASE,
    )
    m = ddo_pat.search(normalized)
    if m:
        cand = _clean_value(m.group(1))
        if cand and not re.match(r"^(?:Code|No|Drawing)$", cand, re.IGNORECASE):
            ddo_code = cand
            confidence["ddo_code"] = "extracted"

    # 5. gpf_account_no
    gpf_account_no: Optional[str] = None
    gpf_acc_pat = re.compile(
        r"\b(?:G\.?P\.?\s*F(?:und)?\.?\s*(?:A/?C|Account)\s*(?:No\.?|Number)?|G\.?P\.?\s*Fund\s*No\.?)\s*[:\-]?\s*([A-Z0-9/-]{3,30})\b",
        re.IGNORECASE,
    )
    m = gpf_acc_pat.search(normalized)
    if m:
        cand = _clean_value(m.group(1))
        if cand and cand.lower() not in {"section", "interest", "balance", "subscription", "advance"}:
            gpf_account_no = cand
            confidence["gpf_account_no"] = "extracted"

    # 6. gpf_section
    gpf_section: Optional[str] = None
    gpf_sec_pat = re.compile(
        rf"\bG\.?P\.?\s*F(?:und)?\.?\s*Section\s*[:\-]?\s*([^\n]+?){_COL_STOP}",
        re.IGNORECASE,
    )
    m = gpf_sec_pat.search(normalized)
    if m:
        cand = _clean_value(m.group(1))
        if cand:
            gpf_section = cand
            confidence["gpf_section"] = "extracted"

    # 7. date_of_birth -> YYYY-MM-DD and inferred retirement_ym (DOB + 60y)
    date_of_birth: Optional[str] = None
    retirement_ym: Optional[str] = None
    dob_pat = re.compile(
        r"\b(?:Date\s*of\s*Birth|Birth\s*Date|D\.?O\.?B\.?)\s*[:\-]?\s*(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|\d{1,2}[\s.-]+[A-Za-z]{3,9}[\s.,-]+\d{4})\b",
        re.IGNORECASE,
    )
    m = dob_pat.search(normalized)
    if m:
        parsed_dob = _parse_date_to_iso(m.group(1))
        if parsed_dob:
            date_of_birth = parsed_dob
            confidence["date_of_birth"] = "extracted"
            dob_obj = date.fromisoformat(parsed_dob)
            retirement_ym = f"{dob_obj.year + 60:04d}-{dob_obj.month:02d}"
            confidence["retirement_ym"] = "inferred"

    # 8. joining_ym -> YYYY-MM
    joining_ym: Optional[str] = None
    doj_pat = re.compile(
        r"\b(?:Entry\s*into\s*(?:Govt\.?|Government)?\s*Service|Date\s*of\s*Entry(?:\s*into\s*(?:Govt\.?\s*)?Service)?|Date\s*of\s*Joining|Joining\s*Date|D\.?O\.?J\.?)\s*[:\-]?\s*(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|\d{1,2}[\s.-]+[A-Za-z]{3,9}[\s.,-]+\d{4}|\d{4}[-/.]\d{1,2}|\d{1,2}[-/.]\d{4}|[A-Za-z]{3,9}[\s.,/-]+\d{4})\b",
        re.IGNORECASE,
    )
    m = doj_pat.search(normalized)
    if m:
        parsed_doj = _parse_ym(m.group(1))
        if parsed_doj:
            joining_ym = parsed_doj
            confidence["joining_ym"] = "extracted"

    # 9. bps (1..22)
    bps: Optional[int] = None
    bps_patterns = [
        r"\b(?:Pay\s*Scale|Basic\s*Pay\s*Scale|BPS|B\.?P\.?S\.?|Grade)\s*[:\-]?\s*(?:BPS|B|Grade|Scale)?[\s:-]*0?(\d{1,2})\b",
        r"\bBPS[\s:-]*0?(\d{1,2})\b",
    ]
    for pat in bps_patterns:
        m = re.search(pat, normalized, re.IGNORECASE)
        if m:
            val = int(m.group(1))
            if 1 <= val <= 22:
                bps = val
                confidence["bps"] = "extracted"
                break

    # 10. basic_pay_raw
    basic_pay_raw: Optional[float] = None
    basic_pay_patterns = [
        rf"\b(?:Running\s*Basic\s*Pay|Basic\s*Pay(?!\s*Scale))\s*[:\-]?\s*([^\n]+?){_COL_STOP}",
    ]
    for pat in basic_pay_patterns:
        for m in re.finditer(pat, normalized, re.IGNORECASE):
            cand_frag = m.group(1)
            # Skip if fragment starts with BPS-XX
            if re.match(r"^\s*(?:BPS|Scale|Grade)\b", cand_frag, re.IGNORECASE):
                continue
            amt = _extract_first_amount(cand_frag)
            if amt is not None and amt > 0:
                basic_pay_raw = amt
                confidence["basic_pay_raw"] = "extracted"
                break
        if basic_pay_raw is not None:
            break

    # 11. interest_free_gp_fund
    interest_free_gp_fund: Optional[bool] = None
    gpf_int_pat = re.compile(
        r"\b(Interest[\s-]*Free\s*G\.?P\.?\s*F(?:und)?|G\.?P\.?\s*F(?:und)?\.?\s*Interest|Interest\s*(?:on\s*)?G\.?P\.?\s*F(?:und)?)\s*[:\-]?\s*(Yes|No|Y|N|True|False)\b",
        re.IGNORECASE,
    )
    m = gpf_int_pat.search(normalized)
    if m:
        label_txt = m.group(1).lower()
        flag_txt = m.group(2).lower()
        is_yes = flag_txt in {"yes", "y", "true"}
        if "free" in label_txt:
            interest_free_gp_fund = is_yes
        else:
            interest_free_gp_fund = not is_yes
        confidence["interest_free_gp_fund"] = "extracted"

    # 12. gpf_subscription
    gpf_subscription: Optional[float] = None
    gpf_sub_pat = re.compile(
        rf"\bG\.?P\.?\s*F(?:und)?\.?\s*Sub(?:scription)?\.?\s*[:\-]?\s*([^\n]+?){_COL_STOP}",
        re.IGNORECASE,
    )
    m = gpf_sub_pat.search(normalized)
    if m:
        amt = _extract_first_amount(m.group(1))
        if amt is not None:
            gpf_subscription = amt
            confidence["gpf_subscription"] = "extracted"

    # 13. gpf_balance_provisional
    gpf_balance_provisional: Optional[float] = None
    gpf_bal_pat = re.compile(
        rf"\b(?:Provisional\s*G\.?P\.?\s*F(?:und)?\.?\s*Balance|G\.?P\.?\s*F(?:und)?\.?\s*(?:Provisional|Closing)?\s*Balance)\s*[:\-]?\s*([^\n]+?){_COL_STOP}",
        re.IGNORECASE,
    )
    m = gpf_bal_pat.search(normalized)
    if m:
        amt = _extract_first_amount(m.group(1))
        if amt is not None:
            gpf_balance_provisional = amt
            confidence["gpf_balance_provisional"] = "extracted"

    # 14. ara_2023_frozen (30%) & ara_2024_frozen (22%)
    ara_2023_frozen: Optional[float] = None
    ara23_pat = re.compile(
        rf"\b(?:Ad-?hoc\s*Relief\s*(?:All(?:owance)?\.?)?|ARA)[\s-]*2023(?:\s*\(?\s*30\s*%?\s*\)?)?(?:\s*Frozen)?\s*[:\-]?\s*([^\n]+?){_COL_STOP}",
        re.IGNORECASE,
    )
    m = ara23_pat.search(normalized)
    if m:
        amt = _extract_first_amount(m.group(1))
        if amt is not None:
            ara_2023_frozen = amt
            confidence["ara_2023_frozen"] = "extracted"

    ara_2024_frozen: Optional[float] = None
    ara24_pat = re.compile(
        rf"\b(?:Ad-?hoc\s*Relief\s*(?:All(?:owance)?\.?)?|ARA)[\s-]*2024(?:\s*\(?\s*22\s*%?\s*\)?)?(?:\s*Frozen)?\s*[:\-]?\s*([^\n]+?){_COL_STOP}",
        re.IGNORECASE,
    )
    m = ara24_pat.search(normalized)
    if m:
        amt = _extract_first_amount(m.group(1))
        if amt is not None:
            ara_2024_frozen = amt
            confidence["ara_2024_frozen"] = "extracted"

    # 15. active_loans_advances
    active_loans = _extract_loans(normalized)
    if active_loans:
        confidence["active_loans_advances"] = "extracted"

    # 16. RBPS-2022 -> RBPS-2026 Point-to-Point Mapping & Scale Regime
    scale_regime: Optional[str] = None
    pay_stage: Optional[int] = None
    basic_pay_rbps2026: Optional[float] = None

    scales_22 = charts.get("RBPS-2022", {}).get("scales", {})
    scales_26 = charts.get("RBPS-2026", {}).get("scales", {})

    if basic_pay_raw is not None:
        if bps is not None and str(bps) in scales_22 and str(bps) in scales_26:
            s22 = scales_22[str(bps)]
            s26 = scales_26[str(bps)]
            stage22 = _match_stage(basic_pay_raw, s22, tolerance=10.0)
            stage26 = _match_stage(basic_pay_raw, s26, tolerance=10.0)

            is_pre_jul_2026 = slip_ym is not None and slip_ym < "2026-07"
            matches_22_only = stage22 is not None and stage26 is None

            if is_pre_jul_2026 or matches_22_only:
                scale_regime = "RBPS-2022"
                confidence["scale_regime"] = "inferred"
                init_22 = float(s22["initial"])
                inc_22 = float(s22["increment"])
                max_stages_22 = int(s22["stages"])
                stage = round((basic_pay_raw - init_22) / inc_22)
                stage = max(0, min(max_stages_22, stage))
                stage = min(stage, int(s26["stages"]))
                pay_stage = stage
                confidence["pay_stage"] = "inferred"
                basic_pay_rbps2026 = float(int(s26["initial"]) + stage * int(s26["increment"]))
                confidence["basic_pay_rbps2026"] = "inferred"
                warnings.append(
                    f"Pre-July 2026 RBPS-2022 basic pay (Rs. {basic_pay_raw:,.0f}, BPS-{bps} stage {stage}) "
                    f"mapped point-to-point to RBPS-2026 (Rs. {basic_pay_rbps2026:,.0f})."
                )
            else:
                scale_regime = "RBPS-2026"
                confidence["scale_regime"] = "inferred"
                if stage26 is not None:
                    pay_stage = stage26
                    confidence["pay_stage"] = "inferred"
                    basic_pay_rbps2026 = float(basic_pay_raw)
                    confidence["basic_pay_rbps2026"] = "extracted"
                else:
                    basic_pay_rbps2026 = float(basic_pay_raw)
                    confidence["basic_pay_rbps2026"] = "inferred"
                    warnings.append(
                        f"Basic pay Rs. {basic_pay_raw:,.0f} does not match any RBPS-2026 stage for BPS-{bps} "
                        f"within Rs. 10 (possible off-stage fixation or personal pay); kept raw basic pay."
                    )
        else:
            # Missing BPS or missing scale chart for BPS
            if slip_ym is not None and slip_ym < "2026-07":
                scale_regime = "RBPS-2022"
                confidence["scale_regime"] = "inferred"
                basic_pay_rbps2026 = float(basic_pay_raw)
                confidence["basic_pay_rbps2026"] = "inferred"
                warnings.append(
                    "BPS was not detected; RBPS-2022 to RBPS-2026 point-to-point mapping could not be applied automatically."
                )
            else:
                if slip_ym is not None:
                    scale_regime = "RBPS-2026"
                    confidence["scale_regime"] = "inferred"
                basic_pay_rbps2026 = float(basic_pay_raw)
                confidence["basic_pay_rbps2026"] = "inferred"
                warnings.append(
                    "BPS was not detected; RBPS-2026 pay stage could not be verified."
                )
    elif slip_ym is not None:
        scale_regime = "RBPS-2022" if slip_ym < "2026-07" else "RBPS-2026"
        confidence["scale_regime"] = "inferred"

    if template_detected == "Unrecognized Salary Slip":
        warnings.append(
            "Document header did not explicitly match AG Sindh SAP APPM 4.6.12.9; verify all extracted values manually."
        )

    # Auto-detect Pakistan jurisdiction from SAP / PIFRA header text
    detected_jurisdiction: Optional[str] = None
    if re.search(r"Accountant\s+General\s+Pakistan\s+Revenues|AGPR|Federal\s+Government", text, re.IGNORECASE):
        detected_jurisdiction = "federal"
    elif re.search(r"Government\s+of\s+(?:the\s+)?Punjab|Accountant\s+General\s+Punjab", text, re.IGNORECASE):
        detected_jurisdiction = "punjab"
    elif re.search(r"Khyber\s+Pakhtunkhwa|Accountant\s+General\s+K\.?P\.?", text, re.IGNORECASE):
        detected_jurisdiction = "kp"
    elif re.search(r"Balochistan", text, re.IGNORECASE):
        detected_jurisdiction = "balochistan"
    elif re.search(r"Government\s+of\s+Sindh|Accountant\s+General\s+Sind", text, re.IGNORECASE):
        detected_jurisdiction = "sindh"

    return ParsedSlipResponse(
        template_detected=template_detected,
        slip_ym=slip_ym,
        jurisdiction=detected_jurisdiction,  # type: ignore[arg-type]
        scale_regime=scale_regime,  # type: ignore[arg-type]
        name=name,
        personnel_number=personnel_number,
        ddo_code=ddo_code,
        gpf_account_no=gpf_account_no,
        gpf_section=gpf_section,
        date_of_birth=date_of_birth,
        joining_ym=joining_ym,
        retirement_ym=retirement_ym,
        bps=bps,
        pay_stage=pay_stage,
        basic_pay_raw=basic_pay_raw,
        basic_pay_rbps2026=basic_pay_rbps2026,
        interest_free_gp_fund=interest_free_gp_fund,
        gpf_subscription=gpf_subscription,
        gpf_balance_provisional=gpf_balance_provisional,
        ara_2023_frozen=ara_2023_frozen,
        ara_2024_frozen=ara_2024_frozen,
        active_loans_advances=active_loans,
        field_confidence=confidence,
        warnings=warnings,
    )


def parse_slip_pdf(pdf_bytes: bytes, pay_scales: dict[str, Any]) -> ParsedSlipResponse:
    if not pdf_bytes:
        raise ValueError("Uploaded PDF file is empty.")
    if len(pdf_bytes) > MAX_PDF_BYTES:
        raise ValueError("Uploaded PDF exceeds the 10 MB maximum size limit.")
    if b"%PDF" not in pdf_bytes[:1024]:
        raise ValueError("Uploaded file is not a valid PDF (missing %PDF header).")

    try:
        reader = PdfReader(BytesIO(pdf_bytes))
        pages_text = [(page.extract_text() or "") for page in reader.pages]
        full_text = "\n".join(pages_text)
    except Exception as exc:
        raise ValueError(f"Unable to read PDF salary slip: {exc}") from exc

    if not full_text.strip():
        return ParsedSlipResponse(
            template_detected="Scanned / Image-Only PDF",
            field_confidence=_empty_confidence(),
            warnings=[
                "This PDF contains no extractable text (likely a scanned or image-only salary slip). "
                "Image-only/scanned PDFs require manual entry."
            ],
        )

    return parse_slip_text(full_text, pay_scales)
