import React, { useState } from "react";
import { CalendarDays, Plus, Trash2, Info } from "lucide-react";
import type { CalculationResult, EmployeeProfile, LeaveServicePeriod } from "../types";
import { formatPKR } from "../format";

interface Props {
  profile: EmployeeProfile;
  result: CalculationResult;
  onUpdateProfile: (next: EmployeeProfile) => void;
}

export const LeaveAccountTab: React.FC<Props> = ({
  profile,
  result,
  onUpdateProfile,
}) => {
  const { leave } = result;

  const [fromYm, setFromYm] = useState("2020-07");
  const [toYm, setToYm] = useState("2026-06");
  const [dutyType, setDutyType] = useState<"vacation_full" | "non_vacation" | "vacation_partial">(
    "non_vacation"
  );
  const [lfpTaken, setLfpTaken] = useState("0");
  const [note, setNote] = useState("Posted as Principal / Admin duty");

  const addPeriod = () => {
    if (!fromYm || !toYm) return;
    const item: LeaveServicePeriod = {
      id: `lv-${Date.now()}`,
      from_ym: fromYm,
      to_ym: toYm,
      duty_type: dutyType,
      vacation_days_not_availed: dutyType === "vacation_partial" ? 30 : 0,
      total_vacation_days: 60,
      lfp_taken_days: Math.max(0, Number(lfpTaken) || 0),
      lhp_taken_days: 0,
      eol_months: 0,
      note: note.trim(),
    };
    onUpdateProfile({
      ...profile,
      leave_periods: [...profile.leave_periods, item],
    });
  };

  const removePeriod = (id: string) => {
    onUpdateProfile({
      ...profile,
      leave_periods: profile.leave_periods.filter((p) => p.id !== id),
    });
  };

  const pctCap = Math.min(100, Math.round((leave.eligible_days_capped_365 / 365) * 100));
  const isVacationDept = profile.department_type === "vacation";

  return (
    <div className="space-y-6 animate-enter">
      {/* Top Rule Callout */}
      <div className="rounded-2xl bg-indigo-50/70 ring-1 ring-indigo-200 p-4 flex items-start gap-3 text-xs text-indigo-950">
        <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">
              Sindh Civil Servants Leave Rules, 1986 (Rule 5 &amp; Rule 20):
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                isVacationDept
                  ? "bg-amber-100 text-amber-900"
                  : "bg-emerald-100 text-emerald-900"
              }`}
            >
              {isVacationDept
                ? "Vacation Dept · Default 1d/mo (12d/yr)"
                : "Non-Vacation Dept · Default 4d/mo (48d/yr)"}
            </span>
          </div>
          <p>
            {isVacationDept ? (
              <>
                Vacation-department staff (e.g., College teaching faculty) earn{" "}
                <strong>1 day/month (12 days/year)</strong> when full academic vacations are
                availed, and <strong>4 days/month (48 days/year)</strong> during non-vacation
                postings (e.g., Principal, Directorate, or full vacation detention).
              </>
            ) : (
              <>
                Non-vacation department civil servants earn{" "}
                <strong>4 days/month (48 days/year)</strong> of Leave on Full Pay (LFP) throughout
                regular duty. If posted to a vacation-department role during any span, add a service
                period below (1 day/month).
              </>
            )}{" "}
            Casual Leave &amp; Maternity Leave are <em>not</em> debited from this balance.
          </p>
        </div>
      </div>

      {/* 365-Day Cap Progress & LPR vs Encashment Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-2xl p-6 shadow-card">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 uppercase tracking-wider">
            <span>Net Earned Leave Balance</span>
            <CalendarDays className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
            {leave.net_lfp_balance_days}{" "}
            <span className="text-base font-normal text-slate-500">days</span>
          </div>
          <div className="mt-4">
            <div className="flex justify-between text-xs mb-1.5 tabular-nums">
              <span className="text-slate-600">Eligible for LPR / Encashment</span>
              <span className="font-semibold text-slate-900">
                {leave.eligible_days_capped_365} / 365 days ({pctCap}%)
              </span>
            </div>
            <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  leave.eligible_days_capped_365 >= 365 ? "bg-emerald-600" : "bg-amber-500"
                }`}
                style={{ width: `${pctCap}%` }}
              />
            </div>
            {leave.shortfall_from_365_days > 0 ? (
              <p className="mt-2 text-xs text-amber-700 tabular-nums">
                Shortfall of {leave.shortfall_from_365_days} days below the 365-day maximum cap.
              </p>
            ) : (
              <p className="mt-2 text-xs text-emerald-700">
                Hits the full 365-day maximum encashment ceiling!
              </p>
            )}
          </div>
        </div>

        {/* Option A: Work & Encash */}
        <button
          type="button"
          onClick={() =>
            onUpdateProfile({
              ...profile,
              assumptions: { ...profile.assumptions, lpr_option: "encash" },
            })
          }
          className={`text-left rounded-2xl p-6 shadow-card transition-transform active:scale-[0.98] ${
            leave.lpr_option === "encash"
              ? "bg-emerald-50/70 ring-2 ring-emerald-500"
              : "bg-white"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
              Option A · Work & Encash LPR
            </span>
            {leave.lpr_option === "encash" && (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                Selected
              </span>
            )}
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900 tabular-nums">
            {formatPKR(leave.potential_encashment_amount)}
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Continue working during the final year, draw regular monthly salary, and receive this
            one-time lump sum at retirement ({leave.eligible_days_capped_365} days ×{" "}
            {formatPKR(leave.encashment_base_monthly)} ÷ 30).
          </p>
        </button>

        {/* Option B: Avail LPR */}
        <button
          type="button"
          onClick={() =>
            onUpdateProfile({
              ...profile,
              assumptions: { ...profile.assumptions, lpr_option: "avail_lpr" },
            })
          }
          className={`text-left rounded-2xl p-6 shadow-card transition-transform active:scale-[0.98] ${
            leave.lpr_option === "avail_lpr"
              ? "bg-indigo-50/70 ring-2 ring-indigo-500"
              : "bg-white"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-indigo-800">
              Option B · Take LPR Off
            </span>
            {leave.lpr_option === "avail_lpr" && (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-600 text-white">
                Selected
              </span>
            )}
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900 tabular-nums">
            {leave.eligible_days_capped_365} days off{" "}
            <span className="text-sm font-normal text-slate-500">(Rs. 0 lump sum)</span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Stop working up to {leave.eligible_days_capped_365} days prior to retirement while
            continuing to draw regular monthly pay. Foregoes the{" "}
            {formatPKR(leave.potential_encashment_amount)} cash encashment.
          </p>
        </button>
      </div>

      {/* Add Service Period Editor */}
      <div className="bg-white rounded-2xl p-6 shadow-card space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Service Posting Periods (Leave Account Reconstruction)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Split service into teaching years (12 days/yr) vs. Principal / administrative postings
            (48 days/yr) and deduct any LFP taken.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
          <input
            type="month"
            value={fromYm}
            onChange={(e) => setFromYm(e.target.value)}
            className="md:col-span-2 rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
          />
          <input
            type="month"
            value={toYm}
            onChange={(e) => setToYm(e.target.value)}
            className="md:col-span-2 rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
          />
          <select
            value={dutyType}
            onChange={(e) => setDutyType(e.target.value as any)}
            className="md:col-span-3 rounded-lg border border-slate-200 px-2.5 py-2 text-xs bg-white"
          >
            <option value="vacation_full">Full Vacation Teaching (12d/yr)</option>
            <option value="non_vacation">Non-Vacation / Principal / Admin (48d/yr)</option>
            <option value="vacation_partial">Partial Vacation Worked</option>
          </select>
          <input
            type="number"
            placeholder="LFP Taken (days)"
            value={lfpTaken}
            onChange={(e) => setLfpTaken(e.target.value)}
            className="md:col-span-2 rounded-lg border border-slate-200 px-2.5 py-2 text-xs tabular-nums"
          />
          <input
            type="text"
            placeholder="Note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="md:col-span-2 rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
          />
          <button
            type="button"
            onClick={addPeriod}
            className="md:col-span-1 inline-flex items-center justify-center rounded-lg bg-slate-900 text-white text-xs font-medium py-2 hover:bg-slate-800 active:scale-[0.96] transition-transform"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <th className="py-2.5 px-3 text-left">Period</th>
                <th className="py-2.5 px-3 text-left">Duty Category</th>
                <th className="py-2.5 px-3 text-right">Duty Months</th>
                <th className="py-2.5 px-3 text-right">Earned Days</th>
                <th className="py-2.5 px-3 text-right">Debited (LFP/LHP)</th>
                <th className="py-2.5 px-3 text-right">Net Days</th>
                <th className="py-2.5 px-3 text-left">Note</th>
                <th className="py-2.5 px-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {leave.periods_breakdown.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3 font-medium text-slate-900">
                    {p.from_ym} → {p.to_ym}
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                        p.duty_type === "non_vacation"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {p.duty_type === "non_vacation"
                        ? "Non-Vacation (48d/yr)"
                        : p.duty_type === "vacation_partial"
                        ? "Partial Vacation"
                        : "Full Vacation (12d/yr)"}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right">{p.duty_months}</td>
                  <td className="py-2.5 px-3 text-right text-emerald-700 font-medium">
                    +{p.earned_days}
                  </td>
                  <td className="py-2.5 px-3 text-right text-rose-600">
                    {p.debited_days > 0 ? `-${p.debited_days}` : "0"}
                  </td>
                  <td className="py-2.5 px-3 text-right font-semibold text-slate-900">
                    {p.net_days}
                  </td>
                  <td className="py-2.5 px-3 text-slate-500">{p.note}</td>
                  <td className="py-2.5 px-2 text-right">
                    {profile.leave_periods.some((lp) => lp.id === p.id) && (
                      <button
                        type="button"
                        onClick={() => removePeriod(p.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
