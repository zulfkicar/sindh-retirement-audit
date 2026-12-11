import React, { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, Play, SlidersHorizontal, Sparkles, Target, TrendingUp } from "lucide-react";
import { fetchCalibration, runMonteCarloSimulation } from "../api";
import type {
  CalibrationResult,
  EmployeeProfile,
  SimulationConfig,
  SimulationResult,
} from "../types";
import { formatMonthLabel, formatPKR, formatPKRCompact } from "../format";

interface Props {
  profile: EmployeeProfile;
}

const DEFAULT_GP_RATE_MEAN = 11.8;
const DEFAULT_GP_RATE_VOLATILITY = 2.0;

export const SimulationTab: React.FC<Props> = ({ profile }) => {
  const [config, setConfig] = useState<SimulationConfig>({
    n_simulations: 1000,
    gp_rate_mean: DEFAULT_GP_RATE_MEAN,
    gp_rate_volatility: DEFAULT_GP_RATE_VOLATILITY,
    bps20_promotion_prob: profile.retirement_ym >= "2031-01" ? 0.35 : 0.1,
    rbps_merger_prob: 0.75,
    use_36_month_avg_prob: 0.25,
    group_insurance_prob: 0.15,
    seed: 42,
    use_calibrated_ar1: false,
    compute_sobol: true,
    sobol_samples: 256,
  });

  const [calibration, setCalibration] = useState<CalibrationResult | null>(null);
  const [calError, setCalError] = useState<string | null>(null);
  const [sim, setSim] = useState<SimulationResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [metric, setMetric] = useState<"net_cash" | "monthly_pension" | "gp_fund">("net_cash");

  const execute = async (cfg: SimulationConfig) => {
    try {
      setRunning(true);
      setError(null);
      const payload: SimulationConfig = {
        ...cfg,
        compute_sobol: true,
        sobol_samples: cfg.sobol_samples ?? 256,
      };
      const res = await runMonteCarloSimulation(profile, payload);
      setSim(res);
    } catch (err: any) {
      setError(err?.message || "Simulation failed");
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetchCalibration()
      .then((cal) => {
        if (!active) return;
        setCalibration(cal);
        setCalError(null);
        setConfig((prev) =>
          prev.use_calibrated_ar1
            ? {
                ...prev,
                gp_rate_mean: Number(cal.mu_hat.toFixed(2)),
                gp_rate_volatility: Number(cal.sigma_epsilon.toFixed(2)),
              }
            : prev
        );
      })
      .catch((err: any) => {
        if (!active) return;
        setCalError(err?.message || "Calibration metadata unavailable");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    execute(config);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, profile.retirement_ym, profile.current_basic_pay]);

  const activeCalibration = sim?.calibration ?? calibration;

  const handleToggleCalibratedAr1 = (checked: boolean) => {
    let nextConfig: SimulationConfig;
    if (checked && activeCalibration) {
      nextConfig = {
        ...config,
        use_calibrated_ar1: true,
        gp_rate_mean: Number(activeCalibration.mu_hat.toFixed(2)),
        gp_rate_volatility: Number(activeCalibration.sigma_epsilon.toFixed(2)),
      };
    } else if (checked) {
      nextConfig = {
        ...config,
        use_calibrated_ar1: true,
      };
    } else {
      nextConfig = {
        ...config,
        use_calibrated_ar1: false,
        gp_rate_mean: DEFAULT_GP_RATE_MEAN,
        gp_rate_volatility: DEFAULT_GP_RATE_VOLATILITY,
      };
    }
    setConfig(nextConfig);
    execute(nextConfig);
  };

  const activeDist = sim ? sim[metric] : null;

  const combinedSensitivity = useMemo(() => {
    if (!sim || !sim.sobol_sensitivity || sim.sobol_sensitivity.length === 0) {
      return [];
    }
    const pearsonByFactor = new Map(sim.sensitivity.map((item) => [item.factor, item]));
    return sim.sobol_sensitivity.map((sobol) => {
      const pearson = pearsonByFactor.get(sobol.factor);
      return {
        factor: sobol.factor,
        first_order: sobol.first_order,
        total_effect: sobol.total_effect,
        interaction_effect: sobol.interaction_effect,
        correlation: pearson?.correlation ?? 0,
        variance_share_pct: pearson?.variance_share_pct ?? 0,
        direction: pearson?.direction ?? (sobol.first_order >= 0 ? "positive" : "negative"),
      };
    });
  }, [sim]);

  return (
    <div className="space-y-6 animate-enter">
      {/* Config Bar */}
      <div className="bg-white rounded-2xl p-6 shadow-card space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Monte Carlo / AR(1) Stochastic Retirement Simulator
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Simulates {config.n_simulations.toLocaleString()} correlated paths of future GP Fund
              profit rates (mean-reverting Vasicek/AR(1)), RBPS ARA mergers, BPS-20 promotion timing,
              and policy outcomes to find where your package converges.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={config.n_simulations}
              onChange={(e) =>
                setConfig((c) => ({ ...c, n_simulations: Number(e.target.value) }))
              }
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium bg-white"
            >
              <option value={500}>500 runs</option>
              <option value={1000}>1,000 runs</option>
              <option value={2000}>2,000 runs</option>
            </select>
            <button
              type="button"
              onClick={() => execute({ ...config, seed: Math.floor(Math.random() * 100000) })}
              disabled={running}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50 active:scale-[0.96] transition-transform"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? "Simulating..." : `Run ${config.n_simulations.toLocaleString()} Simulations`}
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(config.use_calibrated_ar1)}
                onChange={(e) => handleToggleCalibratedAr1(e.target.checked)}
                disabled={running}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span className="text-xs font-semibold text-slate-800">
                Use Empirically Calibrated Parameters (Vasicek AR(1), 2000–2026)
              </span>
            </label>
            <div className="flex items-center gap-2 text-[11px]">
              {config.use_calibrated_ar1 ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 text-indigo-800 px-2.5 py-0.5 font-medium">
                  <SlidersHorizontal className="w-3 h-3" />
                  AR(1) Calibrated Active
                </span>
              ) : (
                <span className="text-slate-500">
                  Manual baseline (default μ = 11.8%, σ = 2.0%, φ = 0.65)
                </span>
              )}
            </div>
          </div>

          {activeCalibration ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl bg-indigo-50/60 border border-indigo-100 px-3.5 py-2 text-[11px] text-slate-700 tabular-nums">
              <span className="font-semibold text-indigo-900">
                OLS/MLE Fit ({activeCalibration.regime_start_fy}–{activeCalibration.regime_end_fy}):
              </span>
              <span>
                μ̂ = <strong>{activeCalibration.mu_hat.toFixed(2)}%</strong> ±{" "}
                {activeCalibration.mu_se.toFixed(2)}%
              </span>
              <span>
                φ̂ = <strong>{activeCalibration.phi_hat.toFixed(3)}</strong> ±{" "}
                {activeCalibration.phi_se.toFixed(3)}
              </span>
              <span>
                σ<sub>ε</sub> = <strong>{activeCalibration.sigma_epsilon.toFixed(2)}%</strong>
              </span>
              <span>
                R² = <strong>{activeCalibration.r_squared.toFixed(3)}</strong>
              </span>
              <span>
                N = <strong>{activeCalibration.n_transitions}</strong> transitions
              </span>
              <span className="text-slate-500">
                ({activeCalibration.excluded_pre_2000_count} pre-2000 break
                {activeCalibration.excluded_pre_2000_count === 1 ? "" : "s"} excluded)
              </span>
            </div>
          ) : calError ? (
            <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200/80 rounded-xl px-3 py-1.5">
              Calibration endpoint notice: {calError}
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-3 border-t border-slate-100 text-xs">
          <div>
            <div className="flex justify-between font-medium text-slate-700 mb-1">
              <span>
                GP Rate Mean
                {config.use_calibrated_ar1 && (
                  <span className="ml-1 text-[10px] font-semibold text-indigo-600">(μ̂)</span>
                )}
              </span>
              <span className="tabular-nums text-indigo-700">
                {config.gp_rate_mean.toFixed(2)}%
              </span>
            </div>
            <input
              type="range"
              min={7}
              max={16}
              step={0.1}
              value={config.gp_rate_mean}
              disabled={Boolean(config.use_calibrated_ar1)}
              onChange={(e) => setConfig((c) => ({ ...c, gp_rate_mean: Number(e.target.value) }))}
              className="w-full accent-indigo-600 disabled:opacity-50"
            />
            {config.use_calibrated_ar1 && (
              <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                σ<sub>ε</sub> = {config.gp_rate_volatility.toFixed(2)}% locked to AR(1) fit
              </div>
            )}
          </div>

          <div>
            <div className="flex justify-between font-medium text-slate-700 mb-1">
              <span>RBPS Merger Prob</span>
              <span className="tabular-nums text-indigo-700">
                {Math.round(config.rbps_merger_prob * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={config.rbps_merger_prob}
              onChange={(e) =>
                setConfig((c) => ({ ...c, rbps_merger_prob: Number(e.target.value) }))
              }
              className="w-full accent-indigo-600"
            />
          </div>

          <div>
            <div className="flex justify-between font-medium text-slate-700 mb-1">
              <span>BPS-20 Promo Prob</span>
              <span className="tabular-nums text-indigo-700">
                {Math.round(config.bps20_promotion_prob * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={config.bps20_promotion_prob}
              onChange={(e) =>
                setConfig((c) => ({ ...c, bps20_promotion_prob: Number(e.target.value) }))
              }
              className="w-full accent-indigo-600"
            />
          </div>

          <div>
            <div className="flex justify-between font-medium text-slate-700 mb-1">
              <span>36-Mo Avg Pay Risk</span>
              <span className="tabular-nums text-indigo-700">
                {Math.round(config.use_36_month_avg_prob * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={config.use_36_month_avg_prob}
              onChange={(e) =>
                setConfig((c) => ({ ...c, use_36_month_avg_prob: Number(e.target.value) }))
              }
              className="w-full accent-indigo-600"
            />
          </div>

          <div>
            <div className="flex justify-between font-medium text-slate-700 mb-1">
              <span>Group Ins. Payout Prob</span>
              <span className="tabular-nums text-indigo-700">
                {Math.round(config.group_insurance_prob * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={config.group_insurance_prob}
              onChange={(e) =>
                setConfig((c) => ({ ...c, group_insurance_prob: Number(e.target.value) }))
              }
              className="w-full accent-indigo-600"
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl bg-rose-50 ring-1 ring-rose-200 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {sim && activeDist && (
        <>
          {/* Hero Convergence KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-slate-900 text-white rounded-2xl p-5 shadow-card">
              <div className="flex items-center justify-between text-xs uppercase tracking-wider text-slate-300 font-medium">
                <span>Converged Median (P50)</span>
                <Target className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="mt-3 text-2xl font-bold tabular-nums">
                {formatPKR(sim.net_cash.p50)}
              </div>
              <div className="mt-1 text-xs text-slate-400 tabular-nums">
                Mean {formatPKRCompact(sim.net_cash.mean)} · Std ±{formatPKRCompact(sim.net_cash.std)}
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 shadow-card">
              <div className="text-xs uppercase tracking-wider text-slate-500 font-medium">
                Most Probable Peak (Mode)
              </div>
              <div className="mt-3 text-2xl font-bold text-indigo-700 tabular-nums">
                {formatPKR(sim.net_cash.mode)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Highest-density outcome bin across {sim.n_simulations.toLocaleString()} runs
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 shadow-card">
              <div className="text-xs uppercase tracking-wider text-slate-500 font-medium">
                80% Confidence Band (P10–P90)
              </div>
              <div className="mt-3 text-lg font-bold text-slate-900 tabular-nums">
                {formatPKRCompact(sim.net_cash.p10)} – {formatPKRCompact(sim.net_cash.p90)}
              </div>
              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                IQR (P25–P75): {formatPKRCompact(sim.net_cash.p25)} –{" "}
                {formatPKRCompact(sim.net_cash.p75)}
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 shadow-card">
              <div className="text-xs uppercase tracking-wider text-slate-500 font-medium">
                Median Monthly Pension
              </div>
              <div className="mt-3 text-2xl font-bold text-slate-900 tabular-nums">
                {formatPKR(sim.monthly_pension.p50)}
                <span className="text-sm font-normal text-slate-400">/mo</span>
              </div>
              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                P10 {formatPKR(sim.monthly_pension.p10)} – P90 {formatPKR(sim.monthly_pension.p90)}
              </div>
            </div>
          </div>

          {/* Probability Distribution Histogram */}
          <div className="bg-white rounded-2xl p-6 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Outcome Probability Distribution ({formatMonthLabel(sim.retirement_ym)})
                </h3>
                <p className="text-xs text-slate-500">
                  Indigo bars highlight the central 50% (P25–P75) most normal outcome zone.
                </p>
              </div>
              <div className="inline-flex p-1 bg-slate-100 rounded-xl">
                {(
                  [
                    ["net_cash", "Net Cash"],
                    ["gp_fund", "GP Fund"],
                    ["monthly_pension", "Monthly Pension"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setMetric(k)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                      metric === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={activeDist.histogram}
                  margin={{ top: 10, right: 16, left: 4, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="bin_mid"
                    tickFormatter={(v) => formatPKRCompact(Number(v))}
                    tick={{ fontSize: 11, fill: "#64748B" }}
                    minTickGap={18}
                  />
                  <YAxis
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fontSize: 11, fill: "#64748B" }}
                    width={46}
                  />
                  <Tooltip
                    formatter={(val: any, _name: string, props: any) => [
                      `${val}% (${props.payload.count} runs)`,
                      `${formatPKRCompact(props.payload.bin_start)} – ${formatPKRCompact(
                        props.payload.bin_end
                      )}`,
                    ]}
                    labelFormatter={() => "Outcome Range"}
                    contentStyle={{
                      borderRadius: "12px",
                      border: "none",
                      boxShadow: "0 4px 20px rgba(15,23,42,0.12)",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="pct" radius={[6, 6, 0, 0]}>
                    {activeDist.histogram.map((entry, idx) => {
                      const inIqr =
                        entry.bin_mid >= activeDist.p25 && entry.bin_mid <= activeDist.p75;
                      return (
                        <Cell
                          key={idx}
                          fill={inIqr ? "#4F46E5" : "#CBD5E1"}
                        />
                      );
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Convergence Curve + Sobol & Pearson Sensitivity Drivers */}
          <div className="space-y-6">
            {/* Convergence Curve */}
            <div className="bg-white rounded-2xl p-6 shadow-card">
              <div className="flex items-center gap-2 mb-1">
                <Activity className="w-4 h-4 text-emerald-600" />
                <h3 className="text-base font-semibold text-slate-900">
                  Monte Carlo Convergence Diagnostic
                </h3>
              </div>
              <p className="text-xs text-slate-500 mb-4">
                Running Mean (indigo) and Running Median (emerald) stabilizing across{" "}
                {sim.n_simulations.toLocaleString()} iterations.
              </p>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={sim.convergence} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="iteration" tick={{ fontSize: 11, fill: "#64748B" }} />
                    <YAxis
                      domain={["auto", "auto"]}
                      tickFormatter={(v) => formatPKRCompact(Number(v))}
                      tick={{ fontSize: 11, fill: "#64748B" }}
                      width={74}
                    />
                    <Tooltip
                      formatter={(val: any, name: string) => [
                        formatPKR(Number(val)),
                        name === "running_mean" ? "Running Mean" : "Running Median (P50)",
                      ]}
                      labelFormatter={(l) => `After ${l} simulations`}
                      contentStyle={{
                        borderRadius: "12px",
                        border: "none",
                        boxShadow: "0 4px 20px rgba(15,23,42,0.12)",
                        fontSize: "12px",
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="running_mean"
                      stroke="#4F46E5"
                      strokeWidth={2.2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="running_median"
                      stroke="#059669"
                      strokeWidth={2.2}
                      strokeDasharray="5 4"
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Sobol Variance-Based Sensitivity & Pearson r */}
            <div className="bg-white rounded-2xl p-6 shadow-card">
              <div className="flex flex-wrap items-start justify-between gap-2 mb-1">
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-indigo-600" />
                  <h3 className="text-base font-semibold text-slate-900">
                    What Drives Your Outcome Spread? (Sobol Variance Decomposition &amp; Pearson r)
                  </h3>
                </div>
                {combinedSensitivity.length > 0 && (
                  <span className="inline-flex items-center rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-0.5 text-[11px] font-medium tabular-nums">
                    Saltelli Nₛ = {sim.config.sobol_samples ?? 256}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mb-5">
                {combinedSensitivity.length > 0
                  ? `Side-by-side comparison of Sobol First-Order (Sᵢ direct variance share), Total-Effect (Sₜᵢ including interactions), Interaction (Sₜᵢ − Sᵢ), and linear Pearson r across ${sim.n_simulations.toLocaleString()} runs.`
                  : `Share of total Net Cash variance explained by each uncertain factor across ${sim.n_simulations.toLocaleString()} runs.`}
              </p>

              {combinedSensitivity.length > 0 ? (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  {/* Grouped Bar Chart: S_i vs S_Ti */}
                  <div className="xl:col-span-5 h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={combinedSensitivity}
                        layout="vertical"
                        margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                        <XAxis
                          type="number"
                          domain={[0, 1]}
                          tickFormatter={(v) => `${Math.round(Number(v) * 100)}%`}
                          tick={{ fontSize: 11, fill: "#64748B" }}
                        />
                        <YAxis
                          type="category"
                          dataKey="factor"
                          width={145}
                          tick={{ fontSize: 11, fill: "#334155" }}
                        />
                        <Tooltip
                          formatter={(val: any, name: string) => [
                            `${(Number(val) * 100).toFixed(1)}% (${Number(val).toFixed(3)})`,
                            name,
                          ]}
                          contentStyle={{
                            borderRadius: "12px",
                            border: "none",
                            boxShadow: "0 4px 20px rgba(15,23,42,0.12)",
                            fontSize: "12px",
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: "11px" }} />
                        <Bar
                          dataKey="first_order"
                          name="First-Order (Sᵢ)"
                          fill="#4F46E5"
                          radius={[0, 4, 4, 0]}
                          barSize={10}
                        />
                        <Bar
                          dataKey="total_effect"
                          name="Total-Effect (Sₜᵢ)"
                          fill="#0EA5E9"
                          radius={[0, 4, 4, 0]}
                          barSize={10}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Side-by-Side Breakdown Table */}
                  <div className="xl:col-span-7 overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                          <th className="py-2 pr-3 font-semibold">Factor</th>
                          <th className="py-2 px-2.5 text-right font-semibold">
                            First-Order (S<sub>i</sub>)
                          </th>
                          <th className="py-2 px-2.5 text-right font-semibold">
                            Total-Effect (S<sub>Ti</sub>)
                          </th>
                          <th className="py-2 px-2.5 text-right font-semibold">
                            Interaction (S<sub>Ti</sub> − S<sub>i</sub>)
                          </th>
                          <th className="py-2 pl-2.5 text-right font-semibold">Pearson r</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {combinedSensitivity.map((row) => {
                          const hasNotableInteraction = row.interaction_effect >= 0.015;
                          return (
                            <tr key={row.factor} className="hover:bg-slate-50/70">
                              <td className="py-2.5 pr-3 font-medium text-slate-800">
                                {row.factor}
                              </td>
                              <td className="py-2.5 px-2.5 text-right text-indigo-700 font-semibold">
                                {(row.first_order * 100).toFixed(1)}%
                                <span className="ml-1 text-[10px] font-normal text-slate-400">
                                  ({row.first_order.toFixed(3)})
                                </span>
                              </td>
                              <td className="py-2.5 px-2.5 text-right text-sky-700 font-semibold">
                                {(row.total_effect * 100).toFixed(1)}%
                                <span className="ml-1 text-[10px] font-normal text-slate-400">
                                  ({row.total_effect.toFixed(3)})
                                </span>
                              </td>
                              <td className="py-2.5 px-2.5 text-right">
                                <span
                                  className={
                                    hasNotableInteraction
                                      ? "inline-flex items-center gap-1 rounded-md bg-amber-50 text-amber-800 ring-1 ring-amber-200/80 px-1.5 py-0.5 font-semibold"
                                      : "text-slate-600"
                                  }
                                >
                                  {(row.interaction_effect * 100).toFixed(1)}%
                                  {hasNotableInteraction && (
                                    <span className="text-[10px] uppercase tracking-wide">
                                      Nonlinear
                                    </span>
                                  )}
                                </span>
                              </td>
                              <td
                                className={`py-2.5 pl-2.5 text-right font-semibold ${
                                  row.correlation >= 0 ? "text-emerald-700" : "text-rose-600"
                                }`}
                              >
                                {row.correlation > 0 ? "+" : ""}
                                {row.correlation.toFixed(3)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    <p className="mt-3 text-[11px] text-slate-500">
                      Highlighted <strong className="text-amber-800">Nonlinear</strong> gaps (S
                      <sub>Ti</sub> − S<sub>i</sub> ≥ 1.5%) capture compounding interactions between
                      pay-scale mergers, promotions, and multi-year GP profit paths that linear
                      Pearson <em>r</em> misses.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {sim.sensitivity.map((s) => (
                    <div key={s.factor}>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-medium text-slate-800">{s.factor}</span>
                        <span className="tabular-nums text-slate-600">
                          <strong>{s.variance_share_pct}%</strong>{" "}
                          <span className="text-slate-400">
                            (r = {s.correlation > 0 ? "+" : ""}
                            {s.correlation})
                          </span>
                        </span>
                      </div>
                      <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            s.direction === "positive" ? "bg-indigo-600" : "bg-rose-500"
                          }`}
                          style={{ width: `${Math.min(100, s.variance_share_pct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
