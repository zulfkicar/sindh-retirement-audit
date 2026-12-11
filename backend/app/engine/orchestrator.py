from __future__ import annotations

import json
from copy import deepcopy
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from app.engine.gp_fund import reconstruct_gp_fund
from app.engine.leave import calculate_leave_account
from app.engine.pension import calculate_pension_and_grants, project_basic_pay_series
from app.engine.symbolic_reasoner import evaluate_symbolic_rules
from app.models import (
    AgSindhSlip,
    BpsPeriod,
    EmployeeProfile,
    ProjectionAssumptions,
)
from app.rules_loader import VALID_JURISDICTIONS, load_rules_for_jurisdiction

LOCAL_PROFILES_PATH = Path(__file__).resolve().parents[3] / "data" / "local_profiles.json"


def evaluate_profile(profile: EmployeeProfile, rules: dict[str, Any]) -> dict[str, Any]:
    effective_rules = rules
    if (
        "jurisdiction_config" not in rules
        or rules["jurisdiction_config"].get("id") != profile.jurisdiction
    ):
        effective_rules = load_rules_for_jurisdiction(profile.jurisdiction)

    effective_profile = profile
    is_early = bool(
        profile.assumptions.early_retirement_ym
        and profile.assumptions.early_retirement_ym < profile.retirement_ym
    )
    if is_early:
        effective_profile = deepcopy(profile)
        effective_profile.retirement_ym = profile.assumptions.early_retirement_ym  # type: ignore[assignment]

    pay_proj = project_basic_pay_series(effective_profile, effective_rules)
    gp = reconstruct_gp_fund(effective_profile, effective_rules)
    leave = calculate_leave_account(
        profile=effective_profile,
        final_basic_pay=pay_proj["final_basic_pay"],
        rules=effective_rules["pension_and_grants"],
        final_bps=pay_proj["final_bps"],
        pay_scales=effective_rules.get("pay_scales"),
        jurisdiction_config=effective_rules.get("jurisdiction_config"),
    )
    pension = calculate_pension_and_grants(
        profile=effective_profile,
        pay_projection=pay_proj,
        total_eol_months=leave["total_eol_months"],
        rules=effective_rules,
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

    j_cfg = effective_rules.get("jurisdiction_config", {})
    result_obj = {
        "profile_id": effective_profile.id,
        "profile_name": effective_profile.name,
        "jurisdiction": j_cfg.get("id", effective_profile.jurisdiction),
        "jurisdiction_name": j_cfg.get("display_name", "Government of Sindh (AG Sindh)"),
        "accounts_office": j_cfg.get("accounts_office", "Accountant General Sindh, Karachi"),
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
    result_obj["advisories"] = evaluate_symbolic_rules(
        effective_profile, result_obj, effective_rules
    )
    return result_obj


def compare_across_jurisdictions(profile: EmployeeProfile) -> dict[str, Any]:
    """Evaluates the exact same career profile across all 5 Pakistani jurisdictions."""
    rows: list[dict[str, Any]] = []
    for j_id in VALID_JURISDICTIONS:
        p_copy = deepcopy(profile)
        p_copy.jurisdiction = j_id  # type: ignore[assignment]
        j_rules = load_rules_for_jurisdiction(j_id)
        res = evaluate_profile(p_copy, j_rules)
        pg = res["pension_and_grants"]
        lv = res["leave"]
        s = res["summary"]
        rows.append(
            {
                "jurisdiction": j_id,
                "display_name": res["jurisdiction_name"],
                "short_name": j_rules["jurisdiction_config"]["short_name"],
                "accounts_office": res["accounts_office"],
                "pay_basis": pg["pay_basis"],
                "commutation_percentage": pg["commutation_percentage"],
                "commutation_lump_sum": s["commutation_lump_sum"],
                "gp_fund_final_balance": s["gp_fund_final_balance"],
                "leave_encashment": s["leave_encashment"],
                "leave_pay_basis": lv["encashment_pay_basis_label"],
                "benevolent_farewell_grant": s["benevolent_farewell_grant"],
                "group_insurance": s["group_insurance"],
                "net_cash_at_retirement": s["net_cash_at_retirement"],
                "monthly_net_pension": s["monthly_net_pension"],
                "early_penalty_pct": pg["early_retirement_penalty_pct"],
                "spouse_family_pension_years_cap": pg["spouse_family_pension_years_cap"],
            }
        )
    return {
        "profile_id": profile.id,
        "profile_name": profile.name,
        "active_jurisdiction": profile.jurisdiction,
        "comparisons": rows,
    }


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


def get_demo_presets() -> list[EmployeeProfile]:
    """
    Strictly anonymized synthetic demo profiles for Government of Sindh employees.
    Used as the privacy-safe fallback when data/local_profiles.json is absent.
    """
    officer_a = EmployeeProfile(
        id="demo-officer-a-bps19",
        name="Demo Officer A — BPS-19 College Faculty",
        relation="Demo A",
        department="Govt Science College (College Education Dept, Sindh)",
        department_type="vacation",
        date_of_birth="1970-06-15",
        joining_ym="2006-07",
        retirement_ym="2030-06",
        current_bps=19,
        current_basic_pay=160010,
        current_pay_as_of_ym="2026-12",
        ara_2023_frozen=32000,
        ara_2024_frozen=24000,
        interest_free_gp_fund=False,
        stop_gp_deductions_months_before_retirement=3,
        bps_history=[
            BpsPeriod(effective_from="2006-07", bps=17, designation="Lecturer (BPS-17)"),
            BpsPeriod(effective_from="2017-07", bps=18, designation="Assistant Professor (BPS-18)"),
            BpsPeriod(effective_from="2026-10", bps=19, designation="Associate Professor (BPS-19)"),
        ],
        gp_advances=[],
        ag_sindh_slips=[
            AgSindhSlip(
                fiscal_year="2025-26",
                reported_closing_balance=950000,
                note="Synthetic sample AG Sindh provisional GPF slip for audit demo",
            ),
        ],
        leave_periods=[],
        assumptions=ProjectionAssumptions(
            future_gp_profit_rate=11.5,
            commutation_percentage=35.0,
            lpr_option="encash",
        ),
    )

    officer_b = EmployeeProfile(
        id="demo-officer-b-bps17",
        name="Demo Officer B — BPS-17 Secretariat",
        relation="Demo B",
        department="General Administration Dept (Govt of Sindh)",
        department_type="non_vacation",
        date_of_birth="1975-03-10",
        joining_ym="2002-07",
        retirement_ym="2035-03",
        current_bps=17,
        current_basic_pay=115790,
        current_pay_as_of_ym="2026-12",
        ara_2023_frozen=24500,
        ara_2024_frozen=18500,
        interest_free_gp_fund=False,
        stop_gp_deductions_months_before_retirement=3,
        bps_history=[
            BpsPeriod(effective_from="2002-07", bps=16, designation="Assistant (BPS-16)"),
            BpsPeriod(effective_from="2016-01", bps=17, designation="Section Officer (BPS-17)"),
        ],
        gp_advances=[],
        ag_sindh_slips=[
            AgSindhSlip(
                fiscal_year="2025-26",
                reported_closing_balance=1450000,
                note="Synthetic sample AG Sindh provisional GPF slip for audit demo",
            ),
        ],
        leave_periods=[],
        assumptions=ProjectionAssumptions(
            future_gp_profit_rate=11.5,
            commutation_percentage=35.0,
            lpr_option="encash",
        ),
    )
    return [officer_a, officer_b]


def get_starter_presets() -> list[EmployeeProfile]:
    """
    Loads local git-ignored profiles from data/local_profiles.json if present and valid;
    otherwise falls back to anonymized synthetic demo presets.
    """
    if LOCAL_PROFILES_PATH.exists():
        try:
            raw = json.loads(LOCAL_PROFILES_PATH.read_text(encoding="utf-8"))
            if isinstance(raw, list) and len(raw) > 0:
                return [EmployeeProfile.model_validate(item) for item in raw]
        except (OSError, json.JSONDecodeError, ValidationError, TypeError, ValueError):
            pass
    return get_demo_presets()
