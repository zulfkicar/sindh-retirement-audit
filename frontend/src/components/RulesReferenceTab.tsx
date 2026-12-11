import React, { useState } from "react";
import { BookOpen, Search } from "lucide-react";
import { formatPKR } from "../format";
import { NotificationUpdateCenter } from "./NotificationUpdateCenter";

interface Props {
  rules: Record<string, any> | null;
  onRulesUpdated?: (updatedRules: Record<string, any>) => void;
}

export const RulesReferenceTab: React.FC<Props> = ({ rules, onRulesUpdated }) => {
  const [query, setQuery] = useState("");
  if (!rules) {
    return (
      <div className="bg-white rounded-2xl p-6 shadow-card text-sm text-slate-500">
        Loading official Sindh rules registry...
      </div>
    );
  }

  const profitRates: Record<string, number> = rules.gp_fund_profit_rates.rates;
  const subRevisions: Array<any> = rules.gp_fund_subscriptions.revisions;
  const rbps2026: Record<string, any> = rules.pay_scales.charts["RBPS-2026"].scales;
  const rbps2026Entries = Object.entries(rbps2026).sort(([a], [b]) => Number(a) - Number(b));
  const allBpsGrades = Array.from({ length: 22 }, (_, i) => String(i + 1));
  const commTable: Record<string, number> = rules.commutation_table.age_next_birthday_factors;
  const kbRules: Array<any> = rules.symbolic_kb?.rules ?? [];
  const filteredKb = query.trim()
    ? kbRules.filter((r) => {
        const hay = `${r.id} ${r.title} ${r.category} ${r.authority} ${r.summary} ${(r.keywords || []).join(" ")}`.toLowerCase();
        return hay.includes(query.trim().toLowerCase());
      })
    : kbRules;

  return (
    <div className="space-y-6 animate-enter">
      {onRulesUpdated && (
        <NotificationUpdateCenter rules={rules} onRulesUpdated={onRulesUpdated} />
      )}

      <div className="bg-white rounded-2xl p-6 shadow-card">
        <div className="flex items-center gap-2 mb-1">
          <BookOpen className="w-4 h-4 text-indigo-600" />
          <h2 className="text-base font-semibold text-slate-900">
            Versioned Official Sindh Rate Tables (data/sindh_rules/)
          </h2>
        </div>
        <p className="text-xs text-slate-500">
          Every calculation in this dashboard is backed by transparent JSON files that can be
          audited or updated whenever Sindh Finance Department issues a new notification.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* RBPS-2026 Pay Scales */}
        <div className="bg-white rounded-2xl p-6 shadow-card">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Sindh Revised Basic Pay Scales — 2026 (BPS-1 to BPS-22, w.e.f. 1 July 2026)
          </h3>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-xs tabular-nums">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2 text-left">Grade</th>
                  <th className="py-2 text-right">Initial</th>
                  <th className="py-2 text-right">Annual Inc</th>
                  <th className="py-2 text-right">Maximum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rbps2026Entries.map(([bps, row]) => (
                  <tr key={bps}>
                    <td className="py-2 font-semibold text-slate-900">BPS-{bps}</td>
                    <td className="py-2 text-right">{formatPKR(row.initial)}</td>
                    <td className="py-2 text-right">{formatPKR(row.increment)}</td>
                    <td className="py-2 text-right font-medium">{formatPKR(row.max)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Commutation Table */}
        <div className="bg-white rounded-2xl p-6 shadow-card">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Official Pension Commutation Factors (Ages 55–60)
          </h3>
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <th className="py-2 text-left">Age Next Birthday</th>
                <th className="py-2 text-right">Years Purchase Factor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {["55", "56", "57", "58", "59", "60"].map((age) => (
                <tr key={age} className={age === "60" ? "bg-indigo-50/50 font-semibold" : ""}>
                  <td className="py-2 text-slate-900">
                    Age {age} {age === "60" ? "(Superannuation)" : ""}
                  </td>
                  <td className="py-2 text-right">{commTable[age]?.toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Historical GP Fund Subscriptions */}
        <div className="bg-white rounded-2xl p-6 shadow-card">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Historical GP Fund Monthly Subscription Slabs (BPS-1 to BPS-22)
          </h3>
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-xs tabular-nums">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2 pr-3 text-left sticky left-0 bg-white">Effective</th>
                  {allBpsGrades.map((bps) => (
                    <th key={bps} className="py-2 px-2 text-right whitespace-nowrap">
                      BPS-{bps}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {subRevisions.map((r) => (
                  <tr key={r.effective_from}>
                    <td className="py-2 pr-3 font-medium text-slate-900 sticky left-0 bg-white whitespace-nowrap">
                      {r.effective_from}
                    </td>
                    {allBpsGrades.map((bps) => (
                      <td key={bps} className="py-2 px-2 text-right whitespace-nowrap">
                        {formatPKR(r.monthly_by_bps?.[bps])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Historical GP Fund Profit Rates */}
        <div className="bg-white rounded-2xl p-6 shadow-card">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Historical GP Fund Annual Profit Rates (1989–2026)
          </h3>
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-80 overflow-y-auto pr-1 tabular-nums">
            {Object.entries(profitRates)
              .reverse()
              .map(([fy, rate]) => (
                <div
                  key={fy}
                  className="rounded-xl bg-slate-50 px-3 py-2 flex flex-col justify-between"
                >
                  <span className="text-[11px] text-slate-500">{fy}</span>
                  <span className="text-xs font-semibold text-emerald-700">
                    {rate.toFixed(2)}%
                  </span>
                </div>
              ))}
          </div>
        </div>
      </div>

      {/* Searchable Symbolic AI Knowledge Base */}
      <div className="bg-white rounded-2xl p-6 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Symbolic AI Rules Database ({filteredKb.length} of {kbRules.length} Rules)
            </h3>
            <p className="text-xs text-slate-500">
              Machine-readable Sindh Civil Service rules served at <code>/api/kb</code> for
              lightweight in-browser agents and deterministic advisory evaluation.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search rules (e.g. LPR, ARA, BPS-20, 3.5)..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full rounded-xl border border-slate-200 pl-8 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredKb.map((r) => (
            <div key={r.id} className="rounded-xl bg-slate-50 p-4 space-y-1.5 ring-1 ring-slate-200/70">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">{r.title}</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                  {r.id}
                </span>
              </div>
              <p className="text-xs text-slate-700">{r.summary}</p>
              <p className="text-[11px] text-slate-500">
                <strong>Guidance:</strong> {r.recommended_action}
              </p>
              <div className="text-[10px] text-slate-400 pt-1">
                Authority: {r.authority}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
