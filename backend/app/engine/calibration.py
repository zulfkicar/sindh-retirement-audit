from __future__ import annotations

import math
from typing import Any


def calibrate_vasicek_ar1(
    rates: list[float],
    fiscal_years: list[str] | None = None,
) -> dict[str, Any]:
    """
    Fit discrete-time Vasicek / AR(1) mean-reverting process via OLS/MLE:
        r_t = alpha + phi * r_{t-1} + eps_t

    Long-run equilibrium mean: mu = alpha / (1 - phi).
    Continuous-time mean-reversion speed: kappa = -ln(phi) (when phi > 0).
    Exact delta-method SE for mu accounts for Cov(alpha_hat, phi_hat) = -x_bar * Var(phi_hat).
    """
    if len(rates) < 4:
        raise ValueError(
            "At least 4 rate observations (3 AR(1) transitions) are required for OLS calibration."
        )
    if fiscal_years is not None and len(fiscal_years) != len(rates):
        raise ValueError("fiscal_years length must match rates length.")

    x_t = [float(r) for r in rates[:-1]]
    y_t = [float(r) for r in rates[1:]]
    n_obs = len(x_t)

    x_bar = sum(x_t) / n_obs
    y_bar = sum(y_t) / n_obs

    s_xx = sum((x - x_bar) ** 2 for x in x_t)
    s_xy = sum((x - x_bar) * (y - y_bar) for x, y in zip(x_t, y_t))
    s_yy = sum((y - y_bar) ** 2 for y in y_t)

    if s_xx <= 1e-12:
        raise ValueError("Rate series variance is zero; cannot identify AR(1) parameters.")

    phi_hat = s_xy / s_xx
    alpha_hat = y_bar - phi_hat * x_bar

    residuals = [y - (alpha_hat + phi_hat * x) for x, y in zip(x_t, y_t)]
    ssr = sum(e * e for e in residuals)

    sigma_epsilon = math.sqrt(ssr / (n_obs - 2))
    sigma_mle = math.sqrt(ssr / n_obs)

    phi_var = (sigma_epsilon ** 2) / s_xx
    phi_se = math.sqrt(phi_var)
    alpha_se = sigma_epsilon * math.sqrt((1.0 / n_obs) + (x_bar ** 2) / s_xx)

    if abs(phi_hat) >= 0.999:
        # Guard against unit-root / explosive regime where alpha / (1 - phi) diverges
        mu_hat = sum(rates) / len(rates)
        mu_se = sigma_epsilon / math.sqrt(n_obs)
    else:
        one_minus_phi = 1.0 - phi_hat
        mu_hat = alpha_hat / one_minus_phi
        var_mu = (
            (sigma_epsilon ** 2) / n_obs
            + ((mu_hat - x_bar) ** 2) * (phi_se ** 2)
        ) / (one_minus_phi ** 2)
        mu_se = math.sqrt(max(0.0, var_mu))

    r_squared = 1.0 - (ssr / s_yy) if s_yy > 1e-12 else 0.0
    kappa_continuous = -math.log(phi_hat) if phi_hat > 0.0 else None

    return {
        "regime_start_fy": fiscal_years[0] if fiscal_years else None,
        "regime_end_fy": fiscal_years[-1] if fiscal_years else None,
        "n_observations": len(rates),
        "n_transitions": n_obs,
        "mu_hat": mu_hat,
        "mu_se": mu_se,
        "phi_hat": phi_hat,
        "phi_se": phi_se,
        "alpha_hat": alpha_hat,
        "alpha_se": alpha_se,
        "sigma_epsilon": sigma_epsilon,
        "sigma_mle": sigma_mle,
        "r_squared": r_squared,
        "kappa_continuous": kappa_continuous,
    }


def calibrate_from_rules(
    rules: dict[str, Any],
    start_fy: str = "2000-01",
) -> dict[str, Any]:
    """
    Calibrate the Vasicek AR(1) GP Fund profit rate model from rules['gp_fund_profit_rates']['rates'],
    excluding the pre-2000 30%-bonus structural break by default (fy >= start_fy).
    """
    rates_map: dict[str, float] = rules["gp_fund_profit_rates"]["rates"]
    sorted_fys = sorted(rates_map.keys())

    excluded_pre_2000_count = sum(1 for fy in sorted_fys if fy < start_fy)
    filtered_fys = [fy for fy in sorted_fys if fy >= start_fy]
    filtered_rates = [float(rates_map[fy]) for fy in filtered_fys]

    result = calibrate_vasicek_ar1(filtered_rates, fiscal_years=filtered_fys)
    result["excluded_pre_2000_count"] = excluded_pre_2000_count
    return result
