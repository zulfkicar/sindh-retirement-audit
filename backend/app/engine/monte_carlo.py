from __future__ import annotations

import math
import random
from copy import deepcopy
from typing import Any

from pydantic import BaseModel, Field

from app.engine.gp_fund import (
    fiscal_year_for_ym,
    get_bps_for_month,
    get_monthly_subscription,
    iter_months,
    reconstruct_gp_fund,
    ym_index,
)
from app.engine.leave import calculate_leave_account
from app.engine.pension import calculate_pension_and_grants, project_basic_pay_series
from app.models import EmployeeProfile


class SimulationConfig(BaseModel):
    n_simulations: int = Field(default=1000, ge=100, le=5000)
    gp_rate_mean: float = Field(default=11.8, ge=4.0, le=20.0)
    gp_rate_volatility: float = Field(default=2.0, ge=0.0, le=6.0)
    bps20_promotion_prob: float = Field(default=0.25, ge=0.0, le=1.0)
    rbps_merger_prob: float = Field(default=0.75, ge=0.0, le=1.0)
    use_36_month_avg_prob: float = Field(default=0.25, ge=0.0, le=1.0)
    group_insurance_prob: float = Field(default=0.15, ge=0.0, le=1.0)
    seed: int = Field(default=42)


class SimulationRequest(BaseModel):
    profile: EmployeeProfile
    config: SimulationConfig = Field(default_factory=SimulationConfig)


def _percentile(sorted_vals: list[float], p: float) -> float:
    if not sorted_vals:
        return 0.0
    k = (len(sorted_vals) - 1) * p
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return sorted_vals[int(k)]
    return sorted_vals[f] + (sorted_vals[c] - sorted_vals[f]) * (k - f)


def _summarize_distribution(values: list[float], n_bins: int = 20) -> dict[str, Any]:
    s = sorted(values)
    n = len(s)
    mean = sum(s) / n
    var = sum((x - mean) ** 2 for x in s) / max(1, n - 1)
    std = math.sqrt(var)

    lo, hi = s[0], s[-1]
    if hi <= lo:
        hi = lo + 1.0
    bin_w = (hi - lo) / n_bins
    counts = [0] * n_bins
    for x in s:
        idx = min(n_bins - 1, int((x - lo) / bin_w))
        counts[idx] += 1

    peak_idx = max(range(n_bins), key=lambda i: counts[i])
    mode_center = lo + (peak_idx + 0.5) * bin_w

    histogram = []
    for i in range(n_bins):
        b_start = lo + i * bin_w
        b_end = b_start + bin_w
        b_mid = (b_start + b_end) / 2.0
        histogram.append(
            {
                "bin_start": round(b_start),
                "bin_end": round(b_end),
                "bin_mid": round(b_mid),
                "count": counts[i],
                "pct": round((counts[i] / n) * 100.0, 1),
            }
        )

    return {
        "min": round(lo),
        "p10": round(_percentile(s, 0.10)),
        "p25": round(_percentile(s, 0.25)),
        "p50": round(_percentile(s, 0.50)),
        "mean": round(mean),
        "mode": round(mode_center),
        "p75": round(_percentile(s, 0.75)),
        "p90": round(_percentile(s, 0.90)),
        "max": round(hi),
        "std": round(std),
        "histogram": histogram,
    }


def _pearson_corr(xs: list[float], ys: list[float]) -> float:
    n = len(xs)
    if n < 2:
        return 0.0
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    dx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    dy = math.sqrt(sum((y - my) ** 2 for y in ys))
    if dx == 0 or dy == 0:
        return 0.0
    return num / (dx * dy)


def run_monte_carlo(
    profile: EmployeeProfile,
    rules: dict[str, Any],
    config: SimulationConfig,
) -> dict[str, Any]:
    """
    Runs N stochastic simulations combining:
    1. Mean-reverting AR(1) Vasicek path for future annual GP Fund profit rates
    2. Stochastic RBPS merger timing (2029-2032) & ARA subset (ARA-23, ARA-24, ARA-26, future)
    3. Stochastic BPS-20 promotion timing
    4. Policy toggles (36-month avg pay rule, Group Insurance retirement payout)

    Precomputes historical GP Fund closing balance through FY 2025-26 once for speed (<150ms for 1,000 runs).
    """
    rng = random.Random(config.seed)
    n = config.n_simulations

    # Determine effective retirement month
    eff_profile = deepcopy(profile)
    if (
        profile.assumptions.early_retirement_ym
        and profile.assumptions.early_retirement_ym < profile.retirement_ym
    ):
        eff_profile.retirement_ym = profile.assumptions.early_retirement_ym

    # 1. Precompute historical GP Fund up through FY 2025-26 (2026-06) once
    hist_cutoff = "2026-06"
    sub_revisions = sorted(
        rules["gp_fund_subscriptions"]["revisions"],
        key=lambda r: r["effective_from"],
    )

    if eff_profile.joining_ym <= hist_cutoff and eff_profile.retirement_ym > hist_cutoff:
        hist_profile = deepcopy(eff_profile)
        hist_profile.retirement_ym = hist_cutoff
        hist_profile.stop_gp_deductions_months_before_retirement = 0
        hist_gp = reconstruct_gp_fund(hist_profile, rules)
        base_gp_2026 = hist_gp["final_balance"]
        future_months = iter_months("2026-07", eff_profile.retirement_ym)
    else:
        base_gp = reconstruct_gp_fund(eff_profile, rules)
        base_gp_2026 = base_gp["final_balance"]
        future_months = []

    # Group future months by Fiscal Year
    future_fy_groups: list[tuple[str, list[str]]] = []
    for ym in future_months:
        fy = fiscal_year_for_ym(ym)
        if not future_fy_groups or future_fy_groups[-1][0] != fy:
            future_fy_groups.append((fy, [ym]))
        else:
            future_fy_groups[-1][1].append(ym)

    # Precompute baseline leave balance (doesn't change across stochastic pay/GP draws)
    base_pay_proj = project_basic_pay_series(eff_profile, rules)
    base_leave = calculate_leave_account(
        profile=eff_profile,
        final_basic_pay=base_pay_proj["final_basic_pay"],
        rules=rules["pension_and_grants"],
        final_bps=base_pay_proj["final_bps"],
    )
    total_eol = base_leave["total_eol_months"]
    eligible_leave_days = base_leave["eligible_days_capped_365"]

    # Determine valid merger years before retirement
    ret_year = int(eff_profile.retirement_ym.split("-")[0])
    candidate_merger_years = [
        yr for yr in (2029, 2030, 2031, 2032) if f"{yr}-07" <= eff_profile.retirement_ym
    ]
    # Weights favoring 2030 & 2031 (4-5 yrs after RBPS-2026)
    year_weights_map = {2029: 0.12, 2030: 0.43, 2031: 0.35, 2032: 0.10}

    # Valid months for potential BPS-20 promotion
    promo_start = max("2027-01", eff_profile.current_pay_as_of_ym)
    promo_months = iter_months(promo_start, eff_profile.retirement_ym)
    if len(promo_months) > 3:
        promo_months = promo_months[:-3]

    net_cash_samples: list[float] = []
    gp_samples: list[float] = []
    comm_samples: list[float] = []
    pension_samples: list[float] = []

    # Factor tracking for sensitivity correlation
    f_gp_rate: list[float] = []
    f_merger_jump: list[float] = []
    f_bps20: list[float] = []
    f_avg36: list[float] = []
    f_gi: list[float] = []

    convergence_points: list[dict[str, Any]] = []
    running_sum = 0.0
    checkpoints = set(
        [10, 25, 50, 100, 150, 200, 300, 400, 500, 650, 800, 1000, n]
    )

    phi = 0.65  # AR(1) mean-reversion persistence
    last_known_rate = float(rules["gp_fund_profit_rates"]["rates"].get("2025-26", 12.05))
    gi_map = rules["pension_and_grants"]["grants"].get("group_insurance_sum_assured_by_bps", {})

    for i in range(1, n + 1):
        sim_profile = deepcopy(eff_profile)

        # A. Sample AR(1) GP Fund profit rate path for each future FY
        cur_rate = last_known_rate
        fy_rates: dict[str, float] = {}
        for fy, _ in future_fy_groups:
            shock = rng.gauss(0.0, config.gp_rate_volatility)
            cur_rate = config.gp_rate_mean + phi * (cur_rate - config.gp_rate_mean) + shock
            cur_rate = max(6.0, min(20.0, cur_rate))
            fy_rates[fy] = cur_rate
        avg_sim_gp_rate = (
            sum(fy_rates.values()) / len(fy_rates) if fy_rates else config.gp_rate_mean
        )

        # B. Sample BPS-20 promotion
        got_bps20 = 0.0
        if eff_profile.current_bps < 20 and promo_months and rng.random() < config.bps20_promotion_prob:
            sim_profile.assumptions.expected_bps20_promotion_ym = rng.choice(promo_months)
            got_bps20 = 1.0
        else:
            sim_profile.assumptions.expected_bps20_promotion_ym = (
                eff_profile.assumptions.expected_bps20_promotion_ym
            )
            if sim_profile.assumptions.expected_bps20_promotion_ym:
                got_bps20 = 1.0

        # C. Sample RBPS Merger (only if candidate years exist before retirement)
        merger_occurred = 0.0
        if candidate_merger_years:
            # Lower effective merger probability if only 2029 is available (just 3 yrs after 2026)
            eff_merger_prob = (
                config.rbps_merger_prob * 0.20
                if candidate_merger_years == [2029]
                else config.rbps_merger_prob
            )
            if rng.random() < eff_merger_prob:
                weights = [year_weights_map.get(y, 0.25) for y in candidate_merger_years]
                chosen_yr = rng.choices(candidate_merger_years, weights=weights, k=1)[0]
                sim_profile.assumptions.rbps_merger_year = chosen_yr
                sim_profile.assumptions.merge_ara_2023 = rng.random() < 0.78
                sim_profile.assumptions.merge_ara_2024 = rng.random() < 0.68
                sim_profile.assumptions.merge_ara_2026 = rng.random() < 0.90
                sim_profile.assumptions.merge_future_ara_pct = (
                    round(rng.uniform(0.0, 12.0), 1) if chosen_yr >= 2030 else 0.0
                )
                merger_occurred = 1.0
            else:
                sim_profile.assumptions.rbps_merger_year = None
        else:
            sim_profile.assumptions.rbps_merger_year = None

        # D. Sample policy flags
        use_avg36 = rng.random() < config.use_36_month_avg_prob
        sim_profile.assumptions.use_36_month_average_pay = use_avg36

        inc_gi = rng.random() < config.group_insurance_prob
        sim_profile.assumptions.include_group_insurance_refund = inc_gi

        # Fast forward GP Fund from FY25-26 balance using sampled FY rates
        gp_bal = base_gp_2026
        for fy, fy_months in future_fy_groups:
            sum_m = 0.0
            for ym in fy_months:
                bps_m = get_bps_for_month(sim_profile, ym)
                sub_dec, _ = get_monthly_subscription(sim_profile, ym, bps_m, sub_revisions)
                gp_bal += float(sub_dec)
                sum_m += gp_bal
            if not sim_profile.interest_free_gp_fund:
                gp_bal += (sum_m * fy_rates[fy]) / 1200.0
        gp_final = round(gp_bal)

        # Pay projection + Pension + Grants
        pay_proj = project_basic_pay_series(sim_profile, rules)
        pen = calculate_pension_and_grants(sim_profile, pay_proj, total_eol, rules)

        # Leave encashment scaled to simulated final basic pay
        if sim_profile.assumptions.lpr_option == "encash":
            eff_spa = pen["senior_post_allowance_included"]
            leave_cash = round(((pay_proj["final_basic_pay"] + eff_spa) / 30.0) * eligible_leave_days)
        else:
            leave_cash = 0.0

        gross_cash = (
            pen["commutation_lump_sum"]
            + gp_final
            + leave_cash
            + pen["benevolent_farewell_grant"]
            + pen["group_insurance_payout"]
        )
        net_cash = max(0.0, gross_cash - sim_profile.assumptions.pending_recoveries_hba_car)

        net_cash_samples.append(net_cash)
        gp_samples.append(gp_final)
        comm_samples.append(pen["commutation_lump_sum"])
        pension_samples.append(pen["total_monthly_pension"])

        f_gp_rate.append(avg_sim_gp_rate)
        f_merger_jump.append(pay_proj["final_basic_pay"] if merger_occurred else 0.0)
        f_bps20.append(got_bps20)
        f_avg36.append(1.0 if use_avg36 else 0.0)
        f_gi.append(1.0 if inc_gi else 0.0)

        running_sum += net_cash
        if i in checkpoints:
            sub_sorted = sorted(net_cash_samples)
            convergence_points.append(
                {
                    "iteration": i,
                    "running_mean": round(running_sum / i),
                    "running_median": round(_percentile(sub_sorted, 0.50)),
                    "running_p10": round(_percentile(sub_sorted, 0.10)),
                    "running_p90": round(_percentile(sub_sorted, 0.90)),
                }
            )

    # Sensitivity drivers (squared correlation share + direction)
    raw_drivers = [
        ("RBPS Pay-Scale Merger", _pearson_corr(f_merger_jump, net_cash_samples)),
        ("Future GP Fund Profit Rates", _pearson_corr(f_gp_rate, net_cash_samples)),
        ("BPS-20 Promotion", _pearson_corr(f_bps20, net_cash_samples)),
        ("36-Month Avg Pay Rule", _pearson_corr(f_avg36, net_cash_samples)),
        ("Group Insurance Payout", _pearson_corr(f_gi, net_cash_samples)),
    ]
    total_r2 = sum(r * r for _, r in raw_drivers) or 1.0
    sensitivity = sorted(
        [
            {
                "factor": label,
                "correlation": round(r, 3),
                "variance_share_pct": round(((r * r) / total_r2) * 100.0, 1),
                "direction": "positive" if r >= 0 else "negative",
            }
            for label, r in raw_drivers
        ],
        key=lambda x: x["variance_share_pct"],
        reverse=True,
    )

    return {
        "n_simulations": n,
        "retirement_ym": eff_profile.retirement_ym,
        "config": config.model_dump(),
        "net_cash": _summarize_distribution(net_cash_samples),
        "gp_fund": _summarize_distribution(gp_samples),
        "commutation": _summarize_distribution(comm_samples),
        "monthly_pension": _summarize_distribution(pension_samples),
        "convergence": convergence_points,
        "sensitivity": sensitivity,
    }
