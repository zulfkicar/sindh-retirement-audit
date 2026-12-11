from __future__ import annotations

from io import BytesIO
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill


def build_audit_workbook(result: dict[str, Any]) -> bytes:
    wb = Workbook()

    header_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True, size=11)
    bold_font = Font(bold=True, size=11)
    flag_fill = PatternFill(start_color="FEE2E2", end_color="FEE2E2", fill_type="solid")
    match_fill = PatternFill(start_color="DCFCE7", end_color="DCFCE7", fill_type="solid")
    currency_fmt = "#,##0"

    # 1. Summary Sheet
    ws_sum = wb.active
    ws_sum.title = "Retirement Summary"
    ws_sum.append(["Sindh Govt Retirement & GP Fund Audit Report", ""])
    ws_sum["A1"].font = Font(bold=True, size=14)
    ws_sum.append(["Employee", result["profile_name"]])
    ws_sum.append(["Retirement Month", result["retirement_ym"]])
    ws_sum.append(["Final Basic Pay (Projected)", result["pay_projection"]["final_basic_pay"]])
    ws_sum.append(["Pay Basis Used", result["pension_and_grants"]["pay_basis"]])
    ws_sum.append([])

    ws_sum.append(["Component", "Amount (PKR)"])
    for col in ("A", "B"):
        ws_sum[f"{col}7"].fill = header_fill
        ws_sum[f"{col}7"].font = header_font

    s = result["summary"]
    rows = [
        ("Commutation (Lump Sum)", s["commutation_lump_sum"]),
        ("GP Fund Final Balance (Reconstructed)", s["gp_fund_final_balance"]),
        ("Leave Encashment (LPR)", s["leave_encashment"]),
        ("Benevolent Fund Farewell Grant", s["benevolent_farewell_grant"]),
        ("Group Insurance", s["group_insurance"]),
        ("Gross Total Lump Sum", s["gross_total_lump_sum"]),
        ("Less: Pending Recoveries (HBA/Car)", -s["pending_deductions"]),
        ("Net Cash at Retirement", s["net_cash_at_retirement"]),
        ("Monthly Net Pension (Post-Retirement)", s["monthly_net_pension"]),
    ]
    for label, val in rows:
        ws_sum.append([label, val])
        r_idx = ws_sum.max_row
        ws_sum[f"B{r_idx}"].number_format = currency_fmt
        if label in ("Gross Total Lump Sum", "Net Cash at Retirement", "Monthly Net Pension (Post-Retirement)"):
            ws_sum[f"A{r_idx}"].font = bold_font
            ws_sum[f"B{r_idx}"].font = bold_font

    ws_sum.column_dimensions["A"].width = 40
    ws_sum.column_dimensions["B"].width = 22

    # 2. GP Fund Yearly Audit Sheet
    ws_yr = wb.create_sheet("GP Fund Yearly Audit")
    yr_headers = [
        "Fiscal Year",
        "Months",
        "BPS",
        "Opening Balance",
        "Subscriptions",
        "Recoveries",
        "Advances",
        "Profit Rate (%)",
        "Profit Earned",
        "Expected Closing",
        "AG Sindh Reported",
        "Audit Variance (Exp - AG)",
        "Audit Status",
    ]
    ws_yr.append(yr_headers)
    for col_idx in range(1, len(yr_headers) + 1):
        cell = ws_yr.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center")

    for row in result["gp_fund"]["yearly_summary"]:
        ws_yr.append(
            [
                row["fiscal_year"],
                row["months_count"],
                row["bps_end"],
                row["opening_balance"],
                row["subscriptions"],
                row["recoveries"],
                row["advances"],
                row["profit_rate_pct"],
                row["profit_earned"],
                row["closing_balance"],
                row["ag_reported_closing"],
                row["audit_variance"],
                row["audit_status"],
            ]
        )
        r_idx = ws_yr.max_row
        for c_idx in (4, 5, 6, 7, 9, 10, 11, 12):
            ws_yr.cell(row=r_idx, column=c_idx).number_format = currency_fmt
        if row["audit_status"] == "AUDIT_FLAG":
            ws_yr.cell(row=r_idx, column=13).fill = flag_fill
        elif row["audit_status"] == "MATCH":
            ws_yr.cell(row=r_idx, column=13).fill = match_fill

    for col_letter in ("A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M"):
        ws_yr.column_dimensions[col_letter].width = 16

    # 3. GP Fund Monthly Ledger
    ws_mo = wb.create_sheet("GP Fund Monthly Ledger")
    mo_headers = [
        "Month",
        "Fiscal Year",
        "BPS",
        "Subscription",
        "Source",
        "Recovery",
        "Advance",
        "Closing Balance (Pre-Profit)",
    ]
    ws_mo.append(mo_headers)
    for col_idx in range(1, len(mo_headers) + 1):
        cell = ws_mo.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    for m in result["gp_fund"]["monthly_ledger"]:
        ws_mo.append(
            [
                m["ym"],
                m["fiscal_year"],
                m["bps"],
                m["subscription"],
                m["subscription_source"],
                m["recovery"],
                m["advance"],
                m["closing_balance_pre_profit"],
            ]
        )
        r_idx = ws_mo.max_row
        for c_idx in (4, 6, 7, 8):
            ws_mo.cell(row=r_idx, column=c_idx).number_format = currency_fmt

    for col_letter, width in (("A", 12), ("B", 12), ("C", 8), ("D", 14), ("E", 34), ("F", 14), ("G", 14), ("H", 24)):
        ws_mo.column_dimensions[col_letter].width = width

    # 4. Leave Account Sheet
    ws_lv = wb.create_sheet("Leave Account (LFP)")
    lv_headers = [
        "From",
        "To",
        "Duty Type",
        "Duty Months",
        "EOL Months",
        "Earned Days",
        "Debited Days",
        "Net Days",
        "Note",
    ]
    ws_lv.append(lv_headers)
    for col_idx in range(1, len(lv_headers) + 1):
        cell = ws_lv.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    for p in result["leave"]["periods_breakdown"]:
        ws_lv.append(
            [
                p["from_ym"],
                p["to_ym"],
                p["duty_type"],
                p["duty_months"],
                p["eol_months"],
                p["earned_days"],
                p["debited_days"],
                p["net_days"],
                p["note"],
            ]
        )

    # 5. Basic Pay Projection Sheet
    ws_pay = wb.create_sheet("Basic Pay Projection")
    pay_headers = ["Month", "BPS", "Stage", "Basic Pay (PKR)", "Monthly Change", "Event"]
    ws_pay.append(pay_headers)
    for col_idx in range(1, len(pay_headers) + 1):
        cell = ws_pay.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    for m in result["pay_projection"]["monthly_pay_series"]:
        stage_str = (
            f"{m['stage']}/{m['max_stages']}"
            if "stage" in m and "max_stages" in m
            else ""
        )
        ws_pay.append(
            [m["ym"], m["bps"], stage_str, m["basic_pay"], m.get("delta", 0), m.get("event", "")]
        )
        r_idx = ws_pay.max_row
        ws_pay.cell(row=r_idx, column=4).number_format = currency_fmt
        ws_pay.cell(row=r_idx, column=5).number_format = currency_fmt

    for col_letter, width in (("A", 12), ("B", 8), ("C", 10), ("D", 18), ("E", 16), ("F", 42)):
        ws_pay.column_dimensions[col_letter].width = width

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()
