import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Plus,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import type {
  AgSindhSlip,
  BpsPeriod,
  EmployeeProfile,
  GpFundAdvance,
  LeaveServicePeriod,
  ProjectionAssumptions,
} from "../types";

export const DEFAULT_PROJECTION_ASSUMPTIONS: ProjectionAssumptions = {
  future_gp_profit_rate: 11.5,
  expected_bps20_promotion_ym: null,
  early_retirement_ym: null,
  annual_adhoc_pay_increase_pct: 0,
  future_pay_revision_pct: 0,
  future_pay_revision_ym: null,
  rbps_merger_year: null,
  merge_ara_2023: true,
  merge_ara_2024: true,
  merge_ara_2026: true,
  merge_future_ara_pct: 0,
  use_36_month_average_pay: false,
  commutation_percentage: 35,
  lpr_option: "encash",
  include_group_insurance_refund: false,
  group_insurance_override_amount: 0,
  pension_medical_allowance_monthly: 0,
  bps20_orderly_allowance_monthly: 14000,
  cumulative_pension_increase_pct: 0,
  pending_recoveries_hba_car: 0,
};

interface Props {
  open: boolean;
  existingIds: string[];
  onClose: () => void;
  onCreateProfile: (profile: EmployeeProfile) => void;
}

const YM_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const DOB_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function computeRetirementYmFromDob(dob: string): string | null {
  if (!DOB_REGEX.test(dob)) return null;
  const [yStr, mStr] = dob.split("-");
  const y = Number(yStr);
  if (Number.isNaN(y)) return null;
  return `${String(y + 60).padStart(4, "0")}-${mStr}`;
}

function makeUniqueProfileId(name: string, existingIds: string[]): string {
  const baseSlug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = baseSlug || "sindh-officer";
  const used = new Set(existingIds);
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

function defaultAsOfYm(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export const ProfileWizardModal: React.FC<Props> = ({
  open,
  existingIds,
  onClose,
  onCreateProfile,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [formError, setFormError] = useState<string | null>(null);

  // Step 1: Identity & Basic Pay
  const [name, setName] = useState("");
  const [relation, setRelation] = useState("Self");
  const [department, setDepartment] = useState(
    "College Education Department, Govt of Sindh"
  );
  const [dateOfBirth, setDateOfBirth] = useState("1972-04-15");
  const [retirementYm, setRetirementYm] = useState("2032-04");
  const [retirementManuallyEdited, setRetirementManuallyEdited] = useState(false);
  const [joiningYm, setJoiningYm] = useState("2000-07");
  const [currentBps, setCurrentBps] = useState<number>(17);
  const [currentBasicPay, setCurrentBasicPay] = useState<string>("95000");
  const [currentPayAsOfYm, setCurrentPayAsOfYm] = useState<string>(defaultAsOfYm);
  const [ara2023Frozen, setAra2023Frozen] = useState<string>("0");
  const [ara2024Frozen, setAra2024Frozen] = useState<string>("0");

  // Step 2: Promotion Timeline, GP Fund Advances & Optional Latest AG Slip
  const [bpsHistory, setBpsHistory] = useState<BpsPeriod[]>([]);
  const [newBpsYm, setNewBpsYm] = useState("2015-07");
  const [newBpsGrade, setNewBpsGrade] = useState<number>(17);
  const [newBpsDesig, setNewBpsDesig] = useState("Lecturer / Officer");

  const [gpAdvances, setGpAdvances] = useState<GpFundAdvance[]>([]);
  const [newAdvYm, setNewAdvYm] = useState("2020-07");
  const [newAdvAmt, setNewAdvAmt] = useState("");
  const [newAdvType, setNewAdvType] = useState<"non_refundable" | "refundable">(
    "non_refundable"
  );
  const [newAdvInst, setNewAdvInst] = useState("24");
  const [newAdvNote, setNewAdvNote] = useState("");

  const [agSlips, setAgSlips] = useState<AgSindhSlip[]>([]);
  const [newSlipFy, setNewSlipFy] = useState("2025-26");
  const [newSlipBal, setNewSlipBal] = useState("");
  const [newSlipProfit, setNewSlipProfit] = useState("");
  const [newSlipNote, setNewSlipNote] = useState("");

  // Step 3: Department Type & Leave History
  const [departmentType, setDepartmentType] = useState<"non_vacation" | "vacation">(
    "non_vacation"
  );
  const [leavePeriods, setLeavePeriods] = useState<LeaveServicePeriod[]>([]);
  const [newLeaveFrom, setNewLeaveFrom] = useState("2018-07");
  const [newLeaveTo, setNewLeaveTo] = useState("2024-06");
  const [newLeaveDuty, setNewLeaveDuty] = useState<
    "non_vacation" | "vacation_full" | "vacation_partial"
  >("non_vacation");
  const [newLeaveLfpTaken, setNewLeaveLfpTaken] = useState("0");
  const [newLeaveEolMonths, setNewLeaveEolMonths] = useState("0");
  const [newLeaveNote, setNewLeaveNote] = useState("");

  // Reset modal state whenever opened
  useEffect(() => {
    if (!open) return;
    setStep(1);
    setFormError(null);
    setName("");
    setRelation("Self");
    setDepartment("College Education Department, Govt of Sindh");
    setDateOfBirth("1972-04-15");
    setRetirementYm("2032-04");
    setRetirementManuallyEdited(false);
    setJoiningYm("2000-07");
    setCurrentBps(17);
    setCurrentBasicPay("95000");
    setCurrentPayAsOfYm(defaultAsOfYm());
    setAra2023Frozen("0");
    setAra2024Frozen("0");
    setBpsHistory([]);
    setGpAdvances([]);
    setAgSlips([]);
    setNewSlipBal("");
    setNewSlipProfit("");
    setNewSlipNote("");
    setDepartmentType("non_vacation");
    setLeavePeriods([]);
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleDobChange = (nextDob: string) => {
    setDateOfBirth(nextDob);
    const autoRet = computeRetirementYmFromDob(nextDob);
    if (autoRet && !retirementManuallyEdited) {
      setRetirementYm(autoRet);
    }
  };

  const handleRetirementChange = (nextRet: string) => {
    setRetirementYm(nextRet);
    setRetirementManuallyEdited(true);
  };

  const handleAutoComputeRetirement = () => {
    const autoRet = computeRetirementYmFromDob(dateOfBirth);
    if (autoRet) {
      setRetirementYm(autoRet);
      setRetirementManuallyEdited(false);
    }
  };

  const validateStep1 = (): boolean => {
    if (!name.trim()) {
      setFormError("Please enter the officer's full name or display label.");
      return false;
    }
    if (!DOB_REGEX.test(dateOfBirth)) {
      setFormError("Please enter a valid Date of Birth (YYYY-MM-DD).");
      return false;
    }
    if (!YM_REGEX.test(joiningYm)) {
      setFormError("Please enter a valid Joining Month (YYYY-MM).");
      return false;
    }
    if (!YM_REGEX.test(retirementYm)) {
      setFormError("Please enter a valid Retirement Month (YYYY-MM).");
      return false;
    }
    if (retirementYm <= joiningYm) {
      setFormError("Retirement Month must be after Joining Month.");
      return false;
    }
    const payVal = Number(currentBasicPay);
    if (Number.isNaN(payVal) || payVal <= 0) {
      setFormError("Current Basic Pay (RBPS-2026) must be greater than 0.");
      return false;
    }
    if (!YM_REGEX.test(currentPayAsOfYm)) {
      setFormError("Current Pay As-Of Month must be in YYYY-MM format.");
      return false;
    }
    setFormError(null);
    return true;
  };

  const handleNext = () => {
    if (step === 1) {
      if (!validateStep1()) return;
      setStep(2);
    } else if (step === 2) {
      setFormError(null);
      setStep(3);
    }
  };

  const handleAddBpsPeriod = () => {
    if (!YM_REGEX.test(newBpsYm)) {
      setFormError("BPS effective month must be in YYYY-MM format.");
      return;
    }
    setFormError(null);
    setBpsHistory((prev) =>
      [
        ...prev.filter((b) => b.effective_from !== newBpsYm),
        {
          effective_from: newBpsYm,
          bps: newBpsGrade,
          designation: newBpsDesig.trim() || `BPS-${newBpsGrade} Officer`,
        },
      ].sort((a, b) => a.effective_from.localeCompare(b.effective_from))
    );
  };

  const handleAddAdvance = () => {
    const amt = Number(newAdvAmt);
    if (!YM_REGEX.test(newAdvYm) || Number.isNaN(amt) || amt <= 0) {
      setFormError("Enter a valid advance month (YYYY-MM) and positive PKR amount.");
      return;
    }
    setFormError(null);
    const inst = newAdvType === "refundable" ? Math.max(1, Number(newAdvInst) || 24) : 0;
    const adv: GpFundAdvance = {
      id: `adv-${Date.now()}-${gpAdvances.length + 1}`,
      date_ym: newAdvYm,
      amount: amt,
      advance_type: newAdvType,
      recovery_installments: inst,
      recovery_monthly: inst > 0 ? Math.round(amt / inst) : 0,
      note:
        newAdvNote.trim() ||
        (newAdvType === "refundable" ? `${inst} installments` : "Non-refundable advance"),
    };
    setGpAdvances((prev) => [...prev, adv].sort((a, b) => a.date_ym.localeCompare(b.date_ym)));
    setNewAdvAmt("");
    setNewAdvNote("");
  };

  const handleAddAgSlip = () => {
    const bal = Number(newSlipBal);
    if (!newSlipFy.trim() || Number.isNaN(bal) || bal < 0 || newSlipBal.trim() === "") {
      setFormError("Enter a valid fiscal year (e.g. 2025-26) and closing balance.");
      return;
    }
    const profitRaw = newSlipProfit.trim() === "" ? null : Number(newSlipProfit);
    if (profitRaw !== null && (Number.isNaN(profitRaw) || profitRaw < 0)) {
      setFormError("Reported profit must be a non-negative number.");
      return;
    }
    setFormError(null);
    const nextSlip: AgSindhSlip = {
      fiscal_year: newSlipFy.trim(),
      reported_closing_balance: bal,
      reported_profit: profitRaw,
      note: newSlipNote.trim(),
    };
    setAgSlips((prev) =>
      [...prev.filter((s) => s.fiscal_year !== nextSlip.fiscal_year), nextSlip].sort((a, b) =>
        a.fiscal_year.localeCompare(b.fiscal_year)
      )
    );
    setNewSlipBal("");
    setNewSlipProfit("");
    setNewSlipNote("");
  };

  const handleAddLeavePeriod = () => {
    if (!YM_REGEX.test(newLeaveFrom) || !YM_REGEX.test(newLeaveTo)) {
      setFormError("Leave period dates must be in YYYY-MM format.");
      return;
    }
    if (newLeaveTo < newLeaveFrom) {
      setFormError("Leave period end month must not be before start month.");
      return;
    }
    setFormError(null);
    const period: LeaveServicePeriod = {
      id: `lv-${Date.now()}-${leavePeriods.length + 1}`,
      from_ym: newLeaveFrom,
      to_ym: newLeaveTo,
      duty_type: newLeaveDuty,
      vacation_days_not_availed: newLeaveDuty === "vacation_partial" ? 30 : 0,
      total_vacation_days: 60,
      lfp_taken_days: Math.max(0, Number(newLeaveLfpTaken) || 0),
      lhp_taken_days: 0,
      eol_months: Math.max(0, Math.floor(Number(newLeaveEolMonths) || 0)),
      note: newLeaveNote.trim(),
    };
    setLeavePeriods((prev) => [...prev, period]);
    setNewLeaveLfpTaken("0");
    setNewLeaveEolMonths("0");
    setNewLeaveNote("");
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateStep1()) {
      setStep(1);
      return;
    }

    // If the user filled out the optional latest AG Sindh slip fields without clicking Add, include it cleanly.
    let finalSlips = [...agSlips];
    if (newSlipBal.trim() !== "" && !Number.isNaN(Number(newSlipBal)) && Number(newSlipBal) >= 0) {
      const fy = newSlipFy.trim();
      if (fy) {
        const profitVal =
          newSlipProfit.trim() === "" || Number.isNaN(Number(newSlipProfit))
            ? null
            : Math.max(0, Number(newSlipProfit));
        finalSlips = [
          ...finalSlips.filter((s) => s.fiscal_year !== fy),
          {
            fiscal_year: fy,
            reported_closing_balance: Number(newSlipBal),
            reported_profit: profitVal,
            note: newSlipNote.trim(),
          },
        ].sort((a, b) => a.fiscal_year.localeCompare(b.fiscal_year));
      }
    }

    const id = makeUniqueProfileId(relation.trim() || name.trim(), existingIds);
    const profile: EmployeeProfile = {
      id,
      name: name.trim(),
      relation: relation.trim() || name.trim().split(/\s+/)[0] || "Officer",
      department: department.trim() || "Government of Sindh",
      department_type: departmentType,
      date_of_birth: dateOfBirth,
      joining_ym: joiningYm,
      retirement_ym: retirementYm,
      current_bps: currentBps,
      current_basic_pay: Number(currentBasicPay),
      current_pay_as_of_ym: currentPayAsOfYm,
      additional_pensionable_pay: 0,
      senior_post_allowance: 0,
      ara_2023_frozen: Math.max(0, Number(ara2023Frozen) || 0),
      ara_2024_frozen: Math.max(0, Number(ara2024Frozen) || 0),
      interest_free_gp_fund: false,
      stop_gp_deductions_months_before_retirement: 3,
      opening_gp_balance: 0,
      bps_history: bpsHistory,
      subscription_overrides: [],
      gp_advances: gpAdvances,
      profit_rate_overrides: {},
      ag_sindh_slips: finalSlips,
      leave_periods: leavePeriods,
      assumptions: { ...DEFAULT_PROJECTION_ASSUMPTIONS },
    };

    onCreateProfile(profile);
    onClose();
  };

  const steps = [
    { num: 1 as const, label: "Identity & Basic Pay" },
    { num: 2 as const, label: "Promotions & GP Fund" },
    { num: 3 as const, label: "Department & Leave" },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wizard-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-enter my-auto">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <UserPlus className="w-4 h-4" />
            </div>
            <div>
              <h2 id="wizard-modal-title" className="text-base font-bold text-slate-900">
                New Employee Profile Wizard
              </h2>
              <p className="text-xs text-slate-500">
                Government of Sindh · BPS-1–22 (RBPS-2026)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wizard"
            className="rounded-xl p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Stepper */}
        <div className="px-6 py-3 border-b border-slate-100 bg-white flex items-center gap-2 sm:gap-4 overflow-x-auto">
          {steps.map((s, idx) => {
            const isActive = step === s.num;
            const isDone = step > s.num;
            return (
              <React.Fragment key={s.num}>
                <button
                  type="button"
                  onClick={() => {
                    if (s.num < step || (s.num === 2 && validateStep1())) {
                      setStep(s.num);
                    }
                  }}
                  className={`inline-flex items-center gap-2 text-xs font-medium whitespace-nowrap ${
                    isActive
                      ? "text-slate-900"
                      : isDone
                      ? "text-emerald-700"
                      : "text-slate-400"
                  }`}
                >
                  <span
                    className={`h-6 w-6 rounded-full inline-flex items-center justify-center text-[11px] font-semibold tabular-nums ${
                      isActive
                        ? "bg-slate-900 text-white"
                        : isDone
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {isDone ? <Check className="w-3.5 h-3.5" /> : s.num}
                  </span>
                  <span>{s.label}</span>
                </button>
                {idx < steps.length - 1 && (
                  <div className="h-px flex-1 min-w-4 bg-slate-200" />
                )}
              </React.Fragment>
            );
          })}
        </div>

        <form onSubmit={handleSubmit}>
          <div className="p-6 max-h-[68vh] overflow-y-auto space-y-5">
            {formError && (
              <div className="rounded-xl bg-rose-50 ring-1 ring-rose-200 px-3.5 py-2.5 text-xs text-rose-800 flex items-center justify-between gap-2">
                <span>{formError}</span>
                <button
                  type="button"
                  onClick={() => setFormError(null)}
                  className="text-rose-500 hover:text-rose-800"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* STEP 1: Identity & Basic Pay */}
            {step === 1 && (
              <div className="space-y-5">
                {/* Phase 2A: Mount AG Sindh SAP Salary Slip PDF upload dropzone here */}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">
                      Employee Full Name *
                    </span>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Tariq Mahmood"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">
                      Short Label / Relation *
                    </span>
                    <input
                      type="text"
                      placeholder="e.g. Self, Father, Officer A"
                      value={relation}
                      onChange={(e) => setRelation(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    />
                  </label>

                  <label className="block sm:col-span-2">
                    <span className="text-xs font-medium text-slate-700">
                      Department / Office
                    </span>
                    <input
                      type="text"
                      placeholder="e.g. School Education & Literacy Dept, Govt of Sindh"
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">
                      Date of Birth *
                    </span>
                    <input
                      type="date"
                      required
                      value={dateOfBirth}
                      onChange={(e) => handleDobChange(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
                    />
                  </label>

                  <label className="block">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-700">
                        Retirement Month (Superannuation) *
                      </span>
                      {retirementManuallyEdited && (
                        <button
                          type="button"
                          onClick={handleAutoComputeRetirement}
                          className="text-[11px] font-medium text-indigo-600 hover:text-indigo-800"
                        >
                          Reset to DOB+60y
                        </button>
                      )}
                    </div>
                    <input
                      type="month"
                      required
                      value={retirementYm}
                      onChange={(e) => handleRetirementChange(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
                    />
                    <span className="mt-1 block text-[11px] text-slate-400">
                      Auto-computed as DOB + 60 years; editable if needed.
                    </span>
                  </label>

                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">
                      Joining Month (Regular Service) *
                    </span>
                    <input
                      type="month"
                      required
                      value={joiningYm}
                      onChange={(e) => setJoiningYm(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">
                      Current Grade (BPS-1 to BPS-22) *
                    </span>
                    <select
                      value={currentBps}
                      onChange={(e) => setCurrentBps(Number(e.target.value))}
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
                    <span className="text-xs font-medium text-slate-700">
                      Current Running Basic Pay (RBPS-2026, PKR) *
                    </span>
                    <input
                      type="number"
                      min={1}
                      required
                      value={currentBasicPay}
                      onChange={(e) => setCurrentBasicPay(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">
                      Current Pay As-Of Month
                    </span>
                    <input
                      type="month"
                      value={currentPayAsOfYm}
                      onChange={(e) => setCurrentPayAsOfYm(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">
                      Frozen ARA-2023 (30% of PS-2022, PKR)
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={ara2023Frozen}
                      onChange={(e) => setAra2023Frozen(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">
                      Frozen ARA-2024 (22% of PS-2022, PKR)
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={ara2024Frozen}
                      onChange={(e) => setAra2024Frozen(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* STEP 2: Promotion Timeline, GP Fund Advances & Optional AG Slip */}
            {step === 2 && (
              <div className="space-y-6">
                {/* Promotion / BPS Timeline */}
                <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      1. Promotion / BPS Timeline (Optional)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Add historical grade changes from joining so GP Fund slab deductions (3%/5%/8%) are reconstructed accurately.
                    </p>
                  </div>

                  {bpsHistory.length > 0 && (
                    <div className="space-y-1.5">
                      {bpsHistory.map((b) => (
                        <div
                          key={b.effective_from}
                          className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono font-semibold text-slate-700 tabular-nums">
                              {b.effective_from}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-semibold">
                              BPS-{b.bps}
                            </span>
                            <span className="text-slate-600">{b.designation}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setBpsHistory((prev) =>
                                prev.filter((item) => item.effective_from !== b.effective_from)
                              )
                            }
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">
                        Effective Month
                      </span>
                      <input
                        type="month"
                        value={newBpsYm}
                        onChange={(e) => setNewBpsYm(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">Grade</span>
                      <select
                        value={newBpsGrade}
                        onChange={(e) => setNewBpsGrade(Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white"
                      >
                        {Array.from({ length: 22 }, (_, i) => i + 1).map((g) => (
                          <option key={g} value={g}>
                            BPS-{g}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">
                        Designation
                      </span>
                      <input
                        type="text"
                        value={newBpsDesig}
                        onChange={(e) => setNewBpsDesig(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleAddBpsPeriod}
                      className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 text-white px-3 py-2 text-xs font-medium hover:bg-slate-800"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add BPS Period
                    </button>
                  </div>
                </div>

                {/* GP Fund Advances */}
                <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      2. GP Fund Advances / Withdrawals (Optional)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Record any refundable or non-refundable (80% final) GP Fund withdrawals.
                    </p>
                  </div>

                  {gpAdvances.length > 0 && (
                    <div className="space-y-1.5">
                      {gpAdvances.map((adv) => (
                        <div
                          key={adv.id}
                          className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-slate-700 tabular-nums">
                              {adv.date_ym}
                            </span>
                            <span className="font-semibold text-slate-900 tabular-nums">
                              Rs. {adv.amount.toLocaleString("en-PK")}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-medium">
                              {adv.advance_type === "refundable"
                                ? `Refundable (${adv.recovery_installments}m)`
                                : "Non-Refundable"}
                            </span>
                            {adv.note && <span className="text-slate-500">{adv.note}</span>}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setGpAdvances((prev) => prev.filter((item) => item.id !== adv.id))
                            }
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">Month</span>
                      <input
                        type="month"
                        value={newAdvYm}
                        onChange={(e) => setNewAdvYm(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">
                        Amount (PKR)
                      </span>
                      <input
                        type="number"
                        min={1}
                        placeholder="e.g. 500000"
                        value={newAdvAmt}
                        onChange={(e) => setNewAdvAmt(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">Type</span>
                      <select
                        value={newAdvType}
                        onChange={(e) =>
                          setNewAdvType(
                            e.target.value as "non_refundable" | "refundable"
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white"
                      >
                        <option value="non_refundable">Non-Refundable</option>
                        <option value="refundable">Refundable</option>
                      </select>
                    </label>
                    {newAdvType === "refundable" ? (
                      <label className="block">
                        <span className="text-[11px] font-medium text-slate-600">
                          Installments
                        </span>
                        <input
                          type="number"
                          min={1}
                          value={newAdvInst}
                          onChange={(e) => setNewAdvInst(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                        />
                      </label>
                    ) : (
                      <label className="block">
                        <span className="text-[11px] font-medium text-slate-600">Note</span>
                        <input
                          type="text"
                          placeholder="e.g. House plot"
                          value={newAdvNote}
                          onChange={(e) => setNewAdvNote(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={handleAddAdvance}
                      className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 text-white px-3 py-2 text-xs font-medium hover:bg-slate-800"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Advance
                    </button>
                  </div>
                </div>

                {/* Optional Latest AG Sindh Slip */}
                <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      3. Latest AG Sindh GP Fund Statement (Optional)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Enter a reported AG Sindh annual closing balance to immediately audit missing credits or markup discrepancies.
                    </p>
                  </div>

                  {agSlips.length > 0 && (
                    <div className="space-y-1.5">
                      {agSlips.map((s) => (
                        <div
                          key={s.fiscal_year}
                          className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-mono font-semibold text-slate-700">
                              FY {s.fiscal_year}
                            </span>
                            <span className="font-semibold text-slate-900 tabular-nums">
                              Rs. {s.reported_closing_balance.toLocaleString("en-PK")}
                            </span>
                            {s.reported_profit !== null && s.reported_profit !== undefined && (
                              <span className="text-slate-500 tabular-nums">
                                (Profit: Rs. {s.reported_profit.toLocaleString("en-PK")})
                              </span>
                            )}
                            {s.note && <span className="text-slate-500">{s.note}</span>}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setAgSlips((prev) =>
                                prev.filter((item) => item.fiscal_year !== s.fiscal_year)
                              )
                            }
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">
                        Fiscal Year
                      </span>
                      <input
                        type="text"
                        placeholder="2025-26"
                        value={newSlipFy}
                        onChange={(e) => setNewSlipFy(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">
                        Reported Closing (PKR)
                      </span>
                      <input
                        type="number"
                        min={0}
                        placeholder="e.g. 2850000"
                        value={newSlipBal}
                        onChange={(e) => setNewSlipBal(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">
                        Reported Profit (Opt.)
                      </span>
                      <input
                        type="number"
                        min={0}
                        placeholder="Optional"
                        value={newSlipProfit}
                        onChange={(e) => setNewSlipProfit(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">Note</span>
                      <input
                        type="text"
                        placeholder="e.g. Broadsheet"
                        value={newSlipNote}
                        onChange={(e) => setNewSlipNote(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleAddAgSlip}
                      className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 text-white px-3 py-2 text-xs font-medium hover:bg-slate-800"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Slip
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 3: Department Type & Leave History */}
            {step === 3 && (
              <div className="space-y-6">
                <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-slate-700" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Department Type (Sindh Leave Rules, 1986)
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setDepartmentType("non_vacation")}
                      className={`text-left rounded-xl border p-3.5 transition-colors ${
                        departmentType === "non_vacation"
                          ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                          : "border-slate-200 hover:bg-slate-50/70"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-900">
                          Non-Vacation Department
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                          4 days / month
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Secretariat, Finance, Health, Police, Engineering, Revenue &amp; admin postings (48 days LFP/yr).
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDepartmentType("vacation")}
                      className={`text-left rounded-xl border p-3.5 transition-colors ${
                        departmentType === "vacation"
                          ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                          : "border-slate-200 hover:bg-slate-50/70"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-900">
                          Vacation Department
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-semibold">
                          1 day / month
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        College &amp; school teaching faculty enjoying regular academic summer/winter vacations (12 days LFP/yr).
                      </p>
                    </button>
                  </div>
                </div>

                {/* Leave Service History */}
                <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Leave &amp; Duty Service Spans (Optional)
                    </h3>
                    <p className="text-xs text-slate-500">
                      If left empty, the engine accrues leave across the full service using the selected Department Type. Add spans for LFP availed, EOL, or Principal/Admin non-vacation postings.
                    </p>
                  </div>

                  {leavePeriods.length > 0 && (
                    <div className="space-y-1.5">
                      {leavePeriods.map((lp) => (
                        <div
                          key={lp.id}
                          className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-slate-700 tabular-nums">
                              {lp.from_ym} → {lp.to_ym}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-medium">
                              {lp.duty_type}
                            </span>
                            {lp.lfp_taken_days > 0 && (
                              <span className="text-slate-600 tabular-nums">
                                LFP taken: {lp.lfp_taken_days}d
                              </span>
                            )}
                            {lp.eol_months > 0 && (
                              <span className="text-rose-600 tabular-nums">
                                EOL: {lp.eol_months}m
                              </span>
                            )}
                            {lp.note && <span className="text-slate-500">{lp.note}</span>}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setLeavePeriods((prev) =>
                                prev.filter((item) => item.id !== lp.id)
                              )
                            }
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end">
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">From</span>
                      <input
                        type="month"
                        value={newLeaveFrom}
                        onChange={(e) => setNewLeaveFrom(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">To</span>
                      <input
                        type="month"
                        value={newLeaveTo}
                        onChange={(e) => setNewLeaveTo(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">Duty Type</span>
                      <select
                        value={newLeaveDuty}
                        onChange={(e) =>
                          setNewLeaveDuty(
                            e.target.value as
                              | "non_vacation"
                              | "vacation_full"
                              | "vacation_partial"
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs bg-white"
                      >
                        <option value="non_vacation">Non-Vacation (4d/mo)</option>
                        <option value="vacation_full">Vacation Full (1d/mo)</option>
                        <option value="vacation_partial">Vacation Partial</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">
                        LFP Taken (d)
                      </span>
                      <input
                        type="number"
                        min={0}
                        value={newLeaveLfpTaken}
                        onChange={(e) => setNewLeaveLfpTaken(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-slate-600">
                        EOL (mo)
                      </span>
                      <input
                        type="number"
                        min={0}
                        value={newLeaveEolMonths}
                        onChange={(e) => setNewLeaveEolMonths(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs tabular-nums"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleAddLeavePeriod}
                      className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 text-white px-3 py-2 text-xs font-medium hover:bg-slate-800"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Span
                    </button>
                  </div>
                </div>

                {/* Summary Pill */}
                <div className="rounded-xl bg-emerald-50/70 ring-1 ring-emerald-200 px-4 py-3 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold">Ready to create:</span>{" "}
                    {name || "New Officer"} · BPS-{currentBps} · Basic Pay Rs.{" "}
                    {Number(currentBasicPay || 0).toLocaleString("en-PK")} ·{" "}
                    {departmentType === "vacation" ? "Vacation Dept" : "Non-Vacation Dept"}
                  </div>
                  <div className="text-[11px] text-emerald-800 tabular-nums">
                    {bpsHistory.length} BPS periods · {gpAdvances.length} advances ·{" "}
                    {leavePeriods.length} leave spans
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer Navigation */}
          <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between">
            <button
              type="button"
              onClick={step === 1 ? onClose : () => setStep((s) => (s === 3 ? 2 : 1))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {step === 1 ? (
                "Cancel"
              ) : (
                <>
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </>
              )}
            </button>

            <div className="flex items-center gap-2">
              {step < 3 ? (
                <button
                  type="button"
                  onClick={handleNext}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white px-4 py-2 text-xs font-medium hover:bg-slate-800"
                >
                  Next Step
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-semibold hover:bg-emerald-700"
                >
                  <Check className="w-3.5 h-3.5" />
                  Create &amp; Activate Profile
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
