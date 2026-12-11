from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from app.engine.gp_fund import iter_months
from app.models import EmployeeProfile


def _d(v: float | int) -> Decimal:
    return Decimal(str(v))


def _r2(v: Decimal) -> float:
    return float(v.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _r0(v: Decimal) -> float:
    return float(v.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def calculate_leave_account(
    profile: EmployeeProfile,
    final_basic_pay: float,
    rules: dict[str, Any],
    final_bps: int | None = None,
    pay_scales: dict[str, Any] | None = None,
    jurisdiction_config: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Implements Sindh Civil Servants Leave Rules, 1986 (Rule 5 & Rule 20)
    for Vacation Departments (College Education Department).
    - vacation_full: 1 day per duty month (12 days/year)
    - non_vacation (Principal / Directorate / Admin): 4 days per duty month (48 days/year)
    - vacation_partial: 1 day/month + (vacation_days_not_availed / total_vacation_days) * 30 per year
    """
    leave_rules = rules["leave"]
    vac_rate = _d(leave_rules["vacation_full_days_per_month"])
    non_vac_rate = _d(leave_rules["non_vacation_days_per_month"])
    partial_bonus_max = _d(leave_rules["partial_vacation_bonus_max_days"])
    max_encash_days = _d(leave_rules["max_encashable_days"])
    divisor = _d(leave_rules["days_per_month_divisor"])

    periods_breakdown: list[dict[str, Any]] = []
    total_earned = Decimal("0")
    total_debited = Decimal("0")
    total_eol_months = 0

    if profile.leave_periods:
        for p in profile.leave_periods:
            if p.from_ym > profile.retirement_ym:
                continue
            effective_to = min(p.to_ym, profile.retirement_ym)
            months = len(iter_months(p.from_ym, effective_to))
            duty_months = max(0, months - p.eol_months)
            total_eol_months += p.eol_months

            if p.duty_type == "vacation_full":
                earned = _d(duty_months) * vac_rate
            elif p.duty_type == "non_vacation":
                earned = _d(duty_months) * non_vac_rate
            else:
                # Partial vacation: 1 day/month + proportionate 30 days per year worked
                years_equiv = _d(duty_months) / Decimal("12")
                ratio = min(
                    Decimal("1"),
                    _d(p.vacation_days_not_availed) / _d(p.total_vacation_days),
                )
                earned = (_d(duty_months) * vac_rate) + (years_equiv * ratio * partial_bonus_max)

            debited = _d(p.lfp_taken_days) + (_d(p.lhp_taken_days) * Decimal("0.5"))
            net = earned - debited
            total_earned += earned
            total_debited += debited

            periods_breakdown.append(
                {
                    "id": p.id,
                    "from_ym": p.from_ym,
                    "to_ym": p.to_ym,
                    "duty_type": p.duty_type,
                    "total_months": months,
                    "duty_months": duty_months,
                    "eol_months": p.eol_months,
                    "earned_days": _r2(earned),
                    "debited_days": _r2(debited),
                    "net_days": _r2(net),
                    "note": p.note,
                }
            )
    else:
        # Default fallback based on profile.department_type
        total_months = len(iter_months(profile.joining_ym, profile.retirement_ym))
        if profile.department_type == "non_vacation":
            default_duty_type = "non_vacation"
            default_rate = non_vac_rate
            default_note = "Default assumption: full service in non-vacation department (4 days/month)"
        else:
            default_duty_type = "vacation_full"
            default_rate = vac_rate
            default_note = "Default assumption: full service in vacation department (1 day/month)"
        earned = _d(total_months) * default_rate
        total_earned = earned
        periods_breakdown.append(
            {
                "id": "default-full-service",
                "from_ym": profile.joining_ym,
                "to_ym": profile.retirement_ym,
                "duty_type": default_duty_type,
                "total_months": total_months,
                "duty_months": total_months,
                "eol_months": 0,
                "earned_days": _r2(earned),
                "debited_days": 0.0,
                "net_days": _r2(earned),
                "note": default_note,
            }
        )

    balance_days = max(Decimal("0"), total_earned - total_debited)
    eligible_lpr_days = min(balance_days, max_encash_days)

    effective_bps = final_bps if final_bps is not None else profile.current_bps
    j_leave = (jurisdiction_config or {}).get("leave", {})
    j_pen = (jurisdiction_config or {}).get("pension", {})
    encash_basis_mode = j_leave.get("encashment_pay_basis", "running_basic_pay")

    if encash_basis_mode == "initial_scale_pay" and pay_scales:
        chart_name = (jurisdiction_config or {}).get("active_pay_chart", "RBPS-2022")
        chart_scales = pay_scales.get("charts", {}).get(chart_name, {}).get("scales", {})
        scale_row = chart_scales.get(str(effective_bps))
        base_pay_for_leave = _d(scale_row["initial"]) if scale_row else _d(final_basic_pay)
        effective_spa = Decimal("0")
        encash_basis_label = f"Initial Pay of BPS-{effective_bps} ({chart_name})"
    else:
        base_pay_for_leave = _d(final_basic_pay)
        allow_spa = j_pen.get("allow_spa_in_pension", True)
        effective_spa = (
            Decimal("0")
            if not allow_spa
            else (
                _d(profile.senior_post_allowance)
                if profile.senior_post_allowance > 0
                else (
                    _d(rules.get("pension", {}).get("bps20_senior_post_allowance_default", 1100))
                    if effective_bps >= 20
                    else Decimal("0")
                )
            )
        )
        encash_basis_label = "Running Basic Pay (+ SPA if BPS-20+)"

    encash_base = base_pay_for_leave + effective_spa
    potential_encashment = (encash_base / divisor) * eligible_lpr_days

    actual_encashment = (
        potential_encashment
        if profile.assumptions.lpr_option == "encash"
        else Decimal("0")
    )

    return {
        "total_earned_days": _r2(total_earned),
        "total_debited_days": _r2(total_debited),
        "total_eol_months": total_eol_months,
        "net_lfp_balance_days": _r2(balance_days),
        "eligible_days_capped_365": _r2(eligible_lpr_days),
        "shortfall_from_365_days": _r2(max(Decimal("0"), max_encash_days - balance_days)),
        "lpr_option": profile.assumptions.lpr_option,
        "encashment_pay_basis_label": encash_basis_label,
        "encashment_base_monthly": _r0(encash_base),
        "potential_encashment_amount": _r0(potential_encashment),
        "actual_encashment_amount": _r0(actual_encashment),
        "periods_breakdown": periods_breakdown,
    }
