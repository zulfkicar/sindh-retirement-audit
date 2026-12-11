import React, { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, Play, Sparkles, Target, TrendingUp } from "lucide-react";
import { runMonteCarloSimulation } from "../api";
import type { EmployeeProfile, SimulationConfig, SimulationResult } from "../types";
import { formatMonthLabel, formatPKR, formatPKRCompact } from "../format";

interface Props {
  profile: EmployeeProfile;
}

export const SimulationTab: React.FC<Props> = ({ profile }) => {
  const [config, setConfig] = useState<SimulationConfig>({
    n_simulations: 1000,
    gp_rate_mean: 11.8,
    gp_rate_volatility: 2.0,
    bps20_promotion_prob: profile.retirement_ym >= "2031-01" ? 0.35 : 0.1,
    rbps_merger_prob: 0.75,
    use_36_month_avg_prob: 0.25,
    group_insurance_prob: 0.15,
    seed: 42,
  });

  const [sim, setSim] = useState<SimulationResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [metric, setMetric] = useState<"net_cash" | "monthly_pension" | "gp_fund">("net_cash");

  const execute = async (cfg: SimulationConfig) => {
    try {
      setRunning(true);
      setError(null);
      const res = await runMonteCarloSimulation(profile, cfg);
      setSim(res);
    } catch (err: any) {
      setError(err?.message || "Simulation failed");
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    execute(config);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, profile.retirement_ym, profile.current_basic_pay]);

  const activeDist = sim ? sim[metric] : null;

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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-3 border-t border-slate-100 text-xs">
          <div>
            <div className="flex justify-between font-medium text-slate-700 mb-1">
              <span>GP Rate Mean</span>
              <span className="tabular-nums text-indigo-700">{config.gp_rate_mean.toFixed(1)}%</span>
            </div>
            <input
              type="range"
              min={7}
              max={16}
              step={0.2}
              value={config.gp_rate_mean}
              onChange={(e) => setConfig((c) => ({ ...c, gp_rate_mean: Number(e.target.value) }))}
              className="w-full accent-indigo-600"
            />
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

          {/* Convergence Curve + Sensitivity Drivers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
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

            {/* Sensitivity Drivers */}
            <div className="bg-white rounded-2xl p-6 shadow-card">
              <div className="flex items-center gap-2 mb-1">
                <TrendingUp className="w-4 h-4 text-indigo-600" />
                <h3 className="text-base font-semibold text-slate-900">
                  What Drives Your Outcome Spread?
                </h3>
              </div>
              <p className="text-xs text-slate-500 mb-5">
                Share of total Net Cash variance explained by each uncertain factor across{" "}
                {sim.n_simulations.toLocaleString()} runs.
              </p>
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
            </div>
          </div>
        </>
      )}
    </div>
  );
};
