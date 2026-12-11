from __future__ import annotations

from app.engine.notification_parser import parse_notification_text


def test_parse_gp_fund_markup_notification_text():
    sample = (
        "GOVERNMENT OF SINDH FINANCE DEPARTMENT\n"
        "No. FD(SR-III)3-2029/27\n"
        "Subject: RATE OF MARK-UP ON GENERAL PROVIDENT (G.P.) FUND FOR FINANCIAL YEAR 2026-27.\n"
        "The Government of Sindh is pleased to notify the G.P. Fund mark-up rate at 11.75% per annum."
    )
    res = parse_notification_text(sample)
    assert res["detected_type"] == "gp_profit_rate"
    assert res["confidence"] == "high"
    assert res["proposed_update"]["fiscal_year"] == "2026-27"
    assert res["proposed_update"]["profit_rate_pct"] == 11.75
    assert "FD(SR-III)3-2029/27" in res["notification_ref"]


def test_parse_adhoc_relief_allowance_notification_text():
    sample = (
        "GOVERNMENT OF SINDH FINANCE DEPARTMENT\n"
        "No. FD(SR-I)08(01)/2027-28\n"
        "Subject: GRANT OF AD-HOC RELIEF ALLOWANCE-2027 @ 10% TO CIVIL SERVANTS.\n"
        "Effective from 1st July, 2027, an Ad-hoc Relief Allowance-2027 at 10% of running basic pay."
    )
    res = parse_notification_text(sample)
    assert res["detected_type"] == "adhoc_allowance"
    assert res["confidence"] == "high"
    assert res["proposed_update"]["ara_code"] == "ARA-2027"
    assert res["proposed_update"]["ara_percentage"] == 10.0
    assert res["diff_preview"]["target_file"] == "data/sindh_rules/adhoc_allowances.json"


def test_parse_group_insurance_policy_notification_text():
    sample = (
        "GOVERNMENT OF SINDH FINANCE DEPARTMENT\n"
        "No. FD(SR-II)12-44/2027\n"
        "Subject: PAYMENT OF GROUP INSURANCE SUM ASSURED UPON RETIREMENT / SUPERANNUATION.\n"
    )
    res = parse_notification_text(sample)
    assert res["detected_type"] == "policy_flag"
    assert res["proposed_update"]["group_insurance_retirement_refund_enabled"] is True
