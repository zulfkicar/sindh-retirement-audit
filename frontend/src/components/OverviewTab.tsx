import React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Scatter,
  ComposedChart,
  Line,
} from "recharts";
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  CalendarClock,
  CheckCircle2,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import type { CalculationResult, EmployeeProfile } from "../types";
import { formatMonthLabel, formatPKR, formatPKRCompact } from "../format";

interface Props {
  profile: EmployeeProfile;
  result: CalculationResult;
  rules?: Record<string, any> | null;
  onUpdateProfile: (next: EmployeeProfile) => void;
  onNavigateTab: (tab: string) => void;
}

export const OverviewTab: React.FC<Props> = ({
  profile,
  result,
  rules,
  onUpdateProfile,
  onNavigateTab,
}) => {
  const {
    summary,
    pension_and_grants: pg,
    leave,
    gp_fund: gp,
    scenarios,
    early_retirement_comparison: earlyCmp,
  } = result;

  const shiftYearsBefore = (ym: string, yearsBack: number): string => {
    const [y, m] = ym.split("-").map(Number);
    return `${y - yearsBack}-${String(m).padStart(2, "0")}`;
  };

  const chartData = gp.yearly_summary.map((row) => ({
    fy: row.fiscal_year,
    expected: row.closing_balance,
    principal: row.cumulative_principal ?? undefined,
    agReported: row.ag_reported_closing ?? undefined,
    profit: row.profit_earned,
  }));

  const components = [
    {
      label: "Commutation (35% Lump Sum)",
      sub: `${pg.commutation_percentage}% of Rs. ${pg.gross_monthly_pension.toLocaleString("en-PK")}/mo × 12 × ${pg.commutation_factor}`,
      value: summary.commutation_lump_sum,
      color: "bg-indigo-600",
    },
    {
      label: "GP Fund Final Balance",
      sub: `${gp.total_months} months reconstructed (${gp.audit_findings.length} AG slip${gp.audit_findings.length === 1 ? "" : "s"} audited)`,
      value: summary.gp_fund_final_balance,
      color: "bg-emerald-600",
    },
    {
      label: "Leave Encashment (LPR)",
      sub:
        leave.lpr_option === "encash"
          ? `${leave.eligible_days_capped_365} days eligible (cap 365)`
          : "Opted to avail LPR off (Rs. 0 encashment)",
      value: summary.leave_encashment,
      color: "bg-amber-500",
    },
    {
      label: "Benevolent Fund Farewell Grant",
      sub: "1 month's last drawn Basic Pay (Sindh BF Rules)",
      value: summary.benevolent_farewell_grant,
      color: "bg-sky-500",
    },
    {
      label: "Group Insurance",
      sub: profile.assumptions.include_group_insurance_refund
        ? "Custom policy override enabled"
        : "Risk-only in Sindh (Rs. 0 on normal retirement)",
      value: summary.group_insurance,
      color: "bg-slate-400",
    },
  ];

  const totalForBars = Math.max(1, summary.gross_total_lump_sum);

  const updateAssumption = <K extends keyof EmployeeProfile["assumptions"]>(
    key: K,
    val: EmployeeProfile["assumptions"][K]
  ) => {
    onUpdateProfile({
      ...profile,
      assumptions: { ...profile.assumptions, [key]: val },
    });
  };

  return (
    <div className="space-y-6 animate-enter">
      {/* Hero KPI Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 text-white rounded-2xl p-5 shadow-card flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-300 text-xs font-medium uppercase tracking-wider">
            <span>Net Cash at Retirement</span>
            <Banknote className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-3">
            <div className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
              {formatPKR(summary.net_cash_at_retirement)}
            </div>
            <div className="mt-1 text-xs text-slate-400 tabular-nums">
              {formatPKRCompact(summary.net_cash_at_retirement)} ·{" "}
              {result.is_early_retirement ? "Early Ret." : "Retiring"}{" "}
              {formatMonthLabel(result.retirement_ym)}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 shadow-card flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase tracking-wider">
            <span>Monthly Net Pension</span>
            <CalendarClock className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-900 tabular-nums">
              {formatPKR(summary.monthly_net_pension)}
              <span className="text-sm font-normal text-slate-400">/mo</span>
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">
              Base {formatPKR(pg.net_monthly_pension_base)} + Med{" "}
              {formatPKR(pg.monthly_medical_allowance)}
              {pg.monthly_orderly_allowance > 0 && (
                <> + Orderly {formatPKR(pg.monthly_orderly_allowance)}</>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 shadow-card flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase tracking-wider">
            <span>Projected Final Basic Pay</span>
            <TrendingUp className="w-4 h-4 text-sky-500" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-900 tabular-nums">
              {formatPKR(result.pay_projection.final_basic_pay)}
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">
              BPS-{result.pay_projection.final_bps}
              {result.pay_projection.final_stage !== undefined && (
                <> · Stage {result.pay_projection.final_stage}/{result.pay_projection.final_max_stages}</>
              )}{" "}
              · {pg.qualifying_service_years_counted} yrs service
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab("gp-audit")}
          className={`text-left rounded-2xl p-5 shadow-card transition-transform active:scale-[0.98] flex flex-col justify-between ${
            summary.latest_ag_audit_variance !== null &&
            Math.abs(summary.latest_ag_audit_variance) > 5000
              ? "bg-rose-50 ring-1 ring-rose-200"
              : "bg-white"
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-500">
            <span>AG Sindh GP Audit Diff</span>
            {summary.latest_ag_audit_variance !== null &&
            Math.abs(summary.latest_ag_audit_variance) > 5000 ? (
              <AlertTriangle className="w-4 h-4 text-rose-600" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            )}
          </div>
          <div className="mt-3">
            <div
              className={`text-2xl font-bold tabular-nums ${
                summary.latest_ag_audit_variance !== null &&
                Math.abs(summary.latest_ag_audit_variance) > 5000
                  ? "text-rose-700"
                  : "text-slate-900"
              }`}
            >
              {summary.latest_ag_audit_variance !== null
                ? `${summary.latest_ag_audit_variance > 0 ? "+" : ""}${formatPKR(
                    summary.latest_ag_audit_variance
                  )}`
                : "No Slips Yet"}
            </div>
            <div className="mt-1 text-xs text-slate-500 flex items-center gap-1">
              <span>
                {summary.latest_ag_audit_variance !== null
                  ? summary.latest_ag_audit_variance > 0
                    ? "AG Sindh understated vs. rules"
                    : "AG Sindh overstated vs. rules"
                  : "Add AG Sindh slips to audit"}
              </span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </div>
          </div>
        </button>
      </div>

      {/* Early Retirement vs. Full Superannuation Comparison Banner */}
      {earlyCmp && (
        <div className="rounded-2xl bg-amber-50/90 ring-1 ring-amber-200 p-5 shadow-card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-amber-950">
                  Early / Voluntary Retirement Simulation: {formatMonthLabel(earlyCmp.early_retirement_ym)}{" "}
                  (Age Next Birthday {earlyCmp.early_age_next_birthday}) vs. Age 60 (
                  {formatMonthLabel(earlyCmp.superannuation_ym)})
                </h3>
                <p className="text-xs text-amber-800">
                  Sindh Rule 3.5 penalty applied: <strong>−{earlyCmp.early_penalty_pct}%</strong> on
                  Gross Pension · Commutation factor{" "}
                  <strong>{pg.commutation_factor}</strong> (higher than 12.3719 at age 60).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => updateAssumption("early_retirement_ym", null)}
              className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100 active:scale-[0.96] transition-transform"
            >
              Reset to Age 60
            </button>
          </div>

          {!earlyCmp.voluntary_eligible && (
            <div className="rounded-xl bg-rose-100/90 px-3 py-2 text-xs font-medium text-rose-900">
              Eligibility Warning: Voluntary retiring pension in Sindh requires at least{" "}
              <strong>25 years of qualifying service</strong> (at{" "}
              {formatMonthLabel(earlyCmp.early_retirement_ym)}, service is only{" "}
              <strong>{earlyCmp.qualifying_service_years} years</strong>).
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs tabular-nums">
            <div className="rounded-xl bg-white/80 p-3">
              <div className="text-slate-500">Net Cash Impact</div>
              <div className="mt-1 text-sm font-bold text-rose-700">
                {formatPKR(earlyCmp.net_cash_diff)}
              </div>
              <div className="text-[11px] text-slate-400">
                vs. {formatPKRCompact(earlyCmp.full_net_cash)} at 60
              </div>
            </div>
            <div className="rounded-xl bg-white/80 p-3">
              <div className="text-slate-500">Monthly Pension Impact</div>
              <div className="mt-1 text-sm font-bold text-rose-700">
                {formatPKR(earlyCmp.monthly_pension_diff)}/mo
              </div>
              <div className="text-[11px] text-slate-400">
                vs. {formatPKR(earlyCmp.full_monthly_pension)}/mo at 60
              </div>
            </div>
            <div className="rounded-xl bg-white/80 p-3">
              <div className="text-slate-500">GP Fund Foregone</div>
              <div className="mt-1 text-sm font-bold text-slate-900">
                {formatPKR(earlyCmp.early_gp_fund - earlyCmp.full_gp_fund)}
              </div>
              <div className="text-[11px] text-slate-400">
                {formatPKRCompact(earlyCmp.early_gp_fund)} vs. {formatPKRCompact(earlyCmp.full_gp_fund)}
              </div>
            </div>
            <div className="rounded-xl bg-white/80 p-3">
              <div className="text-slate-500">Commutation Diff</div>
              <div className="mt-1 text-sm font-bold text-slate-900">
                {earlyCmp.early_commutation - earlyCmp.full_commutation > 0 ? "+" : ""}
                {formatPKR(earlyCmp.early_commutation - earlyCmp.full_commutation)}
              </div>
              <div className="text-[11px] text-slate-400">
                Higher age factor offsets part of cut
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Grid: Breakdown + Quick What-If Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Component Breakdown */}
        <div className="lg:col-span-2 bg-white rounded-2xl p-6 shadow-card">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Retirement Lump-Sum Breakdown
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Calculated under Sindh Civil Servants Pension Rules & RBPS-2026
              </p>
            </div>
            <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 tabular-nums">
              {pg.pay_basis}
            </span>
          </div>

          <div className="space-y-4">
            {components.map((c) => {
              const pct = Math.min(100, Math.round((c.value / totalForBars) * 100));
              return (
                <div key={c.label}>
                  <div className="flex items-baseline justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-slate-800">{c.label}</div>
                      <div className="text-xs text-slate-500">{c.sub}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-semibold text-slate-900 tabular-nums">
                        {formatPKR(c.value)}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">{pct}%</div>
                    </div>
                  </div>
                  <div className="mt-2 h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${c.color}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {summary.pending_deductions > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-sm">
              <span className="text-rose-700 font-medium">
                Less: Pending Recoveries (HBA / Car Advance)
              </span>
              <span className="font-semibold text-rose-700 tabular-nums">
                -{formatPKR(summary.pending_deductions)}
              </span>
            </div>
          )}
        </div>

        {/* Quick What-If Controls */}
        <div className="bg-white rounded-2xl p-6 shadow-card flex flex-col justify-between space-y-5">
          <div>
            <div className="flex items-center gap-2 mb-4">
              <SlidersHorizontal className="w-4 h-4 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">Live What-If Controls</h2>
            </div>

            <div className="space-y-4">
              {/* Future GP Profit Rate */}
              <div>
                <div className="flex justify-between text-xs font-medium text-slate-700 mb-1.5">
                  <span>Future GP Fund Profit Rate (FY26–32)</span>
                  <span className="font-semibold text-indigo-700 tabular-nums">
                    {profile.assumptions.future_gp_profit_rate.toFixed(2)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={6}
                  max={18}
                  step={0.25}
                  value={profile.assumptions.future_gp_profit_rate}
                  onChange={(e) =>
                    updateAssumption("future_gp_profit_rate", Number(e.target.value))
                  }
                  className="w-full accent-indigo-600 cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
                  <span>6%</span>
                  <span>12%</span>
                  <span>18%</span>
                </div>
              </div>

              {/* One-Time Pay Scale Merger (RBPS — Year + Specific ARAs) */}
              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-800">
                    Next Pay Scale Merger (RBPS)
                  </span>
                  <select
                    value={profile.assumptions.rbps_merger_year ?? ""}
                    onChange={(e) =>
                      updateAssumption(
                        "rbps_merger_year",
                        e.target.value ? Number(e.target.value) : null
                      )
                    }
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs bg-white font-medium text-slate-800"
                  >
                    <option value="">Off (Dec-only)</option>
                    {[2028, 2029, 2030, 2031, 2032]
                      .filter((yr) => `${yr}-07` <= profile.retirement_ym)
                      .map((yr) => (
                        <option key={yr} value={yr}>
                          Jul {yr} (RBPS-{yr})
                        </option>
                      ))}
                  </select>
                </div>

                {profile.assumptions.rbps_merger_year && (
                  <div className="rounded-xl bg-slate-50 p-3 space-y-2 text-xs">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      ARAs Merged on Jul 1, {profile.assumptions.rbps_merger_year}
                    </div>
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="text-slate-700">
                        ARA-2023 (30% frozen on PS-22)
                      </span>
                      <span className="flex items-center gap-2 tabular-nums text-slate-500">
                        {formatPKR(profile.ara_2023_frozen ?? 0)}
                        <input
                          type="checkbox"
                          checked={profile.assumptions.merge_ara_2023 ?? true}
                          onChange={(e) => updateAssumption("merge_ara_2023", e.target.checked)}
                          className="h-3.5 w-3.5 accent-indigo-600"
                        />
                      </span>
                    </label>
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="text-slate-700">
                        ARA-2024 (22% frozen on PS-22)
                      </span>
                      <span className="flex items-center gap-2 tabular-nums text-slate-500">
                        {formatPKR(profile.ara_2024_frozen ?? 0)}
                        <input
                          type="checkbox"
                          checked={profile.assumptions.merge_ara_2024 ?? true}
                          onChange={(e) => updateAssumption("merge_ara_2024", e.target.checked)}
                          className="h-3.5 w-3.5 accent-indigo-600"
                        />
                      </span>
                    </label>
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="text-slate-700">ARA-2026 (7% of RBPS-26)</span>
                      <input
                        type="checkbox"
                        checked={profile.assumptions.merge_ara_2026 ?? true}
                        onChange={(e) => updateAssumption("merge_ara_2026", e.target.checked)}
                        className="h-3.5 w-3.5 accent-indigo-600"
                      />
                    </label>
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70">
                      <span className="text-slate-700">Post-2026 ARAs merged (%)</span>
                      <div className="relative w-20">
                        <input
                          type="number"
                          min={0}
                          max={50}
                          value={profile.assumptions.merge_future_ara_pct ?? 0}
                          onChange={(e) =>
                            updateAssumption(
                              "merge_future_ara_pct",
                              Math.min(50, Math.max(0, Number(e.target.value) || 0))
                            )
                          }
                          className="w-full rounded-md border border-slate-200 bg-white pl-2 pr-5 py-1 text-xs tabular-nums"
                        />
                        <span className="absolute right-1.5 top-1 text-[11px] text-slate-400">%</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Optional Smoothed Annual Ad-hoc Growth */}
              <div className="pt-2 border-t border-slate-100">
                <div className="flex justify-between text-xs font-medium text-slate-700 mb-1.5">
                  <span>Smoothed Annual Growth (Optional)</span>
                  <span className="font-semibold text-indigo-700 tabular-nums">
                    {(profile.assumptions.annual_adhoc_pay_increase_pct ?? 0).toFixed(1)}%/yr
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={20}
                  step={0.5}
                  value={profile.assumptions.annual_adhoc_pay_increase_pct ?? 0}
                  onChange={(e) =>
                    updateAssumption("annual_adhoc_pay_increase_pct", Number(e.target.value))
                  }
                  className="w-full accent-indigo-600 cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
                  <span>0% (Strict Dec 1)</span>
                  <span>10%</span>
                  <span>20%</span>
                </div>
              </div>

              {/* LPR vs Encashment */}
              <div className="pt-2 border-t border-slate-100">
                <div className="text-xs font-medium text-slate-700 mb-2">
                  Final Year Leave Option (LPR)
                </div>
                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => updateAssumption("lpr_option", "encash")}
                    className={`py-2 px-3 rounded-lg text-xs font-medium transition-colors active:scale-[0.96] ${
                      profile.assumptions.lpr_option === "encash"
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Work & Encash
                  </button>
                  <button
                    type="button"
                    onClick={() => updateAssumption("lpr_option", "avail_lpr")}
                    className={`py-2 px-3 rounded-lg text-xs font-medium transition-colors active:scale-[0.96] ${
                      profile.assumptions.lpr_option === "avail_lpr"
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Take LPR Off
                  </button>
                </div>
              </div>

              {/* Group Insurance Toggle (KP/Balochistan-style Retirement Payout) */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="text-xs font-medium text-slate-800">
                      Include Group Insurance on Retirement
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {(() => {
                        const finalBps = result.pay_projection.final_bps;
                        const sumAssured =
                          rules?.pension_and_grants?.grants?.group_insurance_sum_assured_by_bps?.[
                            String(finalBps)
                          ];
                        return typeof sumAssured === "number"
                          ? `Auto-uses BPS-${finalBps} sum assured (${formatPKRCompact(sumAssured)}) if enabled`
                          : `Auto-uses BPS-${finalBps} sum assured if enabled`;
                      })()}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={profile.assumptions.include_group_insurance_refund}
                    onChange={(e) =>
                      updateAssumption("include_group_insurance_refund", e.target.checked)
                    }
                    className="h-4 w-4 rounded accent-indigo-600 cursor-pointer"
                  />
                </label>
                {profile.assumptions.include_group_insurance_refund && (
                  <input
                    type="number"
                    min={0}
                    placeholder="Custom amount (leave 0 for BPS default)"
                    value={profile.assumptions.group_insurance_override_amount || ""}
                    onChange={(e) =>
                      updateAssumption(
                        "group_insurance_override_amount",
                        Number(e.target.value) || 0
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                  />
                )}
              </div>

              {/* Pay Basis */}
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-slate-800">
                    Use 36-Month Average Pay
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Compare against last drawn pay rule
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={profile.assumptions.use_36_month_average_pay}
                  onChange={(e) =>
                    updateAssumption("use_36_month_average_pay", e.target.checked)
                  }
                  className="h-4 w-4 rounded accent-indigo-600 cursor-pointer"
                />
              </div>

              {/* Early / Voluntary Retirement Simulator */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-800">
                    Early Retirement Simulator
                  </span>
                  {profile.assumptions.early_retirement_ym ? (
                    <button
                      type="button"
                      onClick={() => updateAssumption("early_retirement_ym", null)}
                      className="text-[11px] font-medium text-rose-600 hover:text-rose-800"
                    >
                      Reset Age 60
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">Full Age 60</span>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[1, 2, 3].map((yrs) => {
                    const targetYm = shiftYearsBefore(profile.retirement_ym, yrs);
                    const disabled = targetYm <= profile.current_pay_as_of_ym;
                    const active = profile.assumptions.early_retirement_ym === targetYm;
                    return (
                      <button
                        key={yrs}
                        type="button"
                        disabled={disabled}
                        onClick={() => updateAssumption("early_retirement_ym", targetYm)}
                        className={`py-1.5 rounded-lg text-[11px] font-medium transition-colors active:scale-[0.96] disabled:opacity-40 ${
                          active
                            ? "bg-amber-500 text-white"
                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                        }`}
                      >
                        −{yrs} yr{yrs > 1 ? "s" : ""}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => updateAssumption("early_retirement_ym", null)}
                    className={`py-1.5 rounded-lg text-[11px] font-medium transition-colors active:scale-[0.96] ${
                      !profile.assumptions.early_retirement_ym
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    Age 60
                  </button>
                </div>
                <input
                  type="date"
                  min="2027-01-01"
                  max={`${profile.retirement_ym}-28`}
                  value={
                    profile.assumptions.early_retirement_ym
                      ? `${profile.assumptions.early_retirement_ym}-01`
                      : ""
                  }
                  onChange={(e) =>
                    updateAssumption(
                      "early_retirement_ym",
                      e.target.value ? e.target.value.slice(0, 7) : null
                    )
                  }
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* BPS-20 Promotion Date Selector */}
              <div className="pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-medium text-slate-800">
                    Expected BPS-20 Promotion Date
                  </span>
                  {profile.assumptions.expected_bps20_promotion_ym ? (
                    <button
                      type="button"
                      onClick={() => updateAssumption("expected_bps20_promotion_ym", null)}
                      className="text-[11px] font-medium text-rose-600 hover:text-rose-800"
                    >
                      Clear
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">Optional</span>
                  )}
                </div>
                <input
                  type="date"
                  min="2026-12-01"
                  max={`${profile.retirement_ym}-28`}
                  value={
                    profile.assumptions.expected_bps20_promotion_ym
                      ? `${profile.assumptions.expected_bps20_promotion_ym}-01`
                      : ""
                  }
                  onChange={(e) =>
                    updateAssumption(
                      "expected_bps20_promotion_ym",
                      e.target.value ? e.target.value.slice(0, 7) : null
                    )
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {profile.assumptions.expected_bps20_promotion_ym && (
                  <p className="mt-1 text-[11px] text-indigo-700 font-medium">
                    Applies BPS-20 pay fixation &amp; GP slab from{" "}
                    {formatMonthLabel(profile.assumptions.expected_bps20_promotion_ym)}.
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              All math runs deterministically on the Python Decimal engine. Changes recalculate
              instantly.
            </span>
          </div>
        </div>
      </div>

      {/* GP Fund Trajectory & AG Sindh Audit Chart */}
      <div className="bg-white rounded-2xl p-6 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              GP Fund Full Reconstruction Trajectory vs. Principal &amp; AG Sindh Slips
            </h2>
            <p className="text-xs text-slate-500">
              Reconstructed compounded balance (green) vs. Principal only / no compounding (dashed)
              vs. AG Sindh reported (red dot)
            </p>
          </div>
        </div>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
              <defs>
                <linearGradient id="gpGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#059669" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#059669" stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="fy" tick={{ fontSize: 11, fill: "#64748B" }} minTickGap={18} />
              <YAxis
                tickFormatter={(v) => formatPKRCompact(v)}
                tick={{ fontSize: 11, fill: "#64748B" }}
                width={76}
              />
              <Tooltip
                formatter={(val: any, name: string) => [
                  formatPKR(Number(val)),
                  name === "expected"
                    ? "Reconstructed (Compounded)"
                    : name === "principal"
                    ? "Principal Only (No Profit)"
                    : "AG Sindh Reported",
                ]}
                contentStyle={{
                  borderRadius: "12px",
                  border: "none",
                  boxShadow: "0 4px 20px rgba(15,23,42,0.12)",
                  fontSize: "12px",
                }}
              />
              <Area
                type="monotone"
                dataKey="expected"
                stroke="#059669"
                strokeWidth={2.2}
                fill="url(#gpGrad)"
              />
              <Line
                type="monotone"
                dataKey="principal"
                stroke="#64748B"
                strokeWidth={1.8}
                strokeDasharray="5 4"
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="agReported"
                stroke="#E11D48"
                strokeWidth={0}
                dot={{ r: 5, fill: "#E11D48", stroke: "#FFFFFF", strokeWidth: 2 }}
                activeDot={{ r: 7 }}
                connectNulls={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Scenario Range Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(["conservative", "baseline", "optimistic"] as const).map((key) => {
          const sc = scenarios[key];
          const isBase = key === "baseline";
          return (
            <div
              key={key}
              className={`rounded-2xl p-5 shadow-card ${
                isBase ? "bg-indigo-50/70 ring-1 ring-indigo-200" : "bg-white"
              }`}
            >
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {key}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">{sc.label}</div>
              <div className="mt-3 text-xl font-bold text-slate-900 tabular-nums">
                {formatPKR(sc.net_cash_at_retirement)}
              </div>
              <div className="mt-3 pt-3 border-t border-slate-200/70 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div className="text-slate-400">GP Fund</div>
                  <div className="font-semibold text-slate-800 tabular-nums">
                    {formatPKRCompact(sc.gp_fund_final_balance)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Monthly Pension</div>
                  <div className="font-semibold text-slate-800 tabular-nums">
                    {formatPKR(sc.monthly_net_pension)}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Symbolic AI Rule Engine Advisories */}
      {result.advisories && result.advisories.length > 0 && (
        <div className="bg-white rounded-2xl p-6 shadow-card space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Symbolic Rule Engine Advisories ({result.advisories.length} Triggered)
              </h2>
              <p className="text-xs text-slate-500">
                Deterministic insights evaluated from official Sindh Civil Service rules — zero LLM
                hallucination.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab("rules")}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
            >
              Browse Full Rules KB →
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {result.advisories.map((adv) => {
              const style =
                adv.severity === "action_required"
                  ? "bg-rose-50/70 ring-1 ring-rose-200"
                  : adv.severity === "opportunity"
                  ? "bg-emerald-50/70 ring-1 ring-emerald-200"
                  : adv.severity === "warning"
                  ? "bg-amber-50/70 ring-1 ring-amber-200"
                  : "bg-slate-50 ring-1 ring-slate-200";
              const badge =
                adv.severity === "action_required"
                  ? "bg-rose-100 text-rose-800"
                  : adv.severity === "opportunity"
                  ? "bg-emerald-100 text-emerald-800"
                  : adv.severity === "warning"
                  ? "bg-amber-100 text-amber-800"
                  : "bg-slate-200 text-slate-700";
              return (
                <div key={adv.rule_id} className={`rounded-xl p-4 space-y-1.5 ${style}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">{adv.title}</span>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase ${badge}`}>
                      {adv.rule_id}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700">{adv.detail}</p>
                  <p className="text-[11px] text-slate-500">
                    <strong>Action:</strong> {adv.recommended_action}
                  </p>
                  <div className="text-[10px] text-slate-400 pt-1">
                    Authority: {adv.authority}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
