from __future__ import annotations

import math
import random
from copy import deepcopy
from typing import Any

from pydantic import BaseModel, Field

from app.engine.calibration import calibrate_from_rules
from app.engine.gp_fund import (
    fiscal_year_for_ym,
    get_bps_for_month,
    get_monthly_subscription,
    iter_months,
    reconstruct_gp_fund,
)
from app.engine.leave import calculate_leave_account
from app.engine.pension import calculate_pension_and_grants, project_basic_pay_series
from app.models import EmployeeProfile

SOBOL_FACTOR_NAMES: tuple[str, ...] = (
    "RBPS Pay-Scale Merger",
    "Future GP Fund Profit Rates",
    "BPS-20 Promotion",
    "36-Month Avg Pay Rule",
    "Group Insurance Payout",
)


class SimulationConfig(BaseModel):
    n_simulations: int = Field(default=1000, ge=100, le=5000)
    gp_rate_mean: float = Field(default=11.8, ge=4.0, le=20.0)
    gp_rate_volatility: float = Field(default=2.0, ge=0.0, le=6.0)
    bps20_promotion_prob: float = Field(default=0.25, ge=0.0, le=1.0)
    rbps_merger_prob: float = Field(default=0.75, ge=0.0, le=1.0)
    use_36_month_avg_prob: float = Field(default=0.25, ge=0.0, le=1.0)
    group_insurance_prob: float = Field(default=0.15, ge=0.0, le=1.0)
    seed: int = Field(default=42)
    use_calibrated_ar1: bool = Field(default=False)
    compute_sobol: bool = Field(default=True)
    sobol_samples: int = Field(default=256, ge=64, le=1024)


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


def _sample_crn_row(rng_obj: random.Random, n_fy: int) -> tuple[Any, ...]:
    """
    Fixed-dimension Common Random Numbers (CRN) sample vector across the 5 factors:
      0: RBPS Pay-Scale Merger       -> (u_occurs, u_year, u_ara23, u_ara24, u_ara26, u_future_ara)
      1: Future GP Fund Profit Rates -> tuple of N(0, 1) shocks of length n_fy
      2: BPS-20 Promotion            -> (u_occurs, u_month)
      3: 36-Month Avg Pay Rule       -> (u_avg36,)
      4: Group Insurance Payout      -> (u_gi,)
    """
    f0_merger = (
        rng_obj.random(),
        rng_obj.random(),
        rng_obj.random(),
        rng_obj.random(),
        rng_obj.random(),
        rng_obj.random(),
    )
    f1_rates = tuple(rng_obj.gauss(0.0, 1.0) for _ in range(n_fy))
    f2_bps20 = (rng_obj.random(), rng_obj.random())
    f3_avg36 = (rng_obj.random(),)
    f4_gi = (rng_obj.random(),)
    return (f0_merger, f1_rates, f2_bps20, f3_avg36, f4_gi)


def _weighted_choice_from_u(
    candidates: list[int],
    weights: list[float],
    u: float,
) -> int:
    total_w = sum(weights)
    if total_w <= 0:
        return candidates[-1]
    target = u * total_w
    cum = 0.0
    for val, w in zip(candidates, weights):
        cum += w
        if target <= cum:
            return val
    return candidates[-1]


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

    Also computes Saltelli Sobol First-Order (S_i) and Total-Effect (S_Ti) sensitivity
    indices via Common Random Numbers (CRN) when config.compute_sobol is True.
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
    candidate_merger_years = [
        yr for yr in (2029, 2030, 2031, 2032) if f"{yr}-07" <= eff_profile.retirement_ym
    ]
    # Weights favoring 2030 & 2031 (4-5 yrs after RBPS-2026)
    year_weights_map = {2029: 0.12, 2030: 0.43, 2031: 0.35, 2032: 0.10}
    candidate_merger_weights = [year_weights_map.get(y, 0.25) for y in candidate_merger_years]

    # Valid months for potential BPS-20 promotion
    promo_start = max("2027-01", eff_profile.current_pay_as_of_ym)
    promo_months = iter_months(promo_start, eff_profile.retirement_ym)
    if len(promo_months) > 3:
        promo_months = promo_months[:-3]

    # Calibrated vs manual AR(1) GP Fund profit rate parameters
    calibration_data: dict[str, Any] | None = None
    if config.use_calibrated_ar1:
        calibration_data = calibrate_from_rules(rules)
        ar1_mu = float(calibration_data["mu_hat"])
        ar1_phi = float(calibration_data["phi_hat"])
        ar1_sigma = float(calibration_data["sigma_epsilon"])
    else:
        ar1_mu = config.gp_rate_mean
        ar1_phi = 0.65
        ar1_sigma = config.gp_rate_volatility

    last_known_rate = float(rules["gp_fund_profit_rates"]["rates"].get("2025-26", 12.05))
    n_fy = len(future_fy_groups)

    def _evaluate_single_path(crn_row: tuple[Any, ...]) -> dict[str, float]:
        f0_merger, f1_rates, f2_bps20, f3_avg36, f4_gi = crn_row
        u_merger_occurs, u_merger_yr, u_ara23, u_ara24, u_ara26, u_future_ara = f0_merger
        u_bps20_occurs, u_bps20_month = f2_bps20
        (u_avg36,) = f3_avg36
        (u_gi,) = f4_gi

        sim_profile = eff_profile.model_copy(
            update={"assumptions": eff_profile.assumptions.model_copy()}
        )

        # A. AR(1) GP Fund profit rate path for each future FY
        cur_rate = last_known_rate
        fy_rates: dict[str, float] = {}
        for (fy, _), z_shock in zip(future_fy_groups, f1_rates):
            shock = ar1_sigma * z_shock
            cur_rate = ar1_mu + ar1_phi * (cur_rate - ar1_mu) + shock
            cur_rate = max(6.0, min(20.0, cur_rate))
            fy_rates[fy] = cur_rate
        avg_sim_gp_rate = (
            sum(fy_rates.values()) / len(fy_rates) if fy_rates else ar1_mu
        )

        # B. BPS-20 promotion
        got_bps20 = 0.0
        if (
            eff_profile.current_bps < 20
            and promo_months
            and u_bps20_occurs < config.bps20_promotion_prob
        ):
            promo_idx = min(len(promo_months) - 1, int(u_bps20_month * len(promo_months)))
            sim_profile.assumptions.expected_bps20_promotion_ym = promo_months[promo_idx]
            got_bps20 = 1.0
        else:
            sim_profile.assumptions.expected_bps20_promotion_ym = (
                eff_profile.assumptions.expected_bps20_promotion_ym
            )
            if sim_profile.assumptions.expected_bps20_promotion_ym:
                got_bps20 = 1.0

        # C. RBPS Merger (only if candidate years exist before retirement)
        merger_occurred = 0.0
        if candidate_merger_years:
            eff_merger_prob = (
                config.rbps_merger_prob * 0.20
                if candidate_merger_years == [2029]
                else config.rbps_merger_prob
            )
            if u_merger_occurs < eff_merger_prob:
                chosen_yr = _weighted_choice_from_u(
                    candidate_merger_years,
                    candidate_merger_weights,
                    u_merger_yr,
                )
                sim_profile.assumptions.rbps_merger_year = chosen_yr
                sim_profile.assumptions.merge_ara_2023 = u_ara23 < 0.78
                sim_profile.assumptions.merge_ara_2024 = u_ara24 < 0.68
                sim_profile.assumptions.merge_ara_2026 = u_ara26 < 0.90
                sim_profile.assumptions.merge_future_ara_pct = (
                    round(u_future_ara * 12.0, 1) if chosen_yr >= 2030 else 0.0
                )
                merger_occurred = 1.0
            else:
                sim_profile.assumptions.rbps_merger_year = None
        else:
            sim_profile.assumptions.rbps_merger_year = None

        # D. Policy flags
        use_avg36 = u_avg36 < config.use_36_month_avg_prob
        sim_profile.assumptions.use_36_month_average_pay = use_avg36

        inc_gi = u_gi < config.group_insurance_prob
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
        gp_final = float(round(gp_bal))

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

        return {
            "net_cash": float(net_cash),
            "gp_final": gp_final,
            "commutation_lump_sum": float(pen["commutation_lump_sum"]),
            "total_monthly_pension": float(pen["total_monthly_pension"]),
            "avg_sim_gp_rate": float(avg_sim_gp_rate),
            "merger_jump": float(pay_proj["final_basic_pay"]) if merger_occurred else 0.0,
            "got_bps20": got_bps20,
            "use_avg36": 1.0 if use_avg36 else 0.0,
            "inc_gi": 1.0 if inc_gi else 0.0,
        }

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

    for i in range(1, n + 1):
        crn_row = _sample_crn_row(rng, n_fy)
        path_res = _evaluate_single_path(crn_row)

        net_cash = path_res["net_cash"]
        net_cash_samples.append(net_cash)
        gp_samples.append(path_res["gp_final"])
        comm_samples.append(path_res["commutation_lump_sum"])
        pension_samples.append(path_res["total_monthly_pension"])

        f_gp_rate.append(path_res["avg_sim_gp_rate"])
        f_merger_jump.append(path_res["merger_jump"])
        f_bps20.append(path_res["got_bps20"])
        f_avg36.append(path_res["use_avg36"])
        f_gi.append(path_res["inc_gi"])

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

    # Saltelli Sobol First-Order (S_i) & Total-Effect (S_Ti) with isolated CRN RNG stream
    sobol_sensitivity: list[dict[str, Any]] = []
    if config.compute_sobol:
        n_s = config.sobol_samples
        sobol_rng = random.Random(config.seed + 100003)

        mat_a = [_sample_crn_row(sobol_rng, n_fy) for _ in range(n_s)]
        mat_b = [_sample_crn_row(sobol_rng, n_fy) for _ in range(n_s)]

        y_a = [_evaluate_single_path(row)["net_cash"] for row in mat_a]
        y_b = [_evaluate_single_path(row)["net_cash"] for row in mat_b]

        y_all = y_a + y_b
        mu_all = sum(y_all) / len(y_all)
        v_y = sum((y - mu_all) ** 2 for y in y_all) / (len(y_all) - 1)

        if v_y <= 1e-12:
            for factor_name in SOBOL_FACTOR_NAMES:
                sobol_sensitivity.append(
                    {
                        "factor": factor_name,
                        "first_order": 0.0,
                        "total_effect": 0.0,
                        "interaction_effect": 0.0,
                    }
                )
        else:
            y_a_c = [y - mu_all for y in y_a]
            y_b_c = [y - mu_all for y in y_b]

            for idx_factor, factor_name in enumerate(SOBOL_FACTOR_NAMES):
                y_ab = [
                    _evaluate_single_path(
                        tuple(
                            mat_b[m][j] if j == idx_factor else mat_a[m][j]
                            for j in range(5)
                        )
                    )["net_cash"]
                    for m in range(n_s)
                ]
                y_ab_c = [y - mu_all for y in y_ab]

                s_i = (
                    sum(
                        yb * (yab - ya)
                        for ya, yb, yab in zip(y_a_c, y_b_c, y_ab_c)
                    )
                    / n_s
                ) / v_y
                s_ti = (
                    0.5
                    * sum((ya - yab) ** 2 for ya, yab in zip(y_a_c, y_ab_c))
                    / n_s
                ) / v_y
                interaction = max(0.0, round(s_ti - s_i, 4))
                sobol_sensitivity.append(
                    {
                        "factor": factor_name,
                        "first_order": round(s_i, 4),
                        "total_effect": round(s_ti, 4),
                        "interaction_effect": interaction,
                    }
                )

            sobol_sensitivity.sort(key=lambda x: x["total_effect"], reverse=True)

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
        "sobol_sensitivity": sobol_sensitivity,
        "calibration": calibration_data,
    }
