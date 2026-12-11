from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from app.models import EmployeeProfile

ZERO = Decimal("0")
HUNDRED_TWELVE = Decimal("1200")


def _d(val: float | int | str) -> Decimal:
    return Decimal(str(val))


def _round_pkr(val: Decimal) -> float:
    return float(val.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def parse_ym(ym: str) -> tuple[int, int]:
    y, m = ym.split("-")
    return int(y), int(m)


def format_ym(year: int, month: int) -> str:
    return f"{year:04d}-{month:02d}"


def ym_index(ym: str) -> int:
    y, m = parse_ym(ym)
    return y * 12 + (m - 1)


def iter_months(start_ym: str, end_ym: str) -> list[str]:
    start_i = ym_index(start_ym)
    end_i = ym_index(end_ym)
    if end_i < start_i:
        return []
    result: list[str] = []
    for idx in range(start_i, end_i + 1):
        y, m0 = divmod(idx, 12)
        result.append(format_ym(y, m0 + 1))
    return result


def fiscal_year_for_ym(ym: str) -> str:
    y, m = parse_ym(ym)
    if m >= 7:
        return f"{y}-{str(y + 1)[-2:]}"
    return f"{y - 1}-{str(y)[-2:]}"


def get_bps_for_month(profile: EmployeeProfile, ym: str) -> int:
    bps = profile.current_bps
    sorted_hist = sorted(profile.bps_history, key=lambda x: x.effective_from)
    if sorted_hist:
        bps = sorted_hist[0].bps
        for item in sorted_hist:
            if item.effective_from <= ym:
                bps = item.bps
            else:
                break
    if (
        profile.assumptions.expected_bps20_promotion_ym
        and ym >= profile.assumptions.expected_bps20_promotion_ym
    ):
        bps = max(bps, 20)
    return bps


def get_monthly_subscription(
    profile: EmployeeProfile,
    ym: str,
    bps: int,
    subscription_revisions: list[dict[str, Any]],
) -> tuple[Decimal, str]:
    # Check if within stop-deductions window before retirement
    months_left = ym_index(profile.retirement_ym) - ym_index(ym)
    if (
        profile.stop_gp_deductions_months_before_retirement > 0
        and months_left < profile.stop_gp_deductions_months_before_retirement
    ):
        return ZERO, "Stopped prior to retirement"

    # Check explicit user pay-slip overrides first
    for ov in profile.subscription_overrides:
        if ov.from_ym <= ym <= ov.to_ym:
            return _d(ov.monthly_amount), ov.note or "Pay-slip override"

    # Otherwise lookup official Sindh slab table
    chosen_rev = subscription_revisions[0]
    for rev in subscription_revisions:
        if rev["effective_from"] <= ym:
            chosen_rev = rev
        else:
            break

    amount = chosen_rev["monthly_by_bps"].get(str(bps))
    if amount is None:
        amount = chosen_rev["monthly_by_bps"]["19"]
    return _d(amount), chosen_rev["label"]


def get_profit_rate(
    profile: EmployeeProfile,
    fy: str,
    official_rates: dict[str, float],
) -> tuple[Decimal, str]:
    if profile.interest_free_gp_fund:
        return ZERO, "Interest-Free Option"
    if fy in profile.profit_rate_overrides:
        return _d(profile.profit_rate_overrides[fy]), "Custom Override"
    if fy in official_rates:
        return _d(official_rates[fy]), "Official Notified Rate"
    return _d(profile.assumptions.future_gp_profit_rate), "Projected Future Rate"


def reconstruct_gp_fund(
    profile: EmployeeProfile,
    rules: dict[str, Any],
) -> dict[str, Any]:
    """
    Reconstructs the GP Fund ledger month-by-month from joining_ym to retirement_ym
    using the exact AG Sindh / Pakistan annual compounding formula:
        Annual Profit = (Sum of Monthly Closing Balances in FY * Annual Rate) / 1200
    Also compares each fiscal year against any user-entered AG Sindh Annual Slips
    to pinpoint exact discrepancy years and compounded audit variance.
    """
    official_rates: dict[str, float] = rules["gp_fund_profit_rates"]["rates"]
    sub_revisions: list[dict[str, Any]] = sorted(
        rules["gp_fund_subscriptions"]["revisions"],
        key=lambda r: r["effective_from"],
    )

    months = iter_months(profile.joining_ym, profile.retirement_ym)
    if not months:
        raise ValueError("retirement_ym must be on or after joining_ym")

    # Precompute advance disbursements and refundable recoveries by month
    advances_by_month: dict[str, list[tuple[Decimal, str]]] = {}
    recoveries_by_month: dict[str, Decimal] = {}

    for adv in profile.gp_advances:
        advances_by_month.setdefault(adv.date_ym, []).append(
            (_d(adv.amount), adv.advance_type)
        )
        if adv.advance_type == "refundable" and adv.recovery_installments > 0:
            start_ym = adv.recovery_start_ym or format_ym(
                *(divmod(ym_index(adv.date_ym) + 1, 12)[0], divmod(ym_index(adv.date_ym) + 1, 12)[1] + 1)
            )
            monthly_rec = (
                _d(adv.recovery_monthly)
                if adv.recovery_monthly > 0
                else (_d(adv.amount) / _d(adv.recovery_installments))
            )
            start_i = ym_index(start_ym)
            for k in range(adv.recovery_installments):
                y, m0 = divmod(start_i + k, 12)
                rec_ym = format_ym(y, m0 + 1)
                recoveries_by_month[rec_ym] = recoveries_by_month.get(rec_ym, ZERO) + monthly_rec

    slips_by_fy = {s.fiscal_year: s for s in profile.ag_sindh_slips}

    balance = _d(profile.opening_gp_balance)
    cum_principal = _d(profile.opening_gp_balance)
    total_subscriptions = ZERO
    total_recoveries = ZERO
    total_advances_refundable = ZERO
    total_advances_non_refundable = ZERO
    total_profit = ZERO

    monthly_ledger: list[dict[str, Any]] = []
    yearly_summary: list[dict[str, Any]] = []
    audit_findings: list[dict[str, Any]] = []

    # Group months by Fiscal Year preserving order
    fy_groups: list[tuple[str, list[str]]] = []
    for ym in months:
        fy = fiscal_year_for_ym(ym)
        if not fy_groups or fy_groups[-1][0] != fy:
            fy_groups.append((fy, [ym]))
        else:
            fy_groups[-1][1].append(ym)

    prev_audit_variance: Decimal | None = None

    for fy, fy_months in fy_groups:
        fy_opening = balance
        fy_subs = ZERO
        fy_recs = ZERO
        fy_advs = ZERO
        sum_monthly_closing = ZERO

        for ym in fy_months:
            bps = get_bps_for_month(profile, ym)
            sub, sub_source = get_monthly_subscription(profile, ym, bps, sub_revisions)
            rec = recoveries_by_month.get(ym, ZERO)

            adv_total_m = ZERO
            for amt, adv_type in advances_by_month.get(ym, []):
                adv_total_m += amt
                if adv_type == "refundable":
                    total_advances_refundable += amt
                else:
                    total_advances_non_refundable += amt

            balance = balance + sub + rec - adv_total_m
            if balance < ZERO:
                balance = ZERO

            fy_subs += sub
            fy_recs += rec
            fy_advs += adv_total_m
            cum_principal = max(ZERO, cum_principal + sub + rec - adv_total_m)
            total_subscriptions += sub
            total_recoveries += rec
            sum_monthly_closing += balance

            monthly_ledger.append(
                {
                    "ym": ym,
                    "fiscal_year": fy,
                    "bps": bps,
                    "subscription": _round_pkr(sub),
                    "subscription_source": sub_source,
                    "recovery": _round_pkr(rec),
                    "advance": _round_pkr(adv_total_m),
                    "closing_balance_pre_profit": _round_pkr(balance),
                }
            )

        rate, rate_source = get_profit_rate(profile, fy, official_rates)
        fy_profit = (sum_monthly_closing * rate) / HUNDRED_TWELVE
        balance = balance + fy_profit
        total_profit += fy_profit

        slip = slips_by_fy.get(fy)
        ag_reported_closing: float | None = None
        ag_reported_profit: float | None = None
        audit_variance: float | None = None
        incremental_error: float | None = None
        audit_status: str = "UNVERIFIED"

        if slip is not None:
            ag_reported_closing = slip.reported_closing_balance
            ag_reported_profit = slip.reported_profit
            var_dec = balance - _d(slip.reported_closing_balance)
            audit_variance = _round_pkr(var_dec)
            if prev_audit_variance is None:
                incremental_error = audit_variance
            else:
                # Expected carry-forward of prior variance with this year's markup
                carried = prev_audit_variance * (Decimal("1") + (rate / Decimal("100")))
                incremental_error = _round_pkr(var_dec - carried)
            prev_audit_variance = var_dec

            abs_var = abs(audit_variance)
            if abs_var <= 500:
                audit_status = "MATCH"
            elif abs_var <= 5000:
                audit_status = "MINOR_DIFF"
            else:
                audit_status = "AUDIT_FLAG"

            audit_findings.append(
                {
                    "fiscal_year": fy,
                    "expected_closing_balance": _round_pkr(balance),
                    "ag_reported_closing_balance": ag_reported_closing,
                    "variance": audit_variance,
                    "incremental_new_error": incremental_error,
                    "expected_profit": _round_pkr(fy_profit),
                    "ag_reported_profit": ag_reported_profit,
                    "rate_pct": float(rate),
                    "status": audit_status,
                    "note": slip.note,
                }
            )

        yearly_summary.append(
            {
                "fiscal_year": fy,
                "months_count": len(fy_months),
                "bps_end": get_bps_for_month(profile, fy_months[-1]),
                "opening_balance": _round_pkr(fy_opening),
                "subscriptions": _round_pkr(fy_subs),
                "recoveries": _round_pkr(fy_recs),
                "advances": _round_pkr(fy_advs),
                "profit_rate_pct": float(rate),
                "profit_rate_source": rate_source,
                "profit_earned": _round_pkr(fy_profit),
                "cumulative_principal": _round_pkr(cum_principal),
                "closing_balance": _round_pkr(balance),
                "ag_reported_closing": ag_reported_closing,
                "audit_variance": audit_variance,
                "audit_status": audit_status,
            }
        )

    latest_audit_variance = (
        audit_findings[-1]["variance"] if audit_findings else None
    )

    return {
        "final_balance": _round_pkr(balance),
        "total_subscriptions": _round_pkr(total_subscriptions),
        "total_recoveries": _round_pkr(total_recoveries),
        "total_advances_refundable": _round_pkr(total_advances_refundable),
        "total_advances_non_refundable": _round_pkr(total_advances_non_refundable),
        "total_profit_earned": _round_pkr(total_profit),
        "total_months": len(months),
        "latest_ag_audit_variance": latest_audit_variance,
        "audit_findings": audit_findings,
        "yearly_summary": yearly_summary,
        "monthly_ledger": monthly_ledger,
    }
