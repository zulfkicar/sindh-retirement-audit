from __future__ import annotations

from datetime import date
import html
from typing import Any

from app.engine.orchestrator import evaluate_profile
from app.models import EmployeeProfile


def _e(value: Any) -> str:
    """Escape every user-supplied or dynamic string for safe HTML rendering."""
    return html.escape("" if value is None else str(value), quote=True)


def _fmt_pkr(amount: float | int | None) -> str:
    if amount is None:
        return "—"
    rounded = round(float(amount))
    if rounded < 0:
        return f"-Rs. {abs(rounded):,}"
    return f"Rs. {rounded:,}"


def _fmt_signed_pkr(amount: float | int | None) -> str:
    if amount is None:
        return "—"
    rounded = round(float(amount))
    if rounded > 0:
        return f"+Rs. {rounded:,}"
    if rounded < 0:
        return f"-Rs. {abs(rounded):,}"
    return "Rs. 0"


def _resolve_designation(profile: EmployeeProfile, final_bps: int) -> str:
    if profile.bps_history:
        sorted_hist = sorted(profile.bps_history, key=lambda p: p.effective_from)
        chosen = sorted_hist[-1].designation
        for period in sorted_hist:
            if period.effective_from <= profile.current_pay_as_of_ym:
                chosen = period.designation
        if chosen and chosen.strip():
            return f"{chosen.strip()} (BPS-{profile.current_bps})"
    return f"Civil Servant (BPS-{final_bps})"


def _status_badge(status: str) -> str:
    escaped = _e(status)
    cls_map = {
        "MATCH": "badge-match",
        "MINOR_DIFF": "badge-minor",
        "AUDIT_FLAG": "badge-flag",
    }
    cls = cls_map.get(status, "badge-neutral")
    label_map = {
        "MATCH": "MATCH",
        "MINOR_DIFF": "MINOR DIFF",
        "AUDIT_FLAG": "AUDIT FLAG",
    }
    label = _e(label_map.get(status, status))
    return f'<span class="badge {cls}" data-status="{escaped}">{label}</span>'


def generate_reconciliation_letter_html(
    profile: EmployeeProfile, rules: dict[str, Any]
) -> str:
    """
    Generate a standalone, print-ready Government of Sindh official application
    addressed to the Accountant General Sindh (GPF Section) through the DDO,
    detailing GP Fund ledger reconstruction vs. AG Sindh annual statements.
    """
    result = evaluate_profile(profile, rules)
    gp = result["gp_fund"]
    pay_proj = result["pay_projection"]
    findings: list[dict[str, Any]] = gp.get("audit_findings", [])

    # Safe escaped fields
    emp_name = _e(profile.name)
    emp_dept = _e(profile.department)
    gov_display_raw = str(result.get("jurisdiction_name", "Government of Sindh (AG Sindh)"))
    gov_title = _e(gov_display_raw.split("(")[0].strip() or "Government of Sindh")
    accounts_office = _e(
        result.get("accounts_office", "Accountant General Sindh, Karachi")
    )
    emp_relation = _e(profile.relation)
    emp_dob = _e(profile.date_of_birth)
    emp_joining = _e(profile.joining_ym)
    emp_superannuation = _e(result.get("superannuation_ym") or profile.retirement_ym)
    emp_effective_ret = _e(result.get("retirement_ym") or profile.retirement_ym)
    is_early_ret = bool(result.get("is_early_retirement"))

    personnel_no_raw = profile.personnel_number.strip()
    gpf_ac_raw = profile.gpf_account_no.strip()
    gpf_section_raw = profile.gpf_section.strip()
    ddo_code_raw = profile.ddo_code.strip()
    ddo_desig_raw = profile.ddo_designation.strip()

    personnel_no = _e(personnel_no_raw) if personnel_no_raw else "________"
    gpf_account_no = _e(gpf_ac_raw) if gpf_ac_raw else "________"
    gpf_section = _e(gpf_section_raw) if gpf_section_raw else "Relevant Section"
    ddo_code = _e(ddo_code_raw) if ddo_code_raw else "________"
    ddo_designation = (
        _e(ddo_desig_raw)
        if ddo_desig_raw
        else "Drawing &amp; Disbursing Officer (DDO)"
    )

    final_bps = int(pay_proj.get("final_bps", profile.current_bps))
    designation_display = _e(_resolve_designation(profile, final_bps))
    today_str = _e(date.today().strftime("%d %B %Y"))

    reconstructed_final = _fmt_pkr(gp.get("final_balance"))
    total_subscriptions = _fmt_pkr(gp.get("total_subscriptions"))
    total_recoveries = _fmt_pkr(gp.get("total_recoveries"))
    total_profit = _fmt_pkr(gp.get("total_profit_earned"))
    total_advances = _fmt_pkr(
        (gp.get("total_advances_refundable") or 0)
        + (gp.get("total_advances_non_refundable") or 0)
    )
    opening_balance = _fmt_pkr(profile.opening_gp_balance)
    total_months = int(gp.get("total_months", 0))
    latest_variance = gp.get("latest_ag_audit_variance")

    # Build variance table rows
    if findings:
        table_rows_html: list[str] = []
        flagged_count = 0
        minor_count = 0
        for row in findings:
            fy = _e(row.get("fiscal_year", ""))
            expected_closing = _fmt_pkr(row.get("expected_closing_balance"))
            ag_reported = _fmt_pkr(row.get("ag_reported_closing_balance"))
            variance_val = row.get("variance")
            inc_err_val = row.get("incremental_new_error")
            status = str(row.get("status", "UNVERIFIED"))
            note_raw = (row.get("note") or "").strip()

            if status == "AUDIT_FLAG":
                flagged_count += 1
            elif status == "MINOR_DIFF":
                minor_count += 1

            note_html = (
                f'<div class="cell-note">Note: {_e(note_raw)}</div>'
                if note_raw
                else ""
            )
            var_cls = (
                "num-positive"
                if (variance_val or 0) > 500
                else ("num-negative" if (variance_val or 0) < -500 else "num-neutral")
            )
            table_rows_html.append(
                f"""
                <tr>
                    <td><strong>{fy}</strong>{note_html}</td>
                    <td class="num">{expected_closing}</td>
                    <td class="num">{ag_reported}</td>
                    <td class="num {var_cls}"><strong>{_fmt_signed_pkr(variance_val)}</strong></td>
                    <td class="num">{_fmt_signed_pkr(inc_err_val)}</td>
                    <td class="center">{_status_badge(status)}</td>
                </tr>
                """
            )

        latest_finding = findings[-1]
        latest_fy = _e(latest_finding.get("fiscal_year", ""))
        latest_rate = float(latest_finding.get("rate_pct", 0.0))
        net_shortfall_label = (
            "Net Under-Credit Claimed (Expected &minus; AG Reported)"
            if (latest_variance or 0) >= 0
            else "Net Excess Reported by AG Sindh (Expected &minus; AG Reported)"
        )

        compounding_summary_html = f"""
        <div class="callout callout-audit">
            <div class="callout-title">Reconciliation &amp; Compounding Variance Summary</div>
            <p>
                Across <strong>{len(findings)}</strong> verified AG Sindh annual statement(s)
                (<strong>{flagged_count}</strong> Audit Flag, <strong>{minor_count}</strong> Minor Difference),
                the cumulative discrepancy as of FY <strong>{latest_fy}</strong> stands at
                <strong>{_fmt_signed_pkr(latest_variance)}</strong>
                ({net_shortfall_label}).
                Under the AG Sindh GP Fund markup rule
                (<em>Annual Profit = Sum of Monthly Closing Balances &times; Rate / 1200</em>,
                FY {latest_fy} notified rate <strong>{latest_rate:.2f}%</strong>), any uncredited
                subscription or missing markup compounds annually into subsequent fiscal years.
                Reconciling the earliest incremental error restores both principal and accrued compound markup.
            </p>
        </div>
        """
        tbody_html = "\n".join(table_rows_html)
    else:
        tbody_html = """
        <tr>
            <td colspan="6" class="empty-notice">
                No AG Sindh slips entered yet &mdash; attach latest GPF Broadsheet for verification
            </td>
        </tr>
        """
        compounding_summary_html = f"""
        <div class="callout callout-neutral">
            <div class="callout-title">Broadsheet Verification Request</div>
            <p>
                No annual AG Sindh GP Fund slip entries have been recorded in this audit packet yet.
                The office is requested to supply the complete computerized GPF Broadsheet / Ledger
                from <strong>{emp_joining}</strong> to date so each fiscal year&rsquo;s closing balance
                can be reconciled against the reconstructed balance of <strong>{reconstructed_final}</strong>.
            </p>
        </div>
        """

    early_ret_line = (
        f" (Early Retirement Target: {emp_effective_ret})"
        if is_early_ret
        else ""
    )
    interest_mode = (
        "Interest-Free (No Markup Claimed)"
        if profile.interest_free_gp_fund
        else "Standard Markup Bearing (AG Sindh Notified Rates)"
    )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>AG Sindh GPF Reconciliation Application — {emp_name}</title>
<style>
    @page {{
        size: A4;
        margin: 16mm 18mm;
    }}
    * {{
        box-sizing: border-box;
    }}
    body {{
        margin: 0;
        padding: 0;
        background: #f1f5f9;
        color: #0f172a;
        font-family: "Times New Roman", Times, Georgia, serif;
        font-size: 11pt;
        line-height: 1.48;
    }}
    .toolbar {{
        position: sticky;
        top: 0;
        z-index: 20;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 20px;
        background: #0f172a;
        color: #f8fafc;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 13px;
        box-shadow: 0 2px 8px rgba(15, 23, 42, 0.2);
    }}
    .toolbar-meta {{
        display: flex;
        flex-direction: column;
        gap: 2px;
    }}
    .toolbar-meta strong {{
        font-size: 14px;
        color: #ffffff;
    }}
    .toolbar-meta span {{
        font-size: 12px;
        color: #cbd5e1;
    }}
    .btn-print {{
        border: 0;
        border-radius: 6px;
        background: #059669;
        color: #ffffff;
        font-weight: 600;
        font-size: 13px;
        padding: 9px 16px;
        cursor: pointer;
        white-space: nowrap;
    }}
    .btn-print:hover {{
        background: #047857;
    }}
    .sheet {{
        width: 210mm;
        min-height: 297mm;
        margin: 18px auto 32px auto;
        padding: 16mm 18mm;
        background: #ffffff;
        box-shadow: 0 8px 30px rgba(15, 23, 42, 0.12);
    }}
    .gov-header {{
        text-align: center;
        border-bottom: 2px solid #0f172a;
        padding-bottom: 10px;
        margin-bottom: 14px;
    }}
    .gov-title {{
        font-size: 13pt;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
    }}
    .gov-subtitle {{
        font-size: 10.5pt;
        font-weight: 600;
        color: #1e293b;
        margin-top: 2px;
    }}
    .gov-ref-row {{
        display: flex;
        justify-content: space-between;
        font-size: 10pt;
        color: #334155;
        margin-top: 8px;
    }}
    .address-block {{
        margin-bottom: 12px;
    }}
    .address-block .label {{
        font-weight: 700;
    }}
    .address-indent {{
        margin-left: 28px;
    }}
    .subject-box {{
        margin: 12px 0 14px 0;
        padding: 8px 10px;
        background: #f8fafc;
        border-left: 3px solid #0f172a;
        font-size: 11pt;
    }}
    .subject-box strong {{
        text-decoration: underline;
    }}
    p {{
        margin: 0 0 10px 0;
        text-align: justify;
    }}
    .section-heading {{
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 9.5pt;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: #0f172a;
        border-bottom: 1px solid #cbd5e1;
        padding-bottom: 3px;
        margin: 14px 0 8px 0;
    }}
    .meta-grid {{
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 12px;
        font-size: 10pt;
    }}
    .meta-grid td {{
        border: 1px solid #cbd5e1;
        padding: 5px 8px;
        vertical-align: top;
    }}
    .meta-grid td.k {{
        width: 22%;
        background: #f8fafc;
        font-weight: 700;
        color: #1e293b;
    }}
    .meta-grid td.v {{
        width: 28%;
    }}
    .variance-table {{
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 10px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 9pt;
    }}
    .variance-table th {{
        background: #0f172a;
        color: #ffffff;
        font-weight: 600;
        padding: 6px 7px;
        border: 1px solid #0f172a;
        text-align: left;
    }}
    .variance-table th.num {{
        text-align: right;
    }}
    .variance-table th.center {{
        text-align: center;
    }}
    .variance-table td {{
        padding: 6px 7px;
        border: 1px solid #cbd5e1;
        vertical-align: top;
    }}
    .variance-table tr:nth-child(even) td {{
        background: #f8fafc;
    }}
    .variance-table td.num {{
        text-align: right;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }}
    .variance-table td.center {{
        text-align: center;
        white-space: nowrap;
    }}
    .num-positive {{
        color: #b91c1c;
    }}
    .num-negative {{
        color: #1d4ed8;
    }}
    .num-neutral {{
        color: #15803d;
    }}
    .cell-note {{
        margin-top: 2px;
        font-size: 8pt;
        color: #475569;
        font-family: "Times New Roman", Times, Georgia, serif;
    }}
    .empty-notice {{
        text-align: center;
        padding: 14px 10px !important;
        color: #475569;
        font-style: italic;
        background: #f8fafc !important;
    }}
    .badge {{
        display: inline-block;
        padding: 2px 6px;
        border-radius: 4px;
        font-size: 7.5pt;
        font-weight: 700;
        letter-spacing: 0.03em;
    }}
    .badge-match {{
        background: #dcfce7;
        color: #166534;
        border: 1px solid #86efac;
    }}
    .badge-minor {{
        background: #fef3c7;
        color: #92400e;
        border: 1px solid #fcd34d;
    }}
    .badge-flag {{
        background: #fee2e2;
        color: #991b1b;
        border: 1px solid #fca5a5;
    }}
    .badge-neutral {{
        background: #e2e8f0;
        color: #334155;
    }}
    .callout {{
        padding: 8px 10px;
        border-radius: 4px;
        font-size: 10pt;
        margin-bottom: 12px;
    }}
    .callout-audit {{
        background: #fffbeb;
        border: 1px solid #fcd34d;
    }}
    .callout-neutral {{
        background: #f8fafc;
        border: 1px solid #cbd5e1;
    }}
    .callout-title {{
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 8.5pt;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        margin-bottom: 3px;
        color: #0f172a;
    }}
    .callout p {{
        margin: 0;
        text-align: left;
    }}
    .checklist {{
        margin: 6px 0 14px 0;
        padding-left: 18px;
        font-size: 10.5pt;
    }}
    .checklist li {{
        margin-bottom: 4px;
    }}
    .signatures {{
        display: flex;
        justify-content: space-between;
        gap: 24px;
        margin-top: 26px;
        page-break-inside: avoid;
    }}
    .sig-box {{
        width: 48%;
        border-top: 1px solid #475569;
        padding-top: 8px;
        font-size: 10pt;
    }}
    .sig-box .sig-title {{
        font-weight: 700;
        margin-bottom: 4px;
    }}
    .sig-space {{
        height: 40px;
    }}
    @media print {{
        body {{
            background: #ffffff;
        }}
        .no-print {{
            display: none !important;
        }}
        .sheet {{
            width: auto;
            min-height: auto;
            margin: 0;
            padding: 0;
            box-shadow: none;
        }}
    }}
</style>
</head>
<body>
    <div class="toolbar no-print">
        <div class="toolbar-meta">
            <strong>AG Sindh GP Fund Reconciliation Packet</strong>
            <span>Ready for A4 printing or browser &ldquo;Save as PDF&rdquo; &bull; {emp_name} ({personnel_no})</span>
        </div>
        <button type="button" class="btn-print" onclick="window.print()">Print / Save as PDF</button>
    </div>

    <main class="sheet">
        <header class="gov-header">
            <div class="gov-title">{gov_title}</div>
            <div class="gov-subtitle">Application for GP Fund Broadsheet Reconciliation &amp; Missing Credit Adjustment</div>
            <div class="gov-ref-row">
                <span>Ref: GPF-RECON / {personnel_no} / {gpf_account_no}</span>
                <span>Date: {today_str}</span>
            </div>
        </header>

        <section class="address-block">
            <div class="label">To,</div>
            <div class="address-indent">
                The Accounts Officer,<br>
                GPF Section ({gpf_section}),<br>
                Office of the {accounts_office}.
            </div>
        </section>

        <section class="address-block">
            <div class="label">Through:</div>
            <div class="address-indent">
                The Drawing &amp; Disbursing Officer (DDO), {ddo_designation}, {emp_dept} (DDO Code: {ddo_code})
            </div>
        </section>

        <div class="subject-box">
            <strong>Subject:</strong> Request for Reconciliation of GP Fund Broadsheet &amp; Credit of Missing Subscriptions / Markup &mdash; Personnel No. {personnel_no}, GPF A/C No. {gpf_account_no}
        </div>

        <p>Respected Sir/Madam,</p>
        <p>
            With due respect, it is submitted that the undersigned is serving / retired under the
            <strong>{emp_dept}</strong> and holds General Provident Fund Account No. <strong>{gpf_account_no}</strong>
            (Personnel No. <strong>{personnel_no}</strong>). Upon a month-by-month audit of monthly payroll
            deductions from <strong>{emp_joining}</strong> through <strong>{emp_effective_ret}</strong>
            ({total_months} service months) under the Sindh General Provident Fund Rules using the official
            AG Sindh annual compounding formula, discrepancies / missing credits have been identified
            against the annual GP Fund statements issued by your office.
        </p>

        <div class="section-heading">1. Employee &amp; Reconstructed GP Fund Audit Summary</div>
        <table class="meta-grid">
            <tr>
                <td class="k">Name</td>
                <td class="v">{emp_name}</td>
                <td class="k">Personnel No.</td>
                <td class="v">{personnel_no}</td>
            </tr>
            <tr>
                <td class="k">Designation / BPS</td>
                <td class="v">{designation_display}</td>
                <td class="k">GPF A/C No.</td>
                <td class="v">{gpf_account_no}</td>
            </tr>
            <tr>
                <td class="k">Department</td>
                <td class="v">{emp_dept}</td>
                <td class="k">GPF Section / DDO</td>
                <td class="v">{gpf_section} / {ddo_code}</td>
            </tr>
            <tr>
                <td class="k">Date of Birth</td>
                <td class="v">{emp_dob}</td>
                <td class="k">Date of Joining</td>
                <td class="v">{emp_joining}</td>
            </tr>
            <tr>
                <td class="k">Superannuation</td>
                <td class="v">{emp_superannuation}{_e(early_ret_line)}</td>
                <td class="k">Account Profile / Label</td>
                <td class="v">{emp_relation} ({_e(profile.department_type)})</td>
            </tr>
            <tr>
                <td class="k">Opening Balance</td>
                <td class="v">{opening_balance}</td>
                <td class="k">Total Subscriptions</td>
                <td class="v">{total_subscriptions}</td>
            </tr>
            <tr>
                <td class="k">Recoveries / Advances</td>
                <td class="v">{total_recoveries} / {total_advances}</td>
                <td class="k">Total Markup Earned</td>
                <td class="v">{total_profit}</td>
            </tr>
            <tr>
                <td class="k">Markup Regime</td>
                <td class="v">{_e(interest_mode)}</td>
                <td class="k">Reconstructed Final Balance</td>
                <td class="v"><strong>{reconstructed_final}</strong></td>
            </tr>
        </table>

        <div class="section-heading">2. Year-by-Year Reconstructed vs. AG Sindh Reported Variance</div>
        <table class="variance-table">
            <thead>
                <tr>
                    <th>Fiscal Year</th>
                    <th class="num">Expected Closing</th>
                    <th class="num">AG Sindh Reported</th>
                    <th class="num">Variance</th>
                    <th class="num">Incremental New Error</th>
                    <th class="center">Status</th>
                </tr>
            </thead>
            <tbody>
                {tbody_html}
            </tbody>
        </table>

        {compounding_summary_html}

        <p>
            It is therefore requested that the GP Fund Broadsheet for Account No. <strong>{gpf_account_no}</strong>
            (Personnel No. <strong>{personnel_no}</strong>) be kindly scrutinized against the enclosed verified
            pay-roll schedules and DDO records, and any unposted monthly subscriptions, advance recoveries, and
            resultant compounded markup be credited to the account at the earliest under intimation to the
            undersigned and the DDO.
        </p>

        <div class="section-heading">3. Formal Attachment Checklist</div>
        <ol class="checklist">
            <li>&#9744; <strong>5-Sheet Audit Excel Workbook</strong> (Retirement Summary, GP Fund Yearly Audit, GP Fund Monthly Ledger, Leave Account, Basic Pay Projection).</li>
            <li>&#9744; <strong>AG Sindh Annual GP Fund Statements / Slips</strong> for all available fiscal years.</li>
            <li>&#9744; <strong>Verified Monthly Pay Slips / Acquittance Rolls</strong> attested by the DDO for disputed or missing credit periods.</li>
            <li>&#9744; <strong>Attested Service Book Pages</strong> (Initial Appointment, BPS Promotions, Pay Fixation &amp; Advances).</li>
            <li>&#9744; <strong>Copy of CNIC &amp; DDO Forwarding Memo</strong> (DDO Code: {ddo_code}).</li>
        </ol>

        <section class="signatures">
            <div class="sig-box">
                <div class="sig-title">Applicant / Subscriber</div>
                <div class="sig-space"></div>
                <div><strong>Signature:</strong> __________________________</div>
                <div><strong>Name:</strong> {emp_name}</div>
                <div><strong>Designation:</strong> {designation_display}</div>
                <div><strong>Personnel No.:</strong> {personnel_no} &bull; <strong>GPF A/C:</strong> {gpf_account_no}</div>
                <div><strong>Date:</strong> {today_str}</div>
            </div>
            <div class="sig-box">
                <div class="sig-title">DDO Forwarding &amp; Verification Endorsement</div>
                <div class="sig-space"></div>
                <div><strong>Signature &amp; Official Stamp:</strong> ___________________</div>
                <div><strong>Forwarded by:</strong> {ddo_designation}</div>
                <div><strong>Department:</strong> {emp_dept}</div>
                <div><strong>DDO Code:</strong> {ddo_code}</div>
                <div><strong>Memo No. / Date:</strong> ________________________</div>
            </div>
        </section>
    </main>
</body>
</html>
"""
