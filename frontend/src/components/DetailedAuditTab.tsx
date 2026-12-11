import React, { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Calculator, FileCheck2, TrendingUp } from "lucide-react";
import type { CalculationResult, EmployeeProfile } from "../types";
import { formatMonthLabel, formatPKR, formatPKRCompact } from "../format";

interface Props {
  profile: EmployeeProfile;
  result: CalculationResult;
}

export const DetailedAuditTab: React.FC<Props> = ({ profile, result }) => {
  const { pay_projection: pay, pension_and_grants: pg, leave, gp_fund: gp, summary } = result;
  const [showAllMonths, setShowAllMonths] = useState(false);

  const payRows = showAllMonths
    ? pay.monthly_pay_series
    : pay.monthly_pay_series.filter((m) => (m.event && m.event.length > 0) || (m.delta && m.delta !== 0));

  const pensionAuditSteps: Array<{ step: string; formula: string; value: string; highlight?: boolean }> = [
    {
      step: "1. Qualifying Service",
      formula: `${pay.monthly_pay_series.length > 0 ? `${pg.qualifying_service_years_raw} yrs net service` : ""} (rounded ≥6m, capped at 30 yrs)`,
      value: `${pg.qualifying_service_years_counted} years`,
    },
    {
      step: "2. Base Pay Used",
      formula: pg.pay_basis,
      value: formatPKR(
        profile.assumptions.use_36_month_average_pay
          ? pay.average_last_36_months_pay
          : pay.final_basic_pay
      ),
    },
    {
      step: "3. Senior Post & Additional Pensionable Pay",
      formula:
        pg.senior_post_allowance_included > 0
          ? `BPS-20 SPA (${formatPKR(pg.senior_post_allowance_included)}) + Addl. Pay (${formatPKR(profile.additional_pensionable_pay)})`
          : `Additional Pensionable Pay (BPS-${pay.final_bps})`,
      value: formatPKR(pg.senior_post_allowance_included + profile.additional_pensionable_pay),
    },
    {
      step: "4. Total Pensionable Emoluments",
      formula: "Base Pay + Senior Post Allowance + Additional Pensionable Pay",
      value: formatPKR(pg.pensionable_emoluments),
      highlight: true,
    },
    {
      step: "5. Gross Monthly Pension",
      formula: `${formatPKR(pg.pensionable_emoluments)} × ${pg.qualifying_service_years_counted} × 7 ÷ 300${
        pg.early_retirement_penalty_pct > 0 ? ` (−${pg.early_retirement_penalty_pct}% early cut)` : ""
      }`,
      value: `${formatPKR(pg.gross_monthly_pension)}/mo`,
      highlight: true,
    },
    {
      step: `6. Commuted Portion (${pg.commutation_percentage}%)`,
      formula: `${pg.commutation_percentage}% × ${formatPKR(pg.gross_monthly_pension)}`,
      value: `${formatPKR(pg.commuted_monthly_portion)}/mo`,
    },
    {
      step: "7. Commutation Lump Sum",
      formula: `${formatPKR(pg.commuted_monthly_portion)} × 12 × ${pg.commutation_factor} (Age Next Birthday: ${pg.age_next_birthday})`,
      value: formatPKR(pg.commutation_lump_sum),
      highlight: true,
    },
    {
      step: `8. Net Monthly Pension Base (${100 - pg.commutation_percentage}%)`,
      formula: `${formatPKR(pg.gross_monthly_pension)} − ${formatPKR(pg.commuted_monthly_portion)}`,
      value: `${formatPKR(pg.net_monthly_pension_base)}/mo`,
    },
    {
      step: "9. Monthly Medical Allowance",
      formula:
        profile.assumptions.pension_medical_allowance_monthly > 0
          ? "Custom monthly medical allowance override"
          : pay.final_bps <= 15
          ? "25% of Net Monthly Pension Base (BPS 1–15)"
          : "20% of Net Monthly Pension Base (BPS 16–22)",
      value: `+${formatPKR(pg.monthly_medical_allowance)}/mo`,
    },
    ...(pg.monthly_orderly_allowance > 0
      ? [
          {
            step: "10. BPS-20 Special Addl. Pension (Orderly Allowance)",
            formula: "Granted to retiring BPS-20+ officers (not commuted, fixed monthly)",
            value: `+${formatPKR(pg.monthly_orderly_allowance)}/mo`,
          },
        ]
      : []),
    ...(pg.monthly_pension_increases > 0
      ? [
          {
            step: "Cumulative Annual Pension Increases",
            formula: `${profile.assumptions.cumulative_pension_increase_pct}% on Net Monthly Pension Base`,
            value: `+${formatPKR(pg.monthly_pension_increases)}/mo`,
          },
        ]
      : []),
    {
      step: "Total Monthly Net Pension",
      formula: "Net Base + Medical Allowance + Orderly Allowance + Increases",
      value: `${formatPKR(pg.total_monthly_pension)}/mo`,
      highlight: true,
    },
  ];

  const cashReconciliation = [
    {
      label: "Commutation (35% Lump Sum)",
      formula: `Factor ${pg.commutation_factor} at Age ${pg.age_next_birthday}`,
      amount: summary.commutation_lump_sum,
    },
    {
      label: "GP Fund Final Balance (Reconstructed)",
      formula: `Subs ${formatPKR(gp.total_subscriptions)} + Profit ${formatPKR(gp.total_profit_earned)} − Advances ${formatPKR(
        gp.total_advances_refundable + gp.total_advances_non_refundable
      )}`,
      amount: summary.gp_fund_final_balance,
    },
    {
      label: "Leave Encashment (LPR)",
      formula:
        leave.lpr_option === "encash"
          ? `${formatPKR(leave.encashment_base_monthly)} ÷ 30 × ${leave.eligible_days_capped_365} days (of ${leave.net_lfp_balance_days} net LFP)`
          : "Opted to take LPR off (Rs. 0 encashment)",
      amount: summary.leave_encashment,
    },
    {
      label: "Benevolent Fund Farewell Grant",
      formula: `1 month × Final Basic Pay (${formatPKR(pay.final_basic_pay)})`,
      amount: summary.benevolent_farewell_grant,
    },
    {
      label: "Group Insurance",
      formula: profile.assumptions.include_group_insurance_refund
        ? "Policy refund override enabled"
        : "Sindh Group Insurance is risk-only (Rs. 0 on superannuation)",
      amount: summary.group_insurance,
    },
  ];

  return (
    <div className="space-y-6 animate-enter">
      {/* Section 1: Basic Pay Projection Chart + Audit Schedule */}
      <div className="bg-white rounded-2xl p-6 shadow-card space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Basic Pay Projection Audit ({formatMonthLabel(profile.current_pay_as_of_ym)} →{" "}
                {formatMonthLabel(profile.retirement_ym)})
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Tracks every Dec 1 annual increment, Jul 1 ad-hoc growth (
              {profile.assumptions.annual_adhoc_pay_increase_pct}%/yr), and optional BPS-20
              fixation.
            </p>
          </div>
          <div className="flex items-center gap-4 text-right tabular-nums">
            <div>
              <div className="text-[11px] uppercase text-slate-400 font-medium">
                Final Basic Pay
              </div>
              <div className="text-sm font-bold text-slate-900">
                {formatPKR(pay.final_basic_pay)}
              </div>
            </div>
            <div className="h-7 w-px bg-slate-200" />
            <div>
              <div className="text-[11px] uppercase text-slate-400 font-medium">
                Last 36-Mo Average
              </div>
              <div className="text-sm font-bold text-indigo-700">
                {formatPKR(pay.average_last_36_months_pay)}
              </div>
            </div>
          </div>
        </div>

        {/* Basic Pay Chart */}
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={pay.monthly_pay_series}
              margin={{ top: 10, right: 16, left: 8, bottom: 0 }}
            >
              <defs>
                <linearGradient id="payGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#4F46E5" stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="ym" tick={{ fontSize: 11, fill: "#64748B" }} minTickGap={22} />
              <YAxis
                tickFormatter={(v) => formatPKRCompact(v)}
                tick={{ fontSize: 11, fill: "#64748B" }}
                width={74}
              />
              <Tooltip
                formatter={(val: any) => [formatPKR(Number(val)), "Basic Pay"]}
                contentStyle={{
                  borderRadius: "12px",
                  border: "none",
                  boxShadow: "0 4px 20px rgba(15,23,42,0.12)",
                  fontSize: "12px",
                }}
              />
              <ReferenceLine
                y={pay.average_last_36_months_pay}
                stroke="#6366F1"
                strokeDasharray="4 4"
                label={{
                  value: "36-mo avg",
                  position: "insideTopRight",
                  fill: "#4F46E5",
                  fontSize: 11,
                }}
              />
              <Area
                type="stepAfter"
                dataKey="basic_pay"
                stroke="#4F46E5"
                strokeWidth={2.2}
                fill="url(#payGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Pay Schedule Table */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Basic Pay Schedule ({payRows.length} rows shown)
            </h3>
            <div className="inline-flex p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setShowAllMonths(false)}
                className={`px-3 py-1 rounded-lg text-xs font-medium ${
                  !showAllMonths ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                }`}
              >
                Key Events Only
              </button>
              <button
                type="button"
                onClick={() => setShowAllMonths(true)}
                className={`px-3 py-1 rounded-lg text-xs font-medium ${
                  showAllMonths ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                }`}
              >
                All Months ({pay.monthly_pay_series.length})
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-72">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50">
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2 px-3 text-left">Month</th>
                  <th className="py-2 px-2 text-center">BPS</th>
                  <th className="py-2 px-2 text-center">Stage</th>
                  <th className="py-2 px-3 text-right">Basic Pay</th>
                  <th className="py-2 px-3 text-right">Change</th>
                  <th className="py-2 px-3 text-left">Audit Event</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {payRows.map((m) => (
                  <tr
                    key={m.ym}
                    className={`hover:bg-slate-50/70 ${
                      m.event?.includes("BPS-20") ? "bg-indigo-50/50" : ""
                    }`}
                  >
                    <td className="py-2 px-3 font-medium text-slate-900">{m.ym}</td>
                    <td className="py-2 px-2 text-center">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                        {m.bps}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-center">
                      {m.stage !== undefined ? (
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                            m.max_stages !== undefined && m.stage >= m.max_stages
                              ? "bg-amber-100 text-amber-800 font-semibold"
                              : "bg-slate-50 text-slate-700"
                          }`}
                        >
                          {m.stage}/{m.max_stages}
                          {m.max_stages !== undefined && m.stage >= m.max_stages ? " Max" : ""}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-2 px-3 text-right font-semibold text-slate-900">
                      {formatPKR(m.basic_pay)}
                    </td>
                    <td className="py-2 px-3 text-right text-emerald-700 font-medium">
                      {m.delta && m.delta > 0 ? `+${formatPKR(m.delta)}` : "—"}
                    </td>
                    <td className="py-2 px-3 text-slate-600">{m.event || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Section 2 & 3: Formula Audits Side by Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Pension & Commutation Audit */}
        <div className="bg-white rounded-2xl p-6 shadow-card">
          <div className="flex items-center gap-2 mb-4">
            <Calculator className="w-4 h-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Pension & Commutation Formula Audit
            </h2>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {pensionAuditSteps.map((row) => (
              <div
                key={row.step}
                className={`py-2.5 flex items-start justify-between gap-4 ${
                  row.highlight ? "bg-slate-50/80 -mx-3 px-3 rounded-lg" : ""
                }`}
              >
                <div>
                  <div
                    className={`font-medium ${
                      row.highlight ? "text-slate-900 font-semibold" : "text-slate-800"
                    }`}
                  >
                    {row.step}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{row.formula}</div>
                </div>
                <div
                  className={`shrink-0 text-right tabular-nums ${
                    row.highlight ? "font-bold text-slate-900 text-sm" : "font-medium text-slate-800"
                  }`}
                >
                  {row.value}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Full Lump-Sum Reconciliation Audit */}
        <div className="bg-white rounded-2xl p-6 shadow-card flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-4">
              <FileCheck2 className="w-4 h-4 text-emerald-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Complete Retirement Cash Reconciliation
              </h2>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {cashReconciliation.map((item) => (
                <div key={item.label} className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <div className="font-medium text-slate-900">{item.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{item.formula}</div>
                  </div>
                  <div className="shrink-0 font-semibold text-slate-900 tabular-nums text-sm">
                    {formatPKR(item.amount)}
                  </div>
                </div>
              ))}

              <div className="py-3 flex items-center justify-between gap-4">
                <div className="font-semibold text-slate-900">Gross Total Lump Sum</div>
                <div className="font-bold text-slate-900 tabular-nums text-sm">
                  {formatPKR(summary.gross_total_lump_sum)}
                </div>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div className="text-slate-600">Less: Pending Recoveries (HBA / Car Advance)</div>
                <div className="font-medium text-rose-700 tabular-nums">
                  {summary.pending_deductions > 0 ? `-${formatPKR(summary.pending_deductions)}` : "Rs. 0"}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-slate-900 text-white p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-300 uppercase tracking-wider font-medium">
                Net Cash at Retirement
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Plus {formatPKR(summary.monthly_net_pension)}/mo net pension
              </div>
            </div>
            <div className="text-xl font-bold tabular-nums">
              {formatPKR(summary.net_cash_at_retirement)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
