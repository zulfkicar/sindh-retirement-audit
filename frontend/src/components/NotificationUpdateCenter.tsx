import React, { useState } from "react";
import { CheckCircle2, FileUp, History, PlusCircle, ShieldCheck } from "lucide-react";
import { applyRuleUpdate, parseNotificationPdf } from "../api";

interface Props {
  rules: Record<string, any>;
  onRulesUpdated: (updatedRules: Record<string, any>) => void;
}

export const NotificationUpdateCenter: React.FC<Props> = ({ rules, onRulesUpdated }) => {
  const [mode, setMode] = useState<"gp_profit_rate" | "adhoc_allowance" | "policy_flag">(
    "gp_profit_rate"
  );
  const [notificationRef, setNotificationRef] = useState("FD(SR-III)3-2029/27");
  const [fiscalYear, setFiscalYear] = useState("2026-27");
  const [profitRate, setProfitRate] = useState("11.75");
  const [araCode, setAraCode] = useState("ARA-2027");
  const [araYear, setAraYear] = useState("2027");
  const [araPct, setAraPct] = useState("10");
  const [giEnabled, setGiEnabled] = useState<boolean>(
    Boolean(rules.pension_and_grants?.grants?.group_insurance_retirement_refund_enabled)
  );

  const [parsedPreview, setParsedPreview] = useState<Record<string, any> | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const allowances: Array<any> = rules.adhoc_allowances?.allowances ?? [];
  const changelog: Array<any> = rules.changelog?.entries ?? [];

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setBusy(true);
      setErrorMsg(null);
      setStatusMsg(null);
      const parsed = await parseNotificationPdf(file);
      setParsedPreview(parsed);
      if (parsed.proposed_update) {
        const pu = parsed.proposed_update;
        setMode(pu.update_type);
        setNotificationRef(pu.notification_ref || "Sindh Finance Circular");
        if (pu.fiscal_year) setFiscalYear(pu.fiscal_year);
        if (pu.profit_rate_pct !== null && pu.profit_rate_pct !== undefined)
          setProfitRate(String(pu.profit_rate_pct));
        if (pu.ara_code) setAraCode(pu.ara_code);
        if (pu.ara_year) setAraYear(String(pu.ara_year));
        if (pu.ara_percentage !== null && pu.ara_percentage !== undefined)
          setAraPct(String(pu.ara_percentage));
        if (typeof pu.group_insurance_retirement_refund_enabled === "boolean")
          setGiEnabled(pu.group_insurance_retirement_refund_enabled);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to parse notification PDF");
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  };

  const handleApply = async () => {
    try {
      setBusy(true);
      setErrorMsg(null);
      setStatusMsg(null);
      let payload: Record<string, any>;
      if (mode === "gp_profit_rate") {
        payload = {
          update_type: "gp_profit_rate",
          notification_ref: notificationRef,
          effective_from: `${fiscalYear.slice(0, 4)}-07-01`,
          fiscal_year: fiscalYear.trim(),
          profit_rate_pct: Number(profitRate),
        };
      } else if (mode === "adhoc_allowance") {
        payload = {
          update_type: "adhoc_allowance",
          notification_ref: notificationRef,
          effective_from: `${araYear}-07-01`,
          ara_code: araCode.trim(),
          ara_year: Number(araYear),
          ara_percentage: Number(araPct),
          ara_base_scale: "RBPS-2026",
        };
      } else {
        payload = {
          update_type: "policy_flag",
          notification_ref: notificationRef,
          group_insurance_retirement_refund_enabled: giEnabled,
        };
      }
      const res = await applyRuleUpdate(payload);
      onRulesUpdated(res.rules);
      setParsedPreview(null);
      setStatusMsg(`Applied & hot-reloaded: ${res.changelog_entry.summary}`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to apply rule update");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl p-6 shadow-card space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Sindh Finance Notification Update Center (Tier 1 &amp; Tier 2)
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Drop a Sindh Finance Dept PDF circular to auto-extract a before/after diff, or enter a
              yearly GP Fund profit rate / Ad-hoc Relief Allowance directly. Hot-reloads the live
              engine with full changelog audit trail.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold hover:bg-indigo-700 cursor-pointer active:scale-[0.96] transition-transform">
            <FileUp className="w-3.5 h-3.5" />
            <span>{busy ? "Parsing..." : "Upload Notification PDF"}</span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={handlePdfUpload}
              className="hidden"
              disabled={busy}
            />
          </label>
        </div>

        {/* Parsed PDF Before/After Diff Preview */}
        {parsedPreview && (
          <div className="rounded-xl bg-indigo-50/70 ring-1 ring-indigo-200 p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-indigo-950">
                Extracted Circular Preview ({parsedPreview.detected_type} · confidence:{" "}
                {parsedPreview.confidence})
              </span>
              <span className="text-[11px] text-indigo-700 font-mono">
                {parsedPreview.diff_preview?.target_file}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-white/80 rounded-lg p-2.5 tabular-nums">
              <div>
                <div className="text-[10px] uppercase text-slate-400">Field</div>
                <div className="font-semibold text-slate-900">
                  {parsedPreview.diff_preview?.field}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-400">Before</div>
                <div className="text-slate-600">{parsedPreview.diff_preview?.before}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-emerald-600">Proposed After</div>
                <div className="font-semibold text-emerald-700">
                  {parsedPreview.diff_preview?.after}
                </div>
              </div>
            </div>
            <p className="text-[11px] text-slate-600">
              Review the pre-filled fields below and click <strong>Verify &amp; Apply</strong> to
              commit the rule update.
            </p>
          </div>
        )}

        {/* Mode Tabs + Structured Form */}
        <div className="space-y-4">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl">
            {(
              [
                ["gp_profit_rate", "Annual GP Profit Rate"],
                ["adhoc_allowance", "Annual Budget ARA"],
                ["policy_flag", "Policy Flag"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setMode(k)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                  mode === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <label className="block sm:col-span-2">
              <span className="text-slate-600 font-medium">Official Notification Ref</span>
              <input
                type="text"
                value={notificationRef}
                onChange={(e) => setNotificationRef(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </label>

            {mode === "gp_profit_rate" && (
              <>
                <label className="block">
                  <span className="text-slate-600 font-medium">Fiscal Year (YYYY-YY)</span>
                  <input
                    type="text"
                    value={fiscalYear}
                    onChange={(e) => setFiscalYear(e.target.value)}
                    placeholder="2026-27"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-600 font-medium">Profit Rate (%)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={profitRate}
                    onChange={(e) => setProfitRate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs tabular-nums"
                  />
                </label>
              </>
            )}

            {mode === "adhoc_allowance" && (
              <>
                <label className="block">
                  <span className="text-slate-600 font-medium">ARA Code &amp; Year</span>
                  <div className="mt-1 flex gap-1.5">
                    <input
                      type="text"
                      value={araCode}
                      onChange={(e) => setAraCode(e.target.value)}
                      className="w-2/3 rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                    />
                    <input
                      type="number"
                      value={araYear}
                      onChange={(e) => setAraYear(e.target.value)}
                      className="w-1/3 rounded-lg border border-slate-200 px-2 py-2 text-xs tabular-nums"
                    />
                  </div>
                </label>
                <label className="block">
                  <span className="text-slate-600 font-medium">Rate (% on RBPS-2026)</span>
                  <input
                    type="number"
                    step="0.5"
                    value={araPct}
                    onChange={(e) => setAraPct(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs tabular-nums"
                  />
                </label>
              </>
            )}

            {mode === "policy_flag" && (
              <label className="sm:col-span-2 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 mt-4 cursor-pointer">
                <span className="text-slate-800 font-medium">
                  Enable Group Insurance Retirement Payout Default
                </span>
                <input
                  type="checkbox"
                  checked={giEnabled}
                  onChange={(e) => setGiEnabled(e.target.checked)}
                  className="h-4 w-4 accent-indigo-600"
                />
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleApply}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white px-4 py-2 text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 active:scale-[0.96] transition-transform"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              Verify &amp; Apply Rule Update
            </button>
            {statusMsg && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="w-4 h-4" /> {statusMsg}
              </span>
            )}
            {errorMsg && <span className="text-xs font-medium text-rose-700">{errorMsg}</span>}
          </div>
        </div>
      </div>

      {/* ARA Registry & Audit Changelog Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl p-6 shadow-card">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Ad-hoc Relief Allowances (ARA) Registry ({allowances.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2 text-left">Code</th>
                  <th className="py-2 text-right">Rate</th>
                  <th className="py-2 text-left pl-3">Base Scale</th>
                  <th className="py-2 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allowances.map((a) => (
                  <tr key={a.code}>
                    <td className="py-2 font-semibold text-slate-900">{a.code}</td>
                    <td className="py-2 text-right font-medium text-indigo-700">
                      {a.percentage}%
                    </td>
                    <td className="py-2 pl-3 text-slate-600">{a.base_scale}</td>
                    <td className="py-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          a.status === "merged"
                            ? "bg-slate-100 text-slate-600"
                            : a.status === "active_frozen"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {a.status === "merged" ? `Merged (${a.merged_in})` : a.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-6 shadow-card">
          <div className="flex items-center gap-2 mb-3">
            <History className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900">
              Rules Update Audit Changelog ({changelog.length})
            </h3>
          </div>
          <div className="space-y-2 max-h-56 overflow-y-auto pr-1 text-xs">
            {changelog.map((c, idx) => (
              <div key={idx} className="rounded-xl bg-slate-50 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{c.notification_ref}</span>
                  <span className="text-[10px] text-slate-400 tabular-nums">{c.timestamp}</span>
                </div>
                <div className="text-slate-600 mt-0.5">{c.summary}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
