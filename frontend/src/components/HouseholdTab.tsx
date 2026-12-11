import React, { useEffect, useMemo, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Banknote, CalendarClock, HeartHandshake, TrendingDown, Users } from "lucide-react";
import { calculateRetirement } from "../api";
import type { CalculationResult, EmployeeProfile } from "../types";
import { formatMonthLabel, formatPKR, formatPKRCompact } from "../format";

interface Props {
  profiles: EmployeeProfile[];
}

const BASE_YEAR = 2026;

function deflateToBaseYear(amount: number, targetYear: number, cpiPct: number): number {
  const years = Math.max(0, targetYear - BASE_YEAR);
  if (cpiPct <= 0 || years === 0) return amount;
  return amount / Math.pow(1 + cpiPct / 100, years);
}

export const HouseholdTab: React.FC<Props> = ({ profiles }) => {
  const [results, setResults] = useState<Record<string, CalculationResult>>({});
  const [loading, setLoading] = useState(false);
  const [realMode, setRealMode] = useState(true);
  const [cpiPct, setCpiPct] = useState(9.0);
  const [pensionGrowthPct, setPensionGrowthPct] = useState(7.0);

  useEffect(() => {
    let cancelled = false;
    async function loadAll() {
      setLoading(true);
      try {
        const pairs = await Promise.all(
          profiles.map(async (p) => [p.id, await calculateRetirement(p)] as const)
        );
        if (!cancelled) {
          setResults(Object.fromEntries(pairs));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    if (profiles.length > 0) loadAll();
    return () => {
      cancelled = true;
    };
  }, [profiles]);

  const evaluated = useMemo(
    () =>
      profiles
        .map((p) => ({ profile: p, res: results[p.id] }))
        .filter((x): x is { profile: EmployeeProfile; res: CalculationResult } => Boolean(x.res)),
    [profiles, results]
  );

  const effectiveCpi = realMode ? cpiPct : 0;

  const summary = useMemo(() => {
    let totalNominalCash = 0;
    let totalRealCash = 0;
    let totalPeakMonthlyNominal = 0;
    let totalPeakMonthlyReal = 0;
    let totalAuditVar = 0;
    let hasAuditVar = false;

    const latestRetYear = evaluated.reduce((mx, x) => {
      const y = Number(x.res.retirement_ym.split("-")[0]);
      return Math.max(mx, y);
    }, BASE_YEAR);

    for (const { res } of evaluated) {
      const retYr = Number(res.retirement_ym.split("-")[0]);
      totalNominalCash += res.summary.net_cash_at_retirement;
      totalRealCash += deflateToBaseYear(res.summary.net_cash_at_retirement, retYr, cpiPct);

      // Project monthly pension to the year both are retired
      const yrsAfter = Math.max(0, latestRetYear - retYr);
      const grownMonthly =
        res.summary.monthly_net_pension * Math.pow(1 + pensionGrowthPct / 100, yrsAfter);
      totalPeakMonthlyNominal += grownMonthly;
      totalPeakMonthlyReal += deflateToBaseYear(grownMonthly, latestRetYear, cpiPct);

      if (res.summary.latest_ag_audit_variance !== null) {
        totalAuditVar += res.summary.latest_ag_audit_variance;
        hasAuditVar = true;
      }
    }

    return {
      totalNominalCash: Math.round(totalNominalCash),
      totalRealCash: Math.round(totalRealCash),
      totalPeakMonthlyNominal: Math.round(totalPeakMonthlyNominal),
      totalPeakMonthlyReal: Math.round(totalPeakMonthlyReal),
      latestRetYear,
      totalAuditVar: hasAuditVar ? Math.round(totalAuditVar) : null,
    };
  }, [evaluated, cpiPct, pensionGrowthPct]);

  // Build 2026 -> 2045 yearly household timeline
  const timeline = useMemo(() => {
    const rows: Array<{
      year: number;
      lumpSum: number;
      annualPension: number;
      monthlyPension: number;
    }> = [];
    for (let yr = 2026; yr <= 2045; yr++) {
      let lumpNom = 0;
      let monthlyNom = 0;
      for (const { res } of evaluated) {
        const [ry, rm] = res.retirement_ym.split("-").map(Number);
        if (yr === ry) {
          lumpNom += res.summary.net_cash_at_retirement;
          // Prorated months of pension in retirement year
          const activeMonths = Math.max(0, 12 - rm);
          monthlyNom += (res.summary.monthly_net_pension * activeMonths) / 12;
        } else if (yr > ry) {
          const yrsRetired = yr - ry;
          monthlyNom +=
            res.summary.monthly_net_pension * Math.pow(1 + pensionGrowthPct / 100, yrsRetired);
        }
      }
      const lumpDisp = deflateToBaseYear(lumpNom, yr, effectiveCpi);
      const monthlyDisp = deflateToBaseYear(monthlyNom, yr, effectiveCpi);
      rows.push({
        year: yr,
        lumpSum: Math.round(lumpDisp),
        annualPension: Math.round(monthlyDisp * 12),
        monthlyPension: Math.round(monthlyDisp),
      });
    }
    return rows;
  }, [evaluated, effectiveCpi, pensionGrowthPct]);

  if (loading && evaluated.length === 0) {
    return (
      <div className="bg-white rounded-2xl p-8 shadow-card text-center text-sm text-slate-500">
        Computing combined household retirement timeline...
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-enter">
      {/* Real vs. Nominal Purchasing Power Controls */}
      <div className="bg-white rounded-2xl p-5 shadow-card flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Combined Household Retirement Timeline ({evaluated.length} Profiles · 2026–2045)
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Aggregates lump-sum payouts, combined monthly pension streams, and 75% surviving-spouse
            family pension stress tests in Nominal or Inflation-Adjusted (Real 2026) PKR.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setRealMode(false)}
              className={`px-3 py-1.5 rounded-lg font-medium ${
                !realMode ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
              }`}
            >
              Nominal PKR
            </button>
            <button
              type="button"
              onClick={() => setRealMode(true)}
              className={`px-3 py-1.5 rounded-lg font-medium ${
                realMode ? "bg-white text-indigo-700 shadow-sm" : "text-slate-600"
              }`}
            >
              Real 2026 PKR
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500 font-medium">CPI Deflator:</span>
            <input
              type="range"
              min={4}
              max={15}
              step={0.5}
              value={cpiPct}
              onChange={(e) => setCpiPct(Number(e.target.value))}
              className="w-24 accent-indigo-600"
            />
            <span className="font-semibold text-indigo-700 tabular-nums w-11">
              {cpiPct.toFixed(1)}%
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500 font-medium">Annual Pension Inc:</span>
            <input
              type="range"
              min={0}
              max={15}
              step={0.5}
              value={pensionGrowthPct}
              onChange={(e) => setPensionGrowthPct(Number(e.target.value))}
              className="w-24 accent-emerald-600"
            />
            <span className="font-semibold text-emerald-700 tabular-nums w-11">
              {pensionGrowthPct.toFixed(1)}%
            </span>
          </div>
        </div>
      </div>

      {/* Combined Hero KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 text-white rounded-2xl p-5 shadow-card">
          <div className="flex items-center justify-between text-xs uppercase tracking-wider text-slate-300 font-medium">
            <span>Combined Lump Sums ({realMode ? "Real 2026" : "Nominal"})</span>
            <Banknote className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-3 text-2xl font-bold tabular-nums">
            {formatPKR(realMode ? summary.totalRealCash : summary.totalNominalCash)}
          </div>
          <div className="mt-1 text-xs text-slate-400 tabular-nums">
            {realMode
              ? `Nominal: ${formatPKRCompact(summary.totalNominalCash)} (@ ${cpiPct}% CPI)`
              : `Real 2026 value: ${formatPKRCompact(summary.totalRealCash)}`}
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 shadow-card">
          <div className="flex items-center justify-between text-xs uppercase tracking-wider text-slate-500 font-medium">
            <span>Combined Monthly Pension ({summary.latestRetYear})</span>
            <CalendarClock className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900 tabular-nums">
            {formatPKR(realMode ? summary.totalPeakMonthlyReal : summary.totalPeakMonthlyNominal)}
            <span className="text-sm font-normal text-slate-400">/mo</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {realMode
              ? `Nominal in ${summary.latestRetYear}: ${formatPKR(summary.totalPeakMonthlyNominal)}/mo`
              : `Real 2026 value: ${formatPKR(summary.totalPeakMonthlyReal)}/mo`}
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 shadow-card">
          <div className="flex items-center justify-between text-xs uppercase tracking-wider text-slate-500 font-medium">
            <span>Purchasing Power Haircut</span>
            <TrendingDown className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-3 text-2xl font-bold text-amber-700 tabular-nums">
            {summary.totalNominalCash > 0
              ? `−${Math.round(
                  ((summary.totalNominalCash - summary.totalRealCash) / summary.totalNominalCash) *
                    100
                )}%`
              : "0%"}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Inflation erosion on future lump sums at {cpiPct}% CPI
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 shadow-card">
          <div className="flex items-center justify-between text-xs uppercase tracking-wider text-slate-500 font-medium">
            <span>Combined AG Sindh GP Gap</span>
            <HeartHandshake className="w-4 h-4 text-rose-500" />
          </div>
          <div className="mt-3 text-2xl font-bold text-rose-700 tabular-nums">
            {summary.totalAuditVar !== null
              ? `${summary.totalAuditVar > 0 ? "+" : ""}${formatPKR(summary.totalAuditVar)}`
              : "No Slips"}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Total understated GP Fund across loaded profiles
          </div>
        </div>
      </div>

      {/* 2026 -> 2045 Household Cashflow Chart */}
      <div className="bg-white rounded-2xl p-6 shadow-card">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-slate-900">
            Household Retirement Cashflow (2026–2045 · {realMode ? "Real 2026 PKR" : "Nominal PKR"})
          </h3>
          <p className="text-xs text-slate-500">
            Bars show one-time retirement lump sums (Commutation + GP Fund + Leave + Grants); line
            shows combined annual household pension stream.
          </p>
        </div>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={timeline} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="year" tick={{ fontSize: 11, fill: "#64748B" }} />
              <YAxis
                tickFormatter={(v) => formatPKRCompact(Number(v))}
                tick={{ fontSize: 11, fill: "#64748B" }}
                width={76}
              />
              <Tooltip
                formatter={(val: any, name: string) => [
                  formatPKR(Number(val)),
                  name === "lumpSum" ? "One-Time Lump Sum" : "Combined Annual Pension",
                ]}
                contentStyle={{
                  borderRadius: "12px",
                  border: "none",
                  boxShadow: "0 4px 20px rgba(15,23,42,0.12)",
                  fontSize: "12px",
                }}
              />
              <Bar dataKey="lumpSum" fill="#4F46E5" radius={[6, 6, 0, 0]} maxBarSize={36} />
              <Line
                type="monotone"
                dataKey="annualPension"
                stroke="#059669"
                strokeWidth={2.4}
                dot={{ r: 3 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Member Breakdown & Surviving-Spouse 75% Family Pension Stress Test */}
      <div className="bg-white rounded-2xl p-6 shadow-card">
        <h3 className="text-base font-semibold text-slate-900 mb-3">
          Member Comparison &amp; Surviving-Spouse 75% Family Pension Stress Test
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <th className="py-2.5 px-3 text-left">Employee</th>
                <th className="py-2.5 px-3 text-left">Retirement</th>
                <th className="py-2.5 px-3 text-right">Nominal Lump Sum</th>
                <th className="py-2.5 px-3 text-right">Real 2026 Value</th>
                <th className="py-2.5 px-3 text-right">Monthly Pension</th>
                <th className="py-2.5 px-3 text-right">75% Family Pension</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {evaluated.map(({ profile, res }) => {
                const retYr = Number(res.retirement_ym.split("-")[0]);
                const realCash = Math.round(
                  deflateToBaseYear(res.summary.net_cash_at_retirement, retYr, cpiPct)
                );
                const familyPen = Math.round(res.summary.monthly_net_pension * 0.75);
                return (
                  <tr key={profile.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-semibold text-slate-900">{profile.name}</td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {formatMonthLabel(res.retirement_ym)} (BPS-{res.pay_projection.final_bps})
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-slate-900">
                      {formatPKR(res.summary.net_cash_at_retirement)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-indigo-700 font-medium">
                      {formatPKR(realCash)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-emerald-700 font-medium">
                      {formatPKR(res.summary.monthly_net_pension)}/mo
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-600">
                      {formatPKR(familyPen)}/mo
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
