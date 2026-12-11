import React from "react";
import type { EmployeeProfile } from "../types";

interface Props {
  profile: EmployeeProfile;
  onUpdateProfile: (next: EmployeeProfile) => void;
}

export const ProfileSettingsTab: React.FC<Props> = ({ profile, onUpdateProfile }) => {
  const updateField = <K extends keyof EmployeeProfile>(key: K, val: EmployeeProfile[K]) => {
    onUpdateProfile({ ...profile, [key]: val });
  };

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
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Identity & Service Dates */}
        <div className="bg-white rounded-2xl p-6 shadow-card space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            Service Details & Pay (RBPS-2026)
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Profile Display Name</span>
              <input
                type="text"
                value={profile.name}
                onChange={(e) => updateField("name", e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">Date of Birth</span>
              <input
                type="date"
                value={profile.date_of_birth}
                onChange={(e) => updateField("date_of_birth", e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">
                Service Joining Month (GP Fund Start)
              </span>
              <input
                type="month"
                value={profile.joining_ym}
                onChange={(e) => updateField("joining_ym", e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">Retirement Month</span>
              <input
                type="month"
                value={profile.retirement_ym}
                onChange={(e) => updateField("retirement_ym", e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">Current Grade (BPS)</span>
              <select
                value={profile.current_bps}
                onChange={(e) => updateField("current_bps", Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                {Array.from({ length: 22 }, (_, i) => i + 1).map((bps) => (
                  <option key={bps} value={bps}>
                    BPS-{bps}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">Department Type (Leave Rules)</span>
              <select
                value={profile.department_type ?? "non_vacation"}
                onChange={(e) =>
                  updateField("department_type", e.target.value as "vacation" | "non_vacation")
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                <option value="non_vacation">Non-Vacation Dept (4 days/mo LFP)</option>
                <option value="vacation">Vacation Dept (1 day/mo LFP, Teaching)</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">
                Current Running Basic Pay (PKR)
              </span>
              <input
                type="number"
                value={profile.current_basic_pay}
                onChange={(e) => updateField("current_basic_pay", Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">
                Additional Pensionable Pay (Personal/Special)
              </span>
              <input
                type="number"
                value={profile.additional_pensionable_pay}
                onChange={(e) =>
                  updateField("additional_pensionable_pay", Number(e.target.value) || 0)
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">
                Frozen ARA-2023 (30%, from 2026 Slip)
              </span>
              <input
                type="number"
                value={profile.ara_2023_frozen ?? 0}
                onChange={(e) => updateField("ara_2023_frozen", Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">
                Frozen ARA-2024 (22%, from 2026 Slip)
              </span>
              <input
                type="number"
                value={profile.ara_2024_frozen ?? 0}
                onChange={(e) => updateField("ara_2024_frozen", Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">
                Senior Post Allowance (BPS-20+, default Rs. 1,100)
              </span>
              <input
                type="number"
                value={profile.senior_post_allowance}
                onChange={(e) =>
                  updateField("senior_post_allowance", Number(e.target.value) || 0)
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
              <span className="mt-1 block text-[11px] text-slate-400">
                Pensionable. Leave 0 to auto-apply Rs. 1,100 when retiring in BPS-20.
              </span>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">
                BPS-20 Orderly Allowance / Special Addl. Pension
              </span>
              <input
                type="number"
                value={profile.assumptions.bps20_orderly_allowance_monthly ?? 14000}
                onChange={(e) =>
                  updateAssumption(
                    "bps20_orderly_allowance_monthly",
                    Number(e.target.value) || 0
                  )
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
              <span className="mt-1 block text-[11px] text-slate-400">
                Auto-added to monthly pension if retiring in BPS-20 (default Rs. 14,000/mo).
              </span>
            </label>
          </div>
        </div>

        {/* GP Fund & Retirement Policy Options */}
        <div className="bg-white rounded-2xl p-6 shadow-card space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            GP Fund, Pension & Deductions Options
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-600">
                Commutation Percentage (Max 35%)
              </span>
              <input
                type="number"
                min={0}
                max={35}
                value={profile.assumptions.commutation_percentage}
                onChange={(e) =>
                  updateAssumption(
                    "commutation_percentage",
                    Math.min(35, Math.max(0, Number(e.target.value) || 0))
                  )
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">
                Stop GP Deductions (Months Before Retirement)
              </span>
              <input
                type="number"
                min={0}
                max={12}
                value={profile.stop_gp_deductions_months_before_retirement}
                onChange={(e) =>
                  updateField(
                    "stop_gp_deductions_months_before_retirement",
                    Math.min(12, Math.max(0, Number(e.target.value) || 0))
                  )
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
              <span className="mt-1 block text-[11px] text-slate-400">
                Standard AG Sindh / AGPR rule: deductions stop 3 months before retirement (balance still earns profit).
              </span>
            </label>

            <label className="block">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Expected BPS-20 Promotion Date
                </span>
                {profile.assumptions.expected_bps20_promotion_ym && (
                  <button
                    type="button"
                    onClick={() => updateAssumption("expected_bps20_promotion_ym", null)}
                    className="text-[11px] font-medium text-rose-600 hover:text-rose-800"
                  >
                    Clear
                  </button>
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
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">
                Pending Recoveries (HBA / Car Advance, PKR)
              </span>
              <input
                type="number"
                min={0}
                value={profile.assumptions.pending_recoveries_hba_car}
                onChange={(e) =>
                  updateAssumption("pending_recoveries_hba_car", Number(e.target.value) || 0)
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">
                Expected Cumulative Pension Increases (%)
              </span>
              <input
                type="number"
                min={0}
                max={100}
                value={profile.assumptions.cumulative_pension_increase_pct}
                onChange={(e) =>
                  updateAssumption(
                    "cumulative_pension_increase_pct",
                    Number(e.target.value) || 0
                  )
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </label>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs font-medium text-slate-800">
                  Interest-Free GP Fund Option
                </div>
                <div className="text-[11px] text-slate-500">
                  Enable only if the employee formally opted out of GP Fund markup
                </div>
              </div>
              <input
                type="checkbox"
                checked={profile.interest_free_gp_fund}
                onChange={(e) => updateField("interest_free_gp_fund", e.target.checked)}
                className="h-4 w-4 rounded accent-indigo-600"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs font-medium text-slate-800">
                  Include Group Insurance Refund on Retirement
                </div>
                <div className="text-[11px] text-slate-500">
                  Off by default (Sindh Group Insurance is currently risk-only)
                </div>
              </div>
              <input
                type="checkbox"
                checked={profile.assumptions.include_group_insurance_refund}
                onChange={(e) =>
                  updateAssumption("include_group_insurance_refund", e.target.checked)
                }
                className="h-4 w-4 rounded accent-indigo-600"
              />
            </label>

            {profile.assumptions.include_group_insurance_refund && (
              <label className="block">
                <span className="text-xs font-medium text-slate-600">
                  Group Insurance Expected Refund (PKR)
                </span>
                <input
                  type="number"
                  min={0}
                  value={profile.assumptions.group_insurance_override_amount}
                  onChange={(e) =>
                    updateAssumption(
                      "group_insurance_override_amount",
                      Number(e.target.value) || 0
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
