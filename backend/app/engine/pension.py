from __future__ import annotations

import calendar
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from app.engine.gp_fund import iter_months, parse_ym
from app.models import EmployeeProfile


def _d(v: float | int) -> Decimal:
    return Decimal(str(v))


def _r0(v: Decimal) -> float:
    return float(v.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def project_basic_pay_series(
    profile: EmployeeProfile,
    rules: dict[str, Any],
) -> dict[str, Any]:
    """
    Projects monthly basic pay from current_pay_as_of_ym to retirement_ym:
    - Applies annual December 1 increment per RBPS-2026 chart (capped at scale max).
    - Applies optional BPS-20 promotion pay fixation (next stage above current pay + 1 premature increment).
    - Applies optional future Pay Scale Revision percentage increase.
    """
    chart = rules["pay_scales"]["charts"]["RBPS-2026"]["scales"]
    months = iter_months(profile.current_pay_as_of_ym, profile.retirement_ym)
    if not months:
        # Already at or past retirement_ym
        scale = chart[str(profile.current_bps)]
        init_pay = _d(scale["initial"])
        inc_pay = _d(scale["increment"])
        max_stages = int(scale["stages"])
        st = max(0, min(max_stages, int(((_d(profile.current_basic_pay) - init_pay) / inc_pay).quantize(Decimal("1"), rounding=ROUND_HALF_UP))))
        return {
            "final_basic_pay": profile.current_basic_pay,
            "average_last_36_months_pay": profile.current_basic_pay,
            "final_bps": profile.current_bps,
            "final_stage": st,
            "final_max_stages": max_stages,
            "monthly_pay_series": [
                {
                    "ym": profile.retirement_ym,
                    "bps": profile.current_bps,
                    "stage": st,
                    "max_stages": max_stages,
                    "basic_pay": profile.current_basic_pay,
                    "delta": 0,
                    "event": "Retirement Month",
                }
            ],
        }

    bps = profile.current_bps
    pay = _d(profile.current_basic_pay)
    promoted = False
    revised = False
    scale_multiplier = Decimal("1")
    series: list[dict[str, Any]] = []

    for idx, ym in enumerate(months):
        _, m = parse_ym(ym)
        prev_pay = pay
        events: list[str] = []

        if idx == 0:
            events.append("Starting Baseline")

        # Annual July 1 ad-hoc / pay-scale growth proxy (scales the pay chart proportionally)
        if idx > 0 and m == 7 and profile.assumptions.annual_adhoc_pay_increase_pct > 0:
            growth = Decimal("1") + (
                _d(profile.assumptions.annual_adhoc_pay_increase_pct) / Decimal("100")
            )
            pay = pay * growth
            scale_multiplier = scale_multiplier * growth
            events.append(f"Jul 1 Ad-hoc Growth (+{profile.assumptions.annual_adhoc_pay_increase_pct:g}%)")

        # Annual increment on December 1 (skip if this is the starting month itself)
        if idx > 0 and m == 12:
            scale = chart[str(bps)]
            inc = _d(scale["increment"]) * scale_multiplier
            scale_max = _d(scale["max"]) * scale_multiplier
            if pay < scale_max:
                pay = min(scale_max, pay + inc)
                events.append(f"Dec 1 Annual Increment (BPS-{bps})")
            else:
                events.append(f"At BPS-{bps} Max Stage")

        # Optional BPS-20 promotion
        if (
            not promoted
            and profile.assumptions.expected_bps20_promotion_ym
            and ym >= profile.assumptions.expected_bps20_promotion_ym
            and bps < 20
        ):
            bps = 20
            scale20 = chart["20"]
            init20 = _d(scale20["initial"]) * scale_multiplier
            inc20 = _d(scale20["increment"]) * scale_multiplier
            max20 = _d(scale20["max"]) * scale_multiplier
            # Standard civil service pay fixation on promotion: next stage above current pay + 1 increment
            stage_pay = init20
            while stage_pay <= pay and stage_pay < max20:
                stage_pay += inc20
            pay = min(max20, stage_pay + inc20)
            promoted = True
            events.append("BPS-20 Promotion Fixation (+1 Premature Inc)")

        # Detailed ARA-based RBPS Merger on July 1 of rbps_merger_year
        if (
            not revised
            and profile.assumptions.rbps_merger_year is not None
            and ym >= f"{profile.assumptions.rbps_merger_year}-07"
        ):
            merged_rupees = Decimal("0")
            merged_labels: list[str] = []
            if profile.assumptions.merge_ara_2023 and profile.ara_2023_frozen > 0:
                merged_rupees += _d(profile.ara_2023_frozen)
                merged_labels.append("ARA-23")
            if profile.assumptions.merge_ara_2024 and profile.ara_2024_frozen > 0:
                merged_rupees += _d(profile.ara_2024_frozen)
                merged_labels.append("ARA-24")
            if profile.assumptions.merge_ara_2026:
                merged_rupees += pay * Decimal("0.07")
                merged_labels.append("ARA-26 7%")
            if profile.assumptions.merge_future_ara_pct > 0:
                merged_rupees += pay * (
                    _d(profile.assumptions.merge_future_ara_pct) / Decimal("100")
                )
                merged_labels.append(f"Future {profile.assumptions.merge_future_ara_pct:g}%")

            if merged_rupees > 0 and pay > 0:
                eff_ratio = merged_rupees / pay
                factor = Decimal("1") + eff_ratio
                pay = pay + merged_rupees
                scale_multiplier = scale_multiplier * factor
                eff_pct = float((eff_ratio * Decimal("100")).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
                events.append(
                    f"Jul 1 RBPS-{profile.assumptions.rbps_merger_year} Merger (+{eff_pct}%: {' + '.join(merged_labels)})"
                )
            revised = True
        # Legacy flat % revision fallback (only if rbps_merger_year is not set)
        elif (
            not revised
            and profile.assumptions.future_pay_revision_pct > 0
            and profile.assumptions.future_pay_revision_ym
            and ym >= profile.assumptions.future_pay_revision_ym
        ):
            factor = Decimal("1") + (_d(profile.assumptions.future_pay_revision_pct) / Decimal("100"))
            pay = pay * factor
            scale_multiplier = scale_multiplier * factor
            revised = True
            events.append(f"Pay Scale Revision (+{profile.assumptions.future_pay_revision_pct:g}%)")

        if idx == len(months) - 1 and idx > 0:
            events.append("Retirement Month")

        delta = _r0(pay - prev_pay) if idx > 0 else 0
        cur_scale = chart[str(bps)]
        cur_init = _d(cur_scale["initial"]) * scale_multiplier
        cur_inc = _d(cur_scale["increment"]) * scale_multiplier
        cur_max_stages = int(cur_scale["stages"])
        cur_stage = max(
            0,
            min(
                cur_max_stages,
                int(((pay - cur_init) / cur_inc).quantize(Decimal("1"), rounding=ROUND_HALF_UP)),
            ),
        )
        series.append(
            {
                "ym": ym,
                "bps": bps,
                "stage": cur_stage,
                "max_stages": cur_max_stages,
                "basic_pay": _r0(pay),
                "delta": delta,
                "event": " · ".join(events) if events else "",
            }
        )

    final_pay = series[-1]["basic_pay"]
    last_24 = series[-24:]
    avg_24 = _r0(sum((_d(x["basic_pay"]) for x in last_24), Decimal("0")) / _d(len(last_24)))
    last_36 = series[-36:]
    avg_36 = _r0(sum((_d(x["basic_pay"]) for x in last_36), Decimal("0")) / _d(len(last_36)))

    return {
        "final_basic_pay": final_pay,
        "average_last_24_months_pay": avg_24,
        "average_last_36_months_pay": avg_36,
        "final_bps": series[-1]["bps"],
        "final_stage": series[-1]["stage"],
        "final_max_stages": series[-1]["max_stages"],
        "monthly_pay_series": series,
    }


def compute_age_at_retirement(dob_iso: str, retirement_ym: str) -> tuple[int, int]:
    """Returns (completed_age, age_next_birthday)."""
    dob = date.fromisoformat(dob_iso)
    ret_y, ret_m = parse_ym(retirement_ym)
    age = ret_y - dob.year
    last_day = calendar.monthrange(ret_y, ret_m)[1]
    if (ret_m, last_day) < (dob.month, dob.day):
        age -= 1
    completed_age = max(40, min(60, age))
    # Superannuation on 60th birthday uses Age Next Birthday = 60
    age_nb = 60 if completed_age >= 60 else max(45, min(60, completed_age + 1))
    return completed_age, age_nb


def calculate_pension_and_grants(
    profile: EmployeeProfile,
    pay_projection: dict[str, Any],
    total_eol_months: int,
    rules: dict[str, Any],
) -> dict[str, Any]:
    pension_rules = rules["pension_and_grants"]["pension"]
    grant_rules = rules["pension_and_grants"]["grants"]
    comm_table = rules["commutation_table"]["age_next_birthday_factors"]
    j_cfg = rules.get("jurisdiction_config", {})
    j_pen = j_cfg.get("pension", {})
    j_grants = j_cfg.get("grants", {})

    total_service_months = len(iter_months(profile.joining_ym, profile.retirement_ym)) - total_eol_months
    raw_service_years = max(0.0, total_service_months / 12.0)
    # Standard rule: >= 6 months rounds up to next completed year
    completed_years = int(total_service_months // 12)
    rem_months = total_service_months % 12
    qualifying_years_unclamped = completed_years + (1 if rem_months >= 6 else 0)
    qualifying_years = min(
        int(pension_rules["max_qualifying_service_years"]),
        max(0, qualifying_years_unclamped),
    )

    default_pay_basis = j_pen.get("default_pay_basis", "last_pay")
    if profile.assumptions.use_36_month_average_pay or default_pay_basis == "avg_36m":
        base_pay = pay_projection["average_last_36_months_pay"]
        pay_basis_label = "36-Month Average Basic Pay"
    elif default_pay_basis == "avg_24m":
        base_pay = pay_projection.get("average_last_24_months_pay", pay_projection["final_basic_pay"])
        pay_basis_label = "24-Month Average Basic Pay (Federal Reform)"
    else:
        base_pay = pay_projection["final_basic_pay"]
        pay_basis_label = "Last Drawn Basic Pay"

    final_bps = int(pay_projection["final_bps"])

    # Senior Post Allowance (BPS-20+) — discontinued in Punjab Dec 2024 pension reform
    allow_spa = j_pen.get("allow_spa_in_pension", True)
    effective_spa = Decimal("0")
    if allow_spa:
        if final_bps >= 20:
            effective_spa = (
                _d(profile.senior_post_allowance)
                if profile.senior_post_allowance > 0
                else _d(pension_rules.get("bps20_senior_post_allowance_default", 1100))
            )
        elif profile.senior_post_allowance > 0:
            effective_spa = _d(profile.senior_post_allowance)

    addl_pay = _d(profile.additional_pensionable_pay) if allow_spa else Decimal("0")
    pensionable_emoluments = _d(base_pay) + addl_pay + effective_spa

    gross_pension = (
        pensionable_emoluments
        * _d(qualifying_years)
        * _d(pension_rules["formula_numerator"])
    ) / _d(pension_rules["formula_denominator"])

    completed_age, age_nb = compute_age_at_retirement(
        profile.date_of_birth, profile.retirement_ym
    )
    years_early = max(0, 60 - completed_age)
    if "early_penalty_per_year" in j_pen:
        early_penalty_ratio = min(
            _d(j_pen.get("early_penalty_cap", 0.10)),
            _d(years_early) * _d(j_pen["early_penalty_per_year"]),
        )
    else:
        penalty_map = pension_rules["early_retirement_penalty_by_age"]
        early_penalty_ratio = _d(penalty_map.get(str(completed_age), 0.0))
        if completed_age < 55:
            early_penalty_ratio = _d(penalty_map.get("55", 0.10))
    if early_penalty_ratio > 0:
        gross_pension = gross_pension * (Decimal("1") - early_penalty_ratio)

    voluntary_eligible = completed_age >= 60 or raw_service_years >= 25.0

    max_comm_pct = float(_d(j_pen.get("max_commutation_ratio", 0.35)) * Decimal("100"))
    effective_comm_pct = min(profile.assumptions.commutation_percentage, max_comm_pct)
    comm_ratio = _d(effective_comm_pct) / Decimal("100")
    commuted_monthly = gross_pension * comm_ratio
    net_base_pension = gross_pension - commuted_monthly

    comm_factor = _d(comm_table.get(str(age_nb), comm_table["60"]))
    commutation_lump_sum = commuted_monthly * Decimal("12") * comm_factor

    # Monthly pension additions (25% medical allowance for BPS-1..15, 20% for BPS-16..22)
    medical_ratio = (
        _d(pension_rules.get("medical_allowance_bps1_to_15_ratio", 0.25))
        if final_bps <= 15
        else _d(pension_rules.get("medical_allowance_bps16_to_22_ratio", 0.20))
    )
    medical_allowance = (
        _d(profile.assumptions.pension_medical_allowance_monthly)
        if profile.assumptions.pension_medical_allowance_monthly > 0
        else net_base_pension * medical_ratio
    )
    inc_ratio = _d(profile.assumptions.cumulative_pension_increase_pct) / Decimal("100")
    pension_increases = net_base_pension * inc_ratio

    # Special Additional Pension in lieu of Orderly Allowance (BPS-20+ only; not commuted)
    monthly_orderly_allowance = (
        _d(profile.assumptions.bps20_orderly_allowance_monthly)
        if final_bps >= 20
        else Decimal("0")
    )

    total_monthly_pension = (
        net_base_pension + medical_allowance + pension_increases + monthly_orderly_allowance
    )

    # Benevolent Fund Farewell / Retirement Grant
    bf_mode = j_grants.get("benevolent_retirement_grant_mode", "months_basic_pay")
    if bf_mode == "fixed_by_bps_tier":
        base_fixed = _d(j_grants.get("benevolent_retirement_grant_value", 500000))
        farewell_grant = base_fixed if final_bps >= 16 else (base_fixed * Decimal("0.5"))
    else:
        months_mult = _d(
            j_grants.get(
                "benevolent_retirement_grant_value",
                grant_rules["benevolent_farewell_grant_months_basic_pay"],
            )
        )
        farewell_grant = _d(pay_projection["final_basic_pay"]) * months_mult

    # Group Insurance (Paid on retirement by default in KP & Balochistan; optional toggle elsewhere)
    gi_default_on = bool(j_grants.get("group_insurance_on_retirement_default", False))
    if profile.assumptions.include_group_insurance_refund or gi_default_on:
        if profile.assumptions.group_insurance_override_amount > 0:
            group_insurance = _d(profile.assumptions.group_insurance_override_amount)
        else:
            gi_map = grant_rules.get("group_insurance_sum_assured_by_bps", {})
            group_insurance = _d(gi_map.get(str(final_bps), 850000))
    else:
        group_insurance = Decimal("0")

    return {
        "jurisdiction": j_cfg.get("id", profile.jurisdiction),
        "jurisdiction_name": j_cfg.get("display_name", "Government of Sindh (AG Sindh)"),
        "accounts_office": j_cfg.get("accounts_office", "Accountant General Sindh, Karachi"),
        "qualifying_service_years_raw": round(raw_service_years, 2),
        "qualifying_service_years_counted": qualifying_years,
        "age_next_birthday": age_nb,
        "commutation_factor": float(comm_factor),
        "early_retirement_penalty_pct": float(early_penalty_ratio * Decimal("100")),
        "voluntary_retirement_eligible": voluntary_eligible,
        "senior_post_allowance_included": _r0(effective_spa),
        "pensionable_emoluments": _r0(pensionable_emoluments),
        "pay_basis": pay_basis_label,
        "gross_monthly_pension": _r0(gross_pension),
        "commutation_percentage": effective_comm_pct,
        "max_commutation_percentage": max_comm_pct,
        "commuted_monthly_portion": _r0(commuted_monthly),
        "commutation_lump_sum": _r0(commutation_lump_sum),
        "net_monthly_pension_base": _r0(net_base_pension),
        "monthly_medical_allowance": _r0(medical_allowance),
        "monthly_orderly_allowance": _r0(monthly_orderly_allowance),
        "monthly_pension_increases": _r0(pension_increases),
        "total_monthly_pension": _r0(total_monthly_pension),
        "spouse_family_pension_years_cap": j_pen.get("spouse_family_pension_years_cap"),
        "benevolent_farewell_grant": _r0(farewell_grant),
        "group_insurance_payout": _r0(group_insurance),
        "group_insurance_note": j_grants.get("group_insurance_note", grant_rules["group_insurance_note"]),
    }
