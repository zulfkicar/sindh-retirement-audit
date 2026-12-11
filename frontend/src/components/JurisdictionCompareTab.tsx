import React, { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Globe2, Scale } from "lucide-react";
import { compareJurisdictions } from "../api";
import type { EmployeeProfile, JurisdictionId } from "../types";
import { formatPKR, formatPKRCompact } from "../format";

interface Props {
  profile: EmployeeProfile;
  onSelectJurisdiction: (j: JurisdictionId) => void;
}

export const JurisdictionCompareTab: React.FC<Props> = ({
  profile,
  onSelectJurisdiction,
}) => {
  const [data, setData] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(false);
  const [metric, setMetric] = useState<"net_cash_at_retirement" | "monthly_net_pension">(
    "net_cash_at_retirement"
  );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await compareJurisdictions(profile);
        if (!cancelled) setData(res);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [profile]);

  const rows: Array<any> = data?.comparisons ?? [];
  const activeJ = profile.jurisdiction || "sindh";

  if (loading && rows.length === 0) {
    return (
      <div className="bg-white rounded-2xl p-8 shadow-card text-center text-sm text-slate-500">
        Comparing your exact career across Federal, Sindh, Punjab, KP, and Balochistan rules...
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-enter">
      {/* Header + Metric Switcher */}
      <div className="bg-white rounded-2xl p-6 shadow-card flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Cross-Jurisdiction Policy Comparator (All 5 Pakistani Governments)
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Runs <strong>{profile.name}</strong>&apos;s exact service history under Federal (AGPR),
            Sindh, Punjab, KP, and Balochistan pension, leave encashment, and Group Insurance rules.
            Click any row to switch this profile&apos;s active jurisdiction.
          </p>
        </div>

        <div className="inline-flex p-1 bg-slate-100 rounded-xl text-xs">
          <button
            type="button"
            onClick={() => setMetric("net_cash_at_retirement")}
            className={`px-3 py-1.5 rounded-lg font-medium ${
              metric === "net_cash_at_retirement"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600"
            }`}
          >
            Net Lump Sum Cash
          </button>
          <button
            type="button"
            onClick={() => setMetric("monthly_net_pension")}
            className={`px-3 py-1.5 rounded-lg font-medium ${
              metric === "monthly_net_pension"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600"
            }`}
          >
            Monthly Net Pension
          </button>
        </div>
      </div>

      {/* Bar Chart */}
      <div className="bg-white rounded-2xl p-6 shadow-card">
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="short_name" tick={{ fontSize: 12, fill: "#334155", fontWeight: 600 }} />
              <YAxis
                tickFormatter={(v) => formatPKRCompact(Number(v))}
                tick={{ fontSize: 11, fill: "#64748B" }}
                width={76}
              />
              <Tooltip
                formatter={(val: any) => [
                  formatPKR(Number(val)),
                  metric === "net_cash_at_retirement"
                    ? "Net Cash at Retirement"
                    : "Monthly Net Pension",
                ]}
                contentStyle={{
                  borderRadius: "12px",
                  border: "none",
                  boxShadow: "0 4px 20px rgba(15,23,42,0.12)",
                  fontSize: "12px",
                }}
              />
              <Bar dataKey={metric} radius={[8, 8, 0, 0]} maxBarSize={64}>
                {rows.map((r) => (
                  <Cell
                    key={r.jurisdiction}
                    fill={r.jurisdiction === activeJ ? "#4F46E5" : "#94A3B8"}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Detailed Policy Matrix Table */}
      <div className="bg-white rounded-2xl p-6 shadow-card">
        <div className="flex items-center gap-2 mb-4">
          <Scale className="w-4 h-4 text-indigo-600" />
          <h3 className="text-base font-semibold text-slate-900">
            Jurisdiction-by-Jurisdiction Statutory Breakdown
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <th className="py-2.5 px-3 text-left">Jurisdiction</th>
                <th className="py-2.5 px-3 text-left">Pension Base &amp; Comm.</th>
                <th className="py-2.5 px-3 text-right">Commutation</th>
                <th className="py-2.5 px-3 text-right">Leave Encashment</th>
                <th className="py-2.5 px-3 text-right">Group Ins. + BF</th>
                <th className="py-2.5 px-3 text-right">Net Cash</th>
                <th className="py-2.5 px-3 text-right">Monthly Pension</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const isCurrent = r.jurisdiction === activeJ;
                return (
                  <tr
                    key={r.jurisdiction}
                    className={isCurrent ? "bg-indigo-50/60" : "hover:bg-slate-50/70"}
                  >
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-900">{r.display_name}</div>
                      <div className="text-[11px] text-slate-500">{r.accounts_office}</div>
                    </td>
                    <td className="py-3 px-3 text-slate-600">
                      <div>{r.pay_basis}</div>
                      <div className="text-[11px] text-slate-400">
                        Max {r.commutation_percentage}% comm. ·{" "}
                        {r.spouse_family_pension_years_cap
                          ? `${r.spouse_family_pension_years_cap}y family pen.`
                          : "Lifelong family pen."}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-medium text-slate-800">
                      {formatPKR(r.commutation_lump_sum)}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="font-medium text-slate-800">
                        {formatPKR(r.leave_encashment)}
                      </div>
                      <div className="text-[10px] text-slate-400">{r.leave_pay_basis}</div>
                    </td>
                    <td className="py-3 px-3 text-right text-emerald-700 font-medium">
                      {formatPKR(r.group_insurance + r.benevolent_farewell_grant)}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-slate-900">
                      {formatPKR(r.net_cash_at_retirement)}
                    </td>
                    <td className="py-3 px-3 text-right font-semibold text-indigo-700">
                      {formatPKR(r.monthly_net_pension)}/mo
                    </td>
                    <td className="py-3 px-3 text-right">
                      {isCurrent ? (
                        <span className="px-2.5 py-1 rounded-full bg-indigo-600 text-white text-[11px] font-semibold">
                          Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectJurisdiction(r.jurisdiction)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-medium active:scale-[0.96] transition-transform"
                        >
                          Switch
                        </button>
                      )}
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
