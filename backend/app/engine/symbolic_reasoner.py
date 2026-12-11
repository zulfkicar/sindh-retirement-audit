from __future__ import annotations

from typing import Any

from app.engine.gp_fund import parse_ym, ym_index
from app.engine.pension import compute_age_at_retirement
from app.models import EmployeeProfile


def _fmt_pkr(val: float) -> str:
    return f"Rs. {round(val):,}"


def _fy_end_ym(fy: str) -> str:
    start_year = int(fy.split("-")[0])
    return f"{start_year + 1:04d}-06"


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
    summary = result["summary"]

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

    # 5. SINDH-LEAVE-VAC-01: Shortfall below 365-day encashment cap (Vacation Dept / vacation periods only)
    has_vacation_service = profile.department_type == "vacation" or any(
        lp.duty_type in ("vacation_full", "vacation_partial") for lp in profile.leave_periods
    )
    shortfall = leave.get("shortfall_from_365_days", 0)
    if shortfall > 0 and has_vacation_service:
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

    # 8. SINDH-SVC-REG-01: Contract / ad-hoc service prior to regular appointment
    has_contract_date = bool(
        profile.contract_joining_ym and profile.contract_joining_ym < profile.joining_ym
    )
    contract_periods = [
        b
        for b in profile.bps_history
        if any(tok in b.designation.lower() for tok in ("contract", "ad-hoc", "adhoc"))
    ]
    if has_contract_date or contract_periods:
        reasons: list[str] = []
        if has_contract_date and profile.contract_joining_ym:
            excluded_months = max(0, ym_index(profile.joining_ym) - ym_index(profile.contract_joining_ym))
            reasons.append(
                f"initial contract/ad-hoc date {profile.contract_joining_ym} precedes regular joining {profile.joining_ym} by {excluded_months} months"
            )
        if contract_periods:
            labels = ", ".join(f"{b.designation} ({b.effective_from})" for b in contract_periods)
            reasons.append(f"service history includes [{labels}]")
        emit(
            "SINDH-SVC-REG-01",
            f"Detected prior non-regular service ({'; '.join(reasons)}). Contract/ad-hoc periods are excluded from GP Fund, Earned Leave, and pensionable qualifying service unless explicitly regularized and counted by Sindh Finance Department.",
        )

    # 9. SINDH-PEN-REST-01: Commuted pension restoration after commutation factor years
    if profile.assumptions.commutation_percentage > 0:
        completed_age, _ = compute_age_at_retirement(
            profile.date_of_birth, result["retirement_ym"]
        )
        comm_factor = pg["commutation_factor"]
        restoration_years = round(comm_factor)
        restoration_age = completed_age + restoration_years
        ret_year, ret_month = parse_ym(result["retirement_ym"])
        restoration_year = ret_year + restoration_years
        monthly_gain = pg["commuted_monthly_portion"]
        emit(
            "SINDH-PEN-REST-01",
            f"Retiring at completed age {completed_age} with commutation factor {comm_factor:.4f} ({restoration_years} yrs): "
            f"the commuted {_fmt_pkr(monthly_gain)}/mo portion restores in {restoration_year}-{ret_month:02d} (age {restoration_age}), "
            f"lifting base pension from {_fmt_pkr(pg['net_monthly_pension_base'])}/mo back to {_fmt_pkr(pg['gross_monthly_pension'])}/mo.",
        )

    # 10. SINDH-PEN-FAM-01: 75% surviving-spouse family pension (pre-Jul 2025 Defined Benefit)
    if profile.joining_ym < "2025-07":
        fam_net_base = round(0.75 * pg["net_monthly_pension_base"])
        fam_gross = round(0.75 * pg["gross_monthly_pension"])
        emit(
            "SINDH-PEN-FAM-01",
            f"Under Sindh Defined Benefit Family Pension Rules, an eligible surviving spouse receives 75% of admissible pension: "
            f"{_fmt_pkr(fam_net_base)}/mo (75% of net base pension {_fmt_pkr(pg['net_monthly_pension_base'])}) or "
            f"{_fmt_pkr(fam_gross)}/mo (75% of full gross pension {_fmt_pkr(pg['gross_monthly_pension'])}), plus medical allowance & increases.",
        )

    # 11. SINDH-TAX-01: ITO 2001 exemptions on statutory retirement payouts
    if summary.get("net_cash_at_retirement", 0) > 0:
        emit(
            "SINDH-TAX-01",
            f"Statutory payouts totaling {_fmt_pkr(summary['net_cash_at_retirement'])} net cash — including Commutation ({_fmt_pkr(summary['commutation_lump_sum'])}), "
            f"GP Fund ({_fmt_pkr(summary['gp_fund_final_balance'])}), and Leave Encashment ({_fmt_pkr(summary['leave_encashment'])}) — are exempt from income tax under Second Schedule, Part I of ITO 2001.",
        )

    # 12. SINDH-GPF-MULT-01: Compounding multiplier on missing credits / long-horizon GPF
    latest_var = gp.get("latest_ag_audit_variance")
    has_positive_variance = latest_var is not None and latest_var > 0
    if has_positive_variance or gp.get("total_months", 0) >= 60:
        findings = gp.get("audit_findings", [])
        flagged = [
            f
            for f in findings
            if (f.get("variance") or 0) > 0 or f.get("status") in ("AUDIT_FLAG", "MINOR_DIFF")
        ]
        if flagged:
            anchor_fy = flagged[0]["fiscal_year"]
            anchor_label = f"earliest flagged audit FY {anchor_fy}"
            anchor_ym = _fy_end_ym(anchor_fy)
        else:
            yearly = gp.get("yearly_summary", [])
            if yearly:
                anchor_fy = yearly[len(yearly) // 2]["fiscal_year"]
                anchor_label = f"service midpoint FY {anchor_fy}"
                anchor_ym = _fy_end_ym(anchor_fy)
            else:
                anchor_label = f"joining {profile.joining_ym}"
                anchor_ym = profile.joining_ym

        ret_idx = ym_index(result["retirement_ym"])
        anchor_idx = ym_index(anchor_ym)
        years = max(0.0, (ret_idx - anchor_idx) / 12.0)
        rate_pct = 0.0 if profile.interest_free_gp_fund else profile.assumptions.future_gp_profit_rate
        r = rate_pct / 100.0
        multiplier = (1.0 + r) ** years
        compounded_10k = round(10000.0 * multiplier)
        emit(
            "SINDH-GPF-MULT-01",
            f"From {anchor_label} to {result['retirement_ym']} ({years:.1f} yrs at {rate_pct:.2f}%/yr), the compounding multiplier is {multiplier:.2f}x — "
            f"every Rs. 10,000 missing or uncredited balance compounds to {_fmt_pkr(compounded_10k)} by retirement.",
        )

    # 13. SINDH-LEAVE-OPT-01: 15-month pre-retirement written LPR encashment option deadline
    months_to_ret = ym_index(result["retirement_ym"]) - cur_idx
    eligible_days = leave.get("eligible_days_capped_365", 0)
    if 0 <= months_to_ret <= 18 and eligible_days > 0:
        deadline_idx = ym_index(result["retirement_ym"]) - 15
        dy, dm0 = divmod(deadline_idx, 12)
        deadline_ym = f"{dy:04d}-{dm0 + 1:02d}"
        emit(
            "SINDH-LEAVE-OPT-01",
            f"Retirement ({result['retirement_ym']}) is {months_to_ret} months away. Submit your written LPR Encashment Option for {eligible_days:g} days "
            f"({_fmt_pkr(leave['potential_encashment_amount'])}) before the 15-month cutoff ({deadline_ym}) per Sindh Leave Rules Rule 20.",
        )

    # 14. Multi-Jurisdiction Specific Statutory Advisories (Federal, Punjab, KP, Balochistan)
    j_id = profile.jurisdiction
    if j_id == "federal":
        emit(
            "FED-PEN-24M-01",
            f"Federal (AGPR) mode active: Pension uses {pg['pay_basis']} ({_fmt_pkr(pg['pensionable_emoluments'])}) "
            f"and caps commutation at {pg.get('max_commutation_percentage', 25):g}%.",
        )
        emit(
            "FED-FAM-10Y-01",
            "Under Federal Pension Reforms (2024/2025), surviving-spouse family pension is capped at 10 years post-demise.",
        )
        if profile.joining_ym >= "2024-07":
            emit(
                "FED-VPS-2024-01",
                f"Joining month {profile.joining_ym} is on/after 1 Jul 2024 (Federal FGDC / VPS Defined Contribution cutoff).",
            )
    elif j_id == "punjab":
        emit(
            "PUN-LPR-INIT-01",
            f"Punjab 2023 Leave Encashment Rule active: LPR cash encashment uses {leave.get('encashment_pay_basis_label', 'Initial Scale Pay')} "
            f"({_fmt_pkr(leave['encashment_base_monthly'])}/mo), yielding {_fmt_pkr(leave['potential_encashment_amount'])}.",
        )
        emit(
            "PUN-PEN-36M-01",
            f"Punjab Dec 2024 Pension Reform active: uses 36-month average basic pay ({_fmt_pkr(pg['pensionable_emoluments'])}) "
            f"and excludes Senior Post / Special Pay from pensionable emoluments.",
        )
    elif j_id == "kp":
        emit(
            "KP-RBDC-01",
            f"KP statutory retirement lump sums included: RB&DC / Group Insurance ({_fmt_pkr(pg['group_insurance_payout'])}) "
            f"+ KP Benevolent Fund Grant ({_fmt_pkr(pg['benevolent_farewell_grant'])}).",
        )
        if profile.joining_ym >= "2022-08":
            emit(
                "KP-CP-2022-01",
                f"Joining month {profile.joining_ym} falls on/after Aug 2022 (KP Contributory Provident Fund Rules 2022).",
            )
    elif j_id == "balochistan":
        emit(
            "BAL-GI-ACT-01",
            f"Balochistan Group Insurance Act maturity payout included automatically: {_fmt_pkr(pg['group_insurance_payout'])} for BPS-{pay['final_bps']}.",
        )

    # Order by severity priority
    order = {"action_required": 0, "opportunity": 1, "warning": 2, "info": 3}
    advisories.sort(key=lambda a: order.get(a["severity"], 9))
    return advisories
