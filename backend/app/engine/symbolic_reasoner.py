from __future__ import annotations

from typing import Any

from app.engine.gp_fund import parse_ym, ym_index
from app.models import EmployeeProfile


def _fmt_pkr(val: float) -> str:
    return f"Rs. {round(val):,}"


def evaluate_symbolic_rules(
    profile: EmployeeProfile,
    result: dict[str, Any],
    rules: dict[str, Any],
) -> list[dict[str, Any]]:
    """
    Deterministic forward-chaining symbolic rule evaluator.
    Evaluates the declarative rules in data/sindh_rules/symbolic_kb.json against
    the employee's profile and computed results to produce citation-backed advisories
    with zero LLM hallucination.
    """
    kb_rules: list[dict[str, Any]] = rules.get("symbolic_kb", {}).get("rules", [])
    by_id = {r["id"]: r for r in kb_rules}
    advisories: list[dict[str, Any]] = []

    def emit(rule_id: str, dynamic_detail: str) -> None:
        rule = by_id.get(rule_id)
        if not rule:
            return
        advisories.append(
            {
                "rule_id": rule["id"],
                "category": rule["category"],
                "severity": rule["severity"],
                "title": rule["title"],
                "authority": rule["authority"],
                "detail": dynamic_detail,
                "recommended_action": rule["recommended_action"],
            }
        )

    gp = result["gp_fund"]
    pay = result["pay_projection"]
    leave = result["leave"]
    pg = result["pension_and_grants"]

    # 1. SINDH-GPF-AUDIT-01: AG Sindh understatement > Rs. 5,000
    var = gp.get("latest_ag_audit_variance")
    if var is not None and var > 5000:
        emit(
            "SINDH-GPF-AUDIT-01",
            f"Reconstructed GP Fund is higher than AG Sindh's reported slip by {_fmt_pkr(var)}. "
            f"Compounded through {result['retirement_ym']}, this gap significantly impacts final cash.",
        )

    # 2. SINDH-PEN-DC-2025: Post-2025 regular entrant guardrail
    if profile.joining_ym >= "2025-07":
        emit(
            "SINDH-PEN-DC-2025",
            f"Joining month {profile.joining_ym} falls on or after July 2025; legacy 7/300 Defined Benefit pension may not apply.",
        )

    # 3. SINDH-PAY-OPT-01: Recent promotion between June 2 and Nov 30 (within ~6 months of current_pay_as_of_ym)
    cur_idx = ym_index(profile.current_pay_as_of_ym)
    for b in profile.bps_history:
        _, m = parse_ym(b.effective_from)
        age_months = cur_idx - ym_index(b.effective_from)
        if 0 <= age_months <= 6 and 6 <= m <= 11:
            emit(
                "SINDH-PAY-OPT-01",
                f"Recent promotion to BPS-{b.bps} ({b.effective_from}) falls in the Jun–Nov window. "
                f"Opting for Dec 1 pay fixation permanently adds 1 full stage to Basic Pay.",
            )
            break

    # 4. SINDH-PAY-CEIL-01: Hits Max Stage before retirement
    max_hit_months = [
        m
        for m in pay.get("monthly_pay_series", [])
        if m.get("max_stages") and m.get("stage", 0) >= m["max_stages"]
    ]
    if len(max_hit_months) >= 12:
        first_hit = max_hit_months[0]["ym"]
        emit(
            "SINDH-PAY-CEIL-01",
            f"Basic Pay hits BPS-{pay['final_bps']} Max Stage ({pay.get('final_stage')}/{pay.get('final_max_stages')}) "
            f"in {first_hit} — leaving ~{round(len(max_hit_months)/12, 1)} years with no further annual increments unless promoted.",
        )

    # 5. SINDH-LEAVE-VAC-01: Shortfall below 365-day encashment cap
    shortfall = leave.get("shortfall_from_365_days", 0)
    if shortfall > 0:
        emit(
            "SINDH-LEAVE-VAC-01",
            f"Net Earned Leave is {leave['net_lfp_balance_days']} days ({shortfall} days short of the 365-day cap). "
            f"Adding any Principal/Admin or detained-vacation periods can close this gap.",
        )

    # 6. SINDH-PEN-EARLY-01: Early retirement active
    if result.get("is_early_retirement"):
        elig_msg = (
            "Meets 25-year voluntary service requirement."
            if pg.get("voluntary_retirement_eligible")
            else f"WARNING: Only {pg['qualifying_service_years_raw']} yrs service (25 yrs required for voluntary pension)."
        )
        emit(
            "SINDH-PEN-EARLY-01",
            f"Early retirement ({result['retirement_ym']}) applies a −{pg['early_retirement_penalty_pct']}% Rule 3.5 penalty "
            f"with commutation factor {pg['commutation_factor']}. {elig_msg}",
        )

    # 7. SINDH-PEN-BPS20-01: Retiring in BPS-20+
    if pay["final_bps"] >= 20:
        emit(
            "SINDH-PEN-BPS20-01",
            f"BPS-20 retirement adds {_fmt_pkr(pg['senior_post_allowance_included'])}/mo Senior Post Allowance (pensionable) "
            f"and {_fmt_pkr(pg['monthly_orderly_allowance'])}/mo Special Additional Pension (Orderly Allowance).",
        )

    # Order by severity priority
    order = {"action_required": 0, "opportunity": 1, "warning": 2, "info": 3}
    advisories.sort(key=lambda a: order.get(a["severity"], 9))
    return advisories
