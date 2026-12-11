from __future__ import annotations

from fastapi.testclient import TestClient

from app.engine.orchestrator import compare_across_jurisdictions, evaluate_with_scenarios, get_starter_presets
from app.engine.slip_parser import parse_slip_text
from app.main import app
from app.rules_loader import list_jurisdictions, load_all_rules, load_rules_for_jurisdiction

client = TestClient(app)


def test_list_all_5_jurisdictions_endpoint():
    resp = client.get("/api/jurisdictions")
    assert resp.status_code == 200
    ids = [j["id"] for j in resp.json()]
    assert ids == ["sindh", "federal", "punjab", "kp", "balochistan"]


def test_federal_24m_avg_and_25pct_commutation_cap():
    profile = get_starter_presets()[0]
    profile.jurisdiction = "federal"
    rules = load_rules_for_jurisdiction("federal")
    res = evaluate_with_scenarios(profile, rules)
    pg = res["pension_and_grants"]
    assert pg["jurisdiction"] == "federal"
    assert pg["commutation_percentage"] == 25.0
    assert "24-Month" in pg["pay_basis"]
    assert pg["spouse_family_pension_years_cap"] == 10
    adv_ids = {a["rule_id"] for a in res["advisories"]}
    assert "FED-PEN-24M-01" in adv_ids
    assert "FED-FAM-10Y-01" in adv_ids


def test_punjab_initial_pay_lpr_and_36m_avg_and_no_spa():
    profile = get_starter_presets()[0]
    profile.jurisdiction = "punjab"
    profile.assumptions.expected_bps20_promotion_ym = "2028-01"
    rules = load_rules_for_jurisdiction("punjab")
    res = evaluate_with_scenarios(profile, rules)
    pg = res["pension_and_grants"]
    lv = res["leave"]
    assert pg["jurisdiction"] == "punjab"
    assert "36-Month" in pg["pay_basis"]
    assert pg["senior_post_allowance_included"] == 0
    assert "Initial Pay" in lv["encashment_pay_basis_label"]
    adv_ids = {a["rule_id"] for a in res["advisories"]}
    assert "PUN-LPR-INIT-01" in adv_ids
    assert "PUN-PEN-36M-01" in adv_ids


def test_kp_and_balochistan_group_insurance_maturity_defaults():
    for j_id, expected_rule in (("kp", "KP-RBDC-01"), ("balochistan", "BAL-GI-ACT-01")):
        profile = get_starter_presets()[0]
        profile.jurisdiction = j_id
        profile.assumptions.include_group_insurance_refund = False
        rules = load_rules_for_jurisdiction(j_id)
        res = evaluate_with_scenarios(profile, rules)
        assert res["summary"]["group_insurance"] > 0
        adv_ids = {a["rule_id"] for a in res["advisories"]}
        assert expected_rule in adv_ids


def test_compare_across_all_5_jurisdictions_endpoint():
    profile = get_starter_presets()[0]
    resp = client.post("/api/compare-jurisdictions", json=profile.model_dump())
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["comparisons"]) == 5
    by_j = {c["jurisdiction"]: c for c in body["comparisons"]}
    # Federal caps commutation at 25% vs Sindh 35%
    assert by_j["federal"]["commutation_percentage"] == 25.0
    assert by_j["sindh"]["commutation_percentage"] == 35.0
    # Punjab LPR on initial scale pay is lower than Sindh running pay
    assert by_j["punjab"]["leave_encashment"] < by_j["sindh"]["leave_encashment"]
    # Balochistan & KP include Group Insurance maturity payout by default
    assert by_j["balochistan"]["group_insurance"] > 0
    assert by_j["kp"]["group_insurance"] > 0


def test_sap_slip_auto_detects_all_5_jurisdictions():
    pay_scales = load_all_rules()["pay_scales"]
    cases = [
        ("Accountant General Pakistan Revenues (AGPR) Islamabad\nMonthly Salary Statement", "federal"),
        ("Government of the Punjab\nAccountant General Punjab, Lahore", "punjab"),
        ("Government of Khyber Pakhtunkhwa\nMonthly Salary Statement", "kp"),
        ("Government of Balochistan\nMonthly Salary Statement", "balochistan"),
        ("Government of Sindh\nAccountant General Sind, Karachi", "sindh"),
    ]
    for text, expected_j in cases:
        parsed = parse_slip_text(text, pay_scales)
        assert parsed.jurisdiction == expected_j
