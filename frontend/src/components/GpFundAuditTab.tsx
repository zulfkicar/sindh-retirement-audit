import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  Trash2,
  FileSearch,
  FileText,
  Layers,
  Loader2,
  Table2,
  X,
} from "lucide-react";
import { openReconciliationLetter } from "../api";
import type {
  AgSindhSlip,
  BpsPeriod,
  CalculationResult,
  EmployeeProfile,
  GpFundAdvance,
  SubscriptionOverride,
} from "../types";
import { formatPKR } from "../format";

interface Props {
  profile: EmployeeProfile;
  result: CalculationResult;
  onUpdateProfile: (next: EmployeeProfile) => void;
}

export const GpFundAuditTab: React.FC<Props> = ({
  profile,
  result,
  onUpdateProfile,
}) => {
  const { gp_fund: gp } = result;
  const [ledgerView, setLedgerView] = useState<"yearly" | "monthly">("yearly");
  const [selectedFy, setSelectedFy] = useState<string>("ALL");
  const [generatingLetter, setGeneratingLetter] = useState(false);
  const [letterError, setLetterError] = useState<string | null>(null);

  // New AG Slip form state
  const [newSlipFy, setNewSlipFy] = useState("2025-26");
  const [newSlipBal, setNewSlipBal] = useState("");
  const [newSlipNote, setNewSlipNote] = useState("");

  // New Advance form state
  const [advDate, setAdvDate] = useState("2020-07");
  const [advAmt, setAdvAmt] = useState("");
  const [advType, setAdvType] = useState<"non_refundable" | "refundable">("non_refundable");
  const [advInst, setAdvInst] = useState("24");

  // New BPS period form state
  const [bpsDate, setBpsDate] = useState("2018-07");
  const [bpsGrade, setBpsGrade] = useState(19);
  const [bpsDesig, setBpsDesig] = useState("Associate Professor");

  // New Subscription Override form state
  const [ovFrom, setOvFrom] = useState("2024-07");
  const [ovTo, setOvTo] = useState("2025-06");
  const [ovAmt, setOvAmt] = useState("");

  const addAgSlip = () => {
    const val = Number(newSlipBal);
    if (!newSlipFy.trim() || Number.isNaN(val) || val < 0) return;
    const filtered = profile.ag_sindh_slips.filter((s) => s.fiscal_year !== newSlipFy.trim());
    const nextSlips: AgSindhSlip[] = [
      ...filtered,
      {
        fiscal_year: newSlipFy.trim(),
        reported_closing_balance: val,
        note: newSlipNote.trim(),
      },
    ].sort((a, b) => a.fiscal_year.localeCompare(b.fiscal_year));
    onUpdateProfile({ ...profile, ag_sindh_slips: nextSlips });
    setNewSlipBal("");
    setNewSlipNote("");
  };

  const removeAgSlip = (fy: string) => {
    onUpdateProfile({
      ...profile,
      ag_sindh_slips: profile.ag_sindh_slips.filter((s) => s.fiscal_year !== fy),
    });
  };

  const addAdvance = () => {
    const amt = Number(advAmt);
    if (!advDate || Number.isNaN(amt) || amt <= 0) return;
    const inst = advType === "refundable" ? Math.max(1, Number(advInst) || 24) : 0;
    const item: GpFundAdvance = {
      id: `adv-${Date.now()}`,
      date_ym: advDate,
      amount: amt,
      advance_type: advType,
      recovery_installments: inst,
      recovery_monthly: inst > 0 ? Math.round(amt / inst) : 0,
      note: advType === "refundable" ? `${inst} installments` : "Non-refundable advance",
    };
    onUpdateProfile({ ...profile, gp_advances: [...profile.gp_advances, item] });
    setAdvAmt("");
  };

  const removeAdvance = (id: string) => {
    onUpdateProfile({
      ...profile,
      gp_advances: profile.gp_advances.filter((a) => a.id !== id),
    });
  };

  const addBpsPeriod = () => {
    if (!bpsDate) return;
    const next: BpsPeriod[] = [
      ...profile.bps_history.filter((b) => b.effective_from !== bpsDate),
      { effective_from: bpsDate, bps: bpsGrade, designation: bpsDesig },
    ].sort((a, b) => a.effective_from.localeCompare(b.effective_from));
    onUpdateProfile({ ...profile, bps_history: next });
  };

  const removeBpsPeriod = (ym: string) => {
    onUpdateProfile({
      ...profile,
      bps_history: profile.bps_history.filter((b) => b.effective_from !== ym),
    });
  };

  const addSubOverride = () => {
    const amt = Number(ovAmt);
    if (!ovFrom || !ovTo || Number.isNaN(amt) || amt < 0) return;
    const next: SubscriptionOverride[] = [
      ...profile.subscription_overrides,
      { from_ym: ovFrom, to_ym: ovTo, monthly_amount: amt, note: "Pay-slip verified" },
    ];
    onUpdateProfile({ ...profile, subscription_overrides: next });
    setOvAmt("");
  };

  const removeSubOverride = (idx: number) => {
    onUpdateProfile({
      ...profile,
      subscription_overrides: profile.subscription_overrides.filter((_, i) => i !== idx),
    });
  };

  const handleGenerateLetter = async () => {
    try {
      setGeneratingLetter(true);
      setLetterError(null);
      await openReconciliationLetter(profile);
    } catch (err: any) {
      setLetterError(err?.message || "Failed to generate AG Sindh reconciliation letter.");
    } finally {
      setGeneratingLetter(false);
    }
  };

  const filteredMonthly =
    selectedFy === "ALL"
      ? gp.monthly_ledger
      : gp.monthly_ledger.filter((m) => m.fiscal_year === selectedFy);

  return (
    <div className="space-y-6 animate-enter">
      {/* Top Action Header */}
      <div className="bg-white rounded-2xl p-5 shadow-card flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            GP Fund Reconstruction &amp; AG Sindh Reconciliation
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Compare reconstructed monthly compounding against AG Sindh annual slips and generate a formal DDO-routed reconciliation packet.
          </p>
        </div>
        <button
          type="button"
          onClick={handleGenerateLetter}
          disabled={generatingLetter}
          className="inline-flex items-center gap-2 rounded-xl bg-rose-600 text-white px-4 py-2.5 text-xs font-semibold hover:bg-rose-700 disabled:opacity-50 active:scale-[0.96] transition-transform"
        >
          {generatingLetter ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Generating Letter...</span>
            </>
          ) : (
            <>
              <FileText className="w-4 h-4" />
              <span>Generate AG Sindh Reconciliation Letter</span>
            </>
          )}
        </button>
      </div>

      {letterError && (
        <div className="rounded-2xl bg-rose-50 ring-1 ring-rose-200 px-4 py-3 text-xs text-rose-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{letterError}</span>
          </div>
          <button
            type="button"
            onClick={() => setLetterError(null)}
            aria-label="Dismiss letter error"
            className="rounded-lg p-1 text-rose-500 hover:text-rose-800 hover:bg-rose-100 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {/* Audit KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 shadow-card">
          <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
            Reconstructed Final GP Fund
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {formatPKR(gp.final_balance)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Across {gp.total_months} service months
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 shadow-card">
          <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
            Total Subscriptions Paid
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {formatPKR(gp.total_subscriptions)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Advances drawn:{" "}
            {formatPKR(gp.total_advances_refundable + gp.total_advances_non_refundable)}
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 shadow-card">
          <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
            Total Compounded Profit
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
            {formatPKR(gp.total_profit_earned)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {profile.interest_free_gp_fund
              ? "Interest-Free option enabled"
              : "Using official Sindh/Pakistan yearly rates"}
          </div>
        </div>

        <div
          className={`rounded-2xl p-5 shadow-card ${
            gp.latest_ag_audit_variance !== null && Math.abs(gp.latest_ag_audit_variance) > 5000
              ? "bg-rose-50 ring-1 ring-rose-200"
              : "bg-emerald-50/70 ring-1 ring-emerald-200"
          }`}
        >
          <div className="text-xs font-medium text-slate-600 uppercase tracking-wider">
            Latest AG Sindh Discrepancy
          </div>
          <div
            className={`mt-2 text-2xl font-bold tabular-nums ${
              gp.latest_ag_audit_variance !== null && Math.abs(gp.latest_ag_audit_variance) > 5000
                ? "text-rose-700"
                : "text-emerald-700"
            }`}
          >
            {gp.latest_ag_audit_variance !== null
              ? `${gp.latest_ag_audit_variance > 0 ? "+" : ""}${formatPKR(
                  gp.latest_ag_audit_variance
                )}`
              : "Add Slips Below"}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            Positive = AG Sindh owes more than reported
          </div>
        </div>
      </div>

      {/* Audit Findings Section */}
      {gp.audit_findings.length > 0 && (
        <div className="bg-white rounded-2xl p-6 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <FileSearch className="w-4 h-4 text-rose-600" />
              <h2 className="text-base font-semibold text-slate-900">
                AG Sindh Statement Discrepancy Analysis
              </h2>
            </div>
            <button
              type="button"
              onClick={handleGenerateLetter}
              disabled={generatingLetter}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white px-3.5 py-2 text-xs font-medium hover:bg-slate-800 disabled:opacity-50 active:scale-[0.96] transition-transform"
            >
              {generatingLetter ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Generating Letter...</span>
                </>
              ) : (
                <>
                  <FileText className="w-3.5 h-3.5" />
                  <span>Generate AG Sindh Reconciliation Letter</span>
                </>
              )}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                  <th className="py-2.5 pr-4">Fiscal Year</th>
                  <th className="py-2.5 px-3 text-right">Expected Closing</th>
                  <th className="py-2.5 px-3 text-right">AG Sindh Reported</th>
                  <th className="py-2.5 px-3 text-right">Total Variance</th>
                  <th className="py-2.5 px-3 text-right">New Error This FY</th>
                  <th className="py-2.5 pl-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {gp.audit_findings.map((f) => (
                  <tr key={f.fiscal_year} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-4 font-medium text-slate-900">{f.fiscal_year}</td>
                    <td className="py-3 px-3 text-right font-medium">
                      {formatPKR(f.expected_closing_balance)}
                    </td>
                    <td className="py-3 px-3 text-right">
                      {formatPKR(f.ag_reported_closing_balance)}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-semibold ${
                        f.variance > 5000
                          ? "text-rose-700"
                          : f.variance < -5000
                          ? "text-amber-700"
                          : "text-emerald-700"
                      }`}
                    >
                      {f.variance > 0 ? "+" : ""}
                      {formatPKR(f.variance)}
                    </td>
                    <td className="py-3 px-3 text-right text-slate-600">
                      {f.incremental_new_error > 0 ? "+" : ""}
                      {formatPKR(f.incremental_new_error)}
                    </td>
                    <td className="py-3 pl-3">
                      {f.status === "AUDIT_FLAG" ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-800">
                          <AlertTriangle className="w-3 h-3" /> Audit Flag
                        </span>
                      ) : f.status === "MINOR_DIFF" ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">
                          Minor Diff
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
                          <CheckCircle2 className="w-3 h-3" /> Match
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Interactive Audit Input Editors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. AG Sindh Slips */}
        <div className="bg-white rounded-2xl p-6 shadow-card space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              1. AG Sindh Annual GP Fund Slips (For Audit Comparison)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Enter closing balances from any AG Sindh yearly slip to pinpoint where their math broke.
            </p>
          </div>
          <div className="grid grid-cols-12 gap-2">
            <input
              type="text"
              placeholder="FY (e.g. 2024-25)"
              value={newSlipFy}
              onChange={(e) => setNewSlipFy(e.target.value)}
              className="col-span-4 rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              type="number"
              placeholder="Reported Closing (PKR)"
              value={newSlipBal}
              onChange={(e) => setNewSlipBal(e.target.value)}
              className="col-span-5 rounded-lg border border-slate-200 px-3 py-2 text-xs tabular-nums"
            />
            <button
              type="button"
              onClick={addAgSlip}
              className="col-span-3 inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 text-white text-xs font-medium px-3 py-2 hover:bg-slate-800 active:scale-[0.96] transition-transform"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
          <div className="space-y-2 max-h-44 overflow-y-auto">
            {profile.ag_sindh_slips.map((s) => (
              <div
                key={s.fiscal_year}
                className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900">FY {s.fiscal_year}</span>
                  <span className="mx-2 text-slate-300">|</span>
                  <span className="tabular-nums text-slate-700">
                    {formatPKR(s.reported_closing_balance)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => removeAgSlip(s.fiscal_year)}
                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                  title="Remove slip"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* 2. GP Fund Advances */}
        <div className="bg-white rounded-2xl p-6 shadow-card space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              2. Refundable & Non-Refundable Advances
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Every advance reduces the compounding balance from that exact month onward.
            </p>
          </div>
          <div className="grid grid-cols-12 gap-2">
            <input
              type="month"
              value={advDate}
              onChange={(e) => setAdvDate(e.target.value)}
              className="col-span-4 rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
            />
            <input
              type="number"
              placeholder="Amount (PKR)"
              value={advAmt}
              onChange={(e) => setAdvAmt(e.target.value)}
              className="col-span-4 rounded-lg border border-slate-200 px-2.5 py-2 text-xs tabular-nums"
            />
            <select
              value={advType}
              onChange={(e) => setAdvType(e.target.value as any)}
              className="col-span-4 rounded-lg border border-slate-200 px-2 py-2 text-xs bg-white"
            >
              <option value="non_refundable">Non-Refundable</option>
              <option value="refundable">Refundable</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            {advType === "refundable" && (
              <input
                type="number"
                placeholder="Installments (e.g. 24)"
                value={advInst}
                onChange={(e) => setAdvInst(e.target.value)}
                className="w-40 rounded-lg border border-slate-200 px-3 py-2 text-xs tabular-nums"
              />
            )}
            <button
              type="button"
              onClick={addAdvance}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 text-white text-xs font-medium px-4 py-2 hover:bg-slate-800 active:scale-[0.96] transition-transform"
            >
              <Plus className="w-3.5 h-3.5" /> Add Advance
            </button>
          </div>
          <div className="space-y-2 max-h-40 overflow-y-auto">
            {profile.gp_advances.length === 0 && (
              <div className="text-xs text-slate-400 italic">No advances recorded.</div>
            )}
            {profile.gp_advances.map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900">{a.date_ym}</span>
                  <span className="mx-2 text-slate-300">|</span>
                  <span className="tabular-nums font-medium text-rose-700">
                    -{formatPKR(a.amount)}
                  </span>
                  <span className="ml-2 text-slate-500">
                    ({a.advance_type === "refundable" ? `Refundable, ${a.recovery_installments}m` : "Non-Refundable"})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => removeAdvance(a.id)}
                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* 3. BPS Promotion Timeline */}
        <div className="bg-white rounded-2xl p-6 shadow-card space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              3. BPS Promotion Timeline (Drives Historical Slabs)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Track grade promotions across service (BPS-1 to BPS-22).
            </p>
          </div>
          <div className="grid grid-cols-12 gap-2">
            <input
              type="month"
              value={bpsDate}
              onChange={(e) => setBpsDate(e.target.value)}
              className="col-span-4 rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
            />
            <select
              value={bpsGrade}
              onChange={(e) => setBpsGrade(Number(e.target.value))}
              className="col-span-3 rounded-lg border border-slate-200 px-2 py-2 text-xs bg-white"
            >
              {Array.from({ length: 22 }, (_, i) => i + 1).map((bps) => (
                <option key={bps} value={bps}>
                  BPS-{bps}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={bpsDesig}
              onChange={(e) => setBpsDesig(e.target.value)}
              placeholder="Designation"
              className="col-span-3 rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
            />
            <button
              type="button"
              onClick={addBpsPeriod}
              className="col-span-2 inline-flex items-center justify-center rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 active:scale-[0.96] transition-transform"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-2">
            {profile.bps_history.map((b) => (
              <div
                key={b.effective_from}
                className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900">{b.effective_from}</span>
                  <span className="mx-2 text-slate-300">→</span>
                  <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-semibold">
                    BPS-{b.bps}
                  </span>
                  <span className="ml-2 text-slate-600">{b.designation}</span>
                </div>
                <button
                  type="button"
                  onClick={() => removeBpsPeriod(b.effective_from)}
                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* 4. Exact Pay-Slip Subscription Overrides */}
        <div className="bg-white rounded-2xl p-6 shadow-card space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              4. Exact Pay-Slip Deduction Overrides (Optional)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Override standard Sindh slabs for any period where you have exact monthly pay slips.
            </p>
          </div>
          <div className="grid grid-cols-12 gap-2">
            <input
              type="month"
              value={ovFrom}
              onChange={(e) => setOvFrom(e.target.value)}
              className="col-span-4 rounded-lg border border-slate-200 px-2 py-2 text-xs"
            />
            <input
              type="month"
              value={ovTo}
              onChange={(e) => setOvTo(e.target.value)}
              className="col-span-4 rounded-lg border border-slate-200 px-2 py-2 text-xs"
            />
            <input
              type="number"
              placeholder="PKR/mo"
              value={ovAmt}
              onChange={(e) => setOvAmt(e.target.value)}
              className="col-span-2 rounded-lg border border-slate-200 px-2 py-2 text-xs tabular-nums"
            />
            <button
              type="button"
              onClick={addSubOverride}
              className="col-span-2 inline-flex items-center justify-center rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 active:scale-[0.96] transition-transform"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-2 max-h-40 overflow-y-auto">
            {profile.subscription_overrides.length === 0 && (
              <div className="text-xs text-slate-400 italic">
                Using official Sindh Finance Department GP Fund slabs automatically.
              </div>
            )}
            {profile.subscription_overrides.map((ov, idx) => (
              <div
                key={`${ov.from_ym}-${ov.to_ym}-${idx}`}
                className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
              >
                <div className="tabular-nums">
                  <span className="font-semibold text-slate-900">
                    {ov.from_ym} → {ov.to_ym}
                  </span>
                  <span className="mx-2 text-slate-300">|</span>
                  <span className="font-medium text-indigo-700">
                    {formatPKR(ov.monthly_amount)}/mo
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => removeSubOverride(idx)}
                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Full Reconstructed Ledger Table */}
      <div className="bg-white rounded-2xl p-6 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Complete GP Fund Reconstruction Ledger
            </h2>
            <p className="text-xs text-slate-500">
              Formula: Annual Profit = (Sum of 12 Monthly Closing Balances × Annual Rate) ÷ 1200
            </p>
          </div>
          <div className="flex items-center gap-2">
            {ledgerView === "monthly" && (
              <select
                value={selectedFy}
                onChange={(e) => setSelectedFy(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs bg-white"
              >
                <option value="ALL">All Fiscal Years ({gp.monthly_ledger.length}m)</option>
                {gp.yearly_summary.map((y) => (
                  <option key={y.fiscal_year} value={y.fiscal_year}>
                    FY {y.fiscal_year}
                  </option>
                ))}
              </select>
            )}
            <div className="inline-flex p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setLedgerView("yearly")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                  ledgerView === "yearly"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600"
                }`}
              >
                <Layers className="w-3.5 h-3.5" /> Yearly ({gp.yearly_summary.length})
              </button>
              <button
                type="button"
                onClick={() => setLedgerView("monthly")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                  ledgerView === "monthly"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600"
                }`}
              >
                <Table2 className="w-3.5 h-3.5" /> Monthly ({gp.monthly_ledger.length})
              </button>
            </div>
          </div>
        </div>

        {ledgerView === "yearly" ? (
          <div className="overflow-x-auto max-h-[520px]">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 z-10">
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2.5 px-3 text-left">FY</th>
                  <th className="py-2.5 px-2 text-center">BPS</th>
                  <th className="py-2.5 px-3 text-right">Opening</th>
                  <th className="py-2.5 px-3 text-right">Subscriptions</th>
                  <th className="py-2.5 px-3 text-right">Advances</th>
                  <th className="py-2.5 px-2 text-right">Rate</th>
                  <th className="py-2.5 px-3 text-right">Profit</th>
                  <th className="py-2.5 px-3 text-right">Expected Closing</th>
                  <th className="py-2.5 px-3 text-right">AG Reported</th>
                  <th className="py-2.5 px-3 text-right">Variance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {gp.yearly_summary.map((row) => (
                  <tr
                    key={row.fiscal_year}
                    className={`hover:bg-slate-50/80 ${
                      row.audit_status === "AUDIT_FLAG" ? "bg-rose-50/40" : ""
                    }`}
                  >
                    <td className="py-2.5 px-3 font-semibold text-slate-900">
                      {row.fiscal_year}
                    </td>
                    <td className="py-2.5 px-2 text-center text-slate-600">{row.bps_end}</td>
                    <td className="py-2.5 px-3 text-right text-slate-600">
                      {formatPKR(row.opening_balance)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-800">
                      {formatPKR(row.subscriptions + row.recoveries)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-rose-600">
                      {row.advances > 0 ? `-${formatPKR(row.advances)}` : "—"}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-600">
                      {row.profit_rate_pct.toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-3 text-right text-emerald-700 font-medium">
                      +{formatPKR(row.profit_earned)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-slate-900">
                      {formatPKR(row.closing_balance)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-700">
                      {formatPKR(row.ag_reported_closing)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-semibold ${
                        row.audit_variance === null
                          ? "text-slate-300"
                          : Math.abs(row.audit_variance) > 5000
                          ? "text-rose-700"
                          : "text-emerald-700"
                      }`}
                    >
                      {row.audit_variance === null
                        ? "—"
                        : `${row.audit_variance > 0 ? "+" : ""}${formatPKR(row.audit_variance)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[520px]">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 z-10">
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2.5 px-3 text-left">Month</th>
                  <th className="py-2.5 px-2 text-left">FY</th>
                  <th className="py-2.5 px-2 text-center">BPS</th>
                  <th className="py-2.5 px-3 text-right">Subscription</th>
                  <th className="py-2.5 px-3 text-right">Recovery</th>
                  <th className="py-2.5 px-3 text-right">Advance</th>
                  <th className="py-2.5 px-3 text-right">Closing (Pre-Profit)</th>
                  <th className="py-2.5 px-3 text-left">Slab Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {filteredMonthly.map((m) => (
                  <tr key={m.ym} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3 font-medium text-slate-900">{m.ym}</td>
                    <td className="py-2 px-2 text-slate-500">{m.fiscal_year}</td>
                    <td className="py-2 px-2 text-center text-slate-600">{m.bps}</td>
                    <td className="py-2 px-3 text-right text-slate-800">
                      {formatPKR(m.subscription)}
                    </td>
                    <td className="py-2 px-3 text-right text-emerald-700">
                      {m.recovery > 0 ? `+${formatPKR(m.recovery)}` : "—"}
                    </td>
                    <td className="py-2 px-3 text-right text-rose-600">
                      {m.advance > 0 ? `-${formatPKR(m.advance)}` : "—"}
                    </td>
                    <td className="py-2 px-3 text-right font-medium text-slate-900">
                      {formatPKR(m.closing_balance_pre_profit)}
                    </td>
                    <td className="py-2 px-3 text-slate-500">{m.subscription_source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
