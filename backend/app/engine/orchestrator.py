from __future__ import annotations

from copy import deepcopy
from typing import Any

from app.engine.gp_fund import reconstruct_gp_fund
from app.engine.leave import calculate_leave_account
from app.engine.pension import calculate_pension_and_grants, project_basic_pay_series
from app.engine.symbolic_reasoner import evaluate_symbolic_rules
from app.models import (
    AgSindhSlip,
    BpsPeriod,
    EmployeeProfile,
    GpFundAdvance,
    LeaveServicePeriod,
    ProjectionAssumptions,
)


def evaluate_profile(profile: EmployeeProfile, rules: dict[str, Any]) -> dict[str, Any]:
    effective_profile = profile
    is_early = bool(
        profile.assumptions.early_retirement_ym
        and profile.assumptions.early_retirement_ym < profile.retirement_ym
    )
    if is_early:
        effective_profile = deepcopy(profile)
        effective_profile.retirement_ym = profile.assumptions.early_retirement_ym  # type: ignore[assignment]

    pay_proj = project_basic_pay_series(effective_profile, rules)
    gp = reconstruct_gp_fund(effective_profile, rules)
    leave = calculate_leave_account(
        profile=effective_profile,
        final_basic_pay=pay_proj["final_basic_pay"],
        rules=rules["pension_and_grants"],
        final_bps=pay_proj["final_bps"],
    )
    pension = calculate_pension_and_grants(
        profile=effective_profile,
        pay_projection=pay_proj,
        total_eol_months=leave["total_eol_months"],
        rules=rules,
    )

    gross_lump_sum = (
        pension["commutation_lump_sum"]
        + gp["final_balance"]
        + leave["actual_encashment_amount"]
        + pension["benevolent_farewell_grant"]
        + pension["group_insurance_payout"]
    )
    deductions = effective_profile.assumptions.pending_recoveries_hba_car
    net_lump_sum = max(0.0, gross_lump_sum - deductions)

    result_obj = {
        "profile_id": effective_profile.id,
        "profile_name": effective_profile.name,
        "retirement_ym": effective_profile.retirement_ym,
        "superannuation_ym": profile.retirement_ym,
        "is_early_retirement": is_early,
        "pay_projection": pay_proj,
        "gp_fund": gp,
        "leave": leave,
        "pension_and_grants": pension,
        "summary": {
            "commutation_lump_sum": pension["commutation_lump_sum"],
            "gp_fund_final_balance": gp["final_balance"],
            "leave_encashment": leave["actual_encashment_amount"],
            "benevolent_farewell_grant": pension["benevolent_farewell_grant"],
            "group_insurance": pension["group_insurance_payout"],
            "gross_total_lump_sum": round(gross_lump_sum),
            "pending_deductions": round(deductions),
            "net_cash_at_retirement": round(net_lump_sum),
            "monthly_net_pension": pension["total_monthly_pension"],
            "latest_ag_audit_variance": gp["latest_ag_audit_variance"],
        },
    }
    result_obj["advisories"] = evaluate_symbolic_rules(effective_profile, result_obj, rules)
    return result_obj


def evaluate_with_scenarios(
    profile: EmployeeProfile, rules: dict[str, Any]
) -> dict[str, Any]:
    baseline = evaluate_profile(profile, rules)

    # If Early Retirement is active, compute side-by-side comparison vs. full superannuation
    if baseline["is_early_retirement"]:
        full_profile = deepcopy(profile)
        full_profile.assumptions.early_retirement_ym = None
        full_res = evaluate_profile(full_profile, rules)
        baseline["early_retirement_comparison"] = {
            "early_retirement_ym": baseline["retirement_ym"],
            "superannuation_ym": full_res["retirement_ym"],
            "early_age_next_birthday": baseline["pension_and_grants"]["age_next_birthday"],
            "early_penalty_pct": baseline["pension_and_grants"]["early_retirement_penalty_pct"],
            "voluntary_eligible": baseline["pension_and_grants"]["voluntary_retirement_eligible"],
            "qualifying_service_years": baseline["pension_and_grants"]["qualifying_service_years_raw"],
            "early_net_cash": baseline["summary"]["net_cash_at_retirement"],
            "full_net_cash": full_res["summary"]["net_cash_at_retirement"],
            "net_cash_diff": baseline["summary"]["net_cash_at_retirement"]
            - full_res["summary"]["net_cash_at_retirement"],
            "early_gp_fund": baseline["summary"]["gp_fund_final_balance"],
            "full_gp_fund": full_res["summary"]["gp_fund_final_balance"],
            "early_commutation": baseline["summary"]["commutation_lump_sum"],
            "full_commutation": full_res["summary"]["commutation_lump_sum"],
            "early_monthly_pension": baseline["summary"]["monthly_net_pension"],
            "full_monthly_pension": full_res["summary"]["monthly_net_pension"],
            "monthly_pension_diff": baseline["summary"]["monthly_net_pension"]
            - full_res["summary"]["monthly_net_pension"],
        }
    else:
        baseline["early_retirement_comparison"] = None

    # Conservative: -2% GP rate, no RBPS merger, 0% annual ad-hoc growth, 36-month avg pay
    cons_profile = deepcopy(profile)
    cons_profile.assumptions.future_gp_profit_rate = max(
        0.0, profile.assumptions.future_gp_profit_rate - 2.0
    )
    cons_profile.assumptions.annual_adhoc_pay_increase_pct = 0.0
    cons_profile.assumptions.rbps_merger_year = None
    cons_profile.assumptions.use_36_month_average_pay = True
    cons_profile.assumptions.future_pay_revision_pct = 0.0
    cons_res = evaluate_profile(cons_profile, rules)

    # Optimistic: +2% GP rate, ARA-23 + ARA-24 + ARA-26 RBPS merger (Jul 2030 if retiring >= 2030-07, else Jul 2029)
    opt_profile = deepcopy(profile)
    opt_profile.assumptions.future_gp_profit_rate = min(
        25.0, profile.assumptions.future_gp_profit_rate + 2.0
    )
    opt_profile.assumptions.use_36_month_average_pay = False
    if (
        opt_profile.assumptions.rbps_merger_year is None
        and opt_profile.assumptions.future_pay_revision_pct == 0.0
        and opt_profile.assumptions.annual_adhoc_pay_increase_pct == 0.0
    ):
        opt_profile.assumptions.rbps_merger_year = (
            2030 if profile.retirement_ym >= "2030-07" else 2029
        )
        opt_profile.assumptions.merge_ara_2023 = True
        opt_profile.assumptions.merge_ara_2024 = True
        opt_profile.assumptions.merge_ara_2026 = True
    opt_res = evaluate_profile(opt_profile, rules)

    base_pay_note = (
        f"RBPS-{profile.assumptions.rbps_merger_year} ARA merger"
        if profile.assumptions.rbps_merger_year
        else (
            f"{profile.assumptions.annual_adhoc_pay_increase_pct:g}%/yr smoothed"
            if profile.assumptions.annual_adhoc_pay_increase_pct > 0
            else "Dec 1 increments only"
        )
    )

    opt_note = (
        f"RBPS-{opt_profile.assumptions.rbps_merger_year} (ARA-23+24+26), +2% GP"
        if opt_profile.assumptions.rbps_merger_year
        else "+2% GP rate"
    )

    baseline["scenarios"] = {
        "conservative": {
            "label": "Conservative (Dec-only pay, -2% GP rate, 36-mo avg)",
            "net_cash_at_retirement": cons_res["summary"]["net_cash_at_retirement"],
            "gp_fund_final_balance": cons_res["summary"]["gp_fund_final_balance"],
            "commutation_lump_sum": cons_res["summary"]["commutation_lump_sum"],
            "monthly_net_pension": cons_res["summary"]["monthly_net_pension"],
        },
        "baseline": {
            "label": f"Baseline ({base_pay_note})",
            "net_cash_at_retirement": baseline["summary"]["net_cash_at_retirement"],
            "gp_fund_final_balance": baseline["summary"]["gp_fund_final_balance"],
            "commutation_lump_sum": baseline["summary"]["commutation_lump_sum"],
            "monthly_net_pension": baseline["summary"]["monthly_net_pension"],
        },
        "optimistic": {
            "label": f"Optimistic ({opt_note})",
            "net_cash_at_retirement": opt_res["summary"]["net_cash_at_retirement"],
            "gp_fund_final_balance": opt_res["summary"]["gp_fund_final_balance"],
            "commutation_lump_sum": opt_res["summary"]["commutation_lump_sum"],
            "monthly_net_pension": opt_res["summary"]["monthly_net_pension"],
        },
    }
    return baseline


def get_starter_presets() -> list[EmployeeProfile]:
    """
    Profiles initialized from AG Sindh 2026 Monthly Salary Statements:
    - Demo Officer A (Mother): Personnel #00000001, GPF SED-000001, DOB 1969-09-04, Joined 2005-10, Retires 2029-09
    - Demo Officer B (Father): Personnel #00000002, GPF SED-000002, DOB 1972-10-21, Joined 1997-03, Retires 2032-10
    Promotion dates (BPS-16 -> 17 -> 18 -> 19) and any GP advances can be refined in the GP Fund Audit tab.
    """
    mother = EmployeeProfile(
        id="demo-officer-a-2029",
        name="Demo Officer A (Mother)",
        relation="Mother",
        department="Govt Science College, Sindh (College Ed Dept, Sindh)",
        date_of_birth="1969-09-04",
        joining_ym="2005-10",
        retirement_ym="2029-09",
        current_bps=19,
        current_basic_pay=160010,
        current_pay_as_of_ym="2026-12",
        ara_2023_frozen=33678,
        ara_2024_frozen=27509,
        interest_free_gp_fund=False,
        stop_gp_deductions_months_before_retirement=3,
        bps_history=[
            BpsPeriod(effective_from="2005-10", bps=16, designation="Starting Role (BPS-16)"),
            BpsPeriod(effective_from="2009-08", bps=17, designation="Lecturer (w.e.f. 10-Aug-2009)"),
            BpsPeriod(effective_from="2018-11", bps=18, designation="Assistant Professor (w.e.f. 31-Oct-2018)"),
            BpsPeriod(effective_from="2026-11", bps=19, designation="Associate Professor (w.e.f. 20-Nov-2026)"),
        ],
        gp_advances=[],
        ag_sindh_slips=[
            AgSindhSlip(
                fiscal_year="2025-26",
                reported_closing_balance=1436461,
                note="Provisional GPF Balance from May 2026 AG Sindh Salary Slip (SED-000001)",
            ),
        ],
        leave_periods=[
            LeaveServicePeriod(
                id="m-lv-1",
                from_ym="2005-10",
                to_ym="2029-09",
                duty_type="vacation_full",
                lfp_taken_days=0,
                note="Govt Science College teaching service (update if any LFP taken or non-vacation duty)",
            ),
        ],
        assumptions=ProjectionAssumptions(
            future_gp_profit_rate=11.5,
            commutation_percentage=35.0,
            lpr_option="encash",
        ),
    )

    father = EmployeeProfile(
        id="demo-officer-b-2032",
        name="Demo Officer B (Father)",
        relation="Father",
        department="Govt Science College, Sindh (College Ed Dept, Sindh)",
        date_of_birth="1972-10-21",
        joining_ym="1997-03",
        retirement_ym="2032-10",
        current_bps=19,
        current_basic_pay=203610,
        current_pay_as_of_ym="2026-12",
        ara_2023_frozen=45378,
        ara_2024_frozen=36267,
        interest_free_gp_fund=False,
        stop_gp_deductions_months_before_retirement=3,
        bps_history=[
            BpsPeriod(effective_from="1997-03", bps=17, designation="Lecturer (w.e.f. 20-Mar-1997)"),
            BpsPeriod(effective_from="2011-07", bps=18, designation="Assistant Professor (w.e.f. 11-Jul-2011)"),
            BpsPeriod(effective_from="2022-01", bps=19, designation="Associate Professor (w.e.f. 19-Jan-2022)"),
        ],
        gp_advances=[],
        ag_sindh_slips=[
            AgSindhSlip(
                fiscal_year="2025-26",
                reported_closing_balance=2066695,
                note="Provisional GPF Balance from March 2026 AG Sindh Salary Slip (SED-000002)",
            )
        ],
        leave_periods=[
            LeaveServicePeriod(
                id="f-lv-1",
                from_ym="1997-03",
                to_ym="2032-10",
                duty_type="vacation_full",
                lfp_taken_days=0,
                note="Govt Science College teaching service (update if any LFP taken or non-vacation duty)",
            ),
        ],
        assumptions=ProjectionAssumptions(
            future_gp_profit_rate=11.5,
            commutation_percentage=35.0,
            lpr_option="encash",
        ),
    )
    return [mother, father]
