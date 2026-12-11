from __future__ import annotations

import json
import random

from fastapi.testclient import TestClient

import app.engine.orchestrator as orch
from app.engine.calibration import calibrate_vasicek_ar1
from app.engine.gp_fund import reconstruct_gp_fund
from app.engine.leave import calculate_leave_account
from app.engine.monte_carlo import SimulationConfig, run_monte_carlo
from app.engine.orchestrator import evaluate_with_scenarios, get_demo_presets
from app.engine.pension import calculate_pension_and_grants, project_basic_pay_series
from app.main import app
from app.models import (
    AgSindhSlip,
    BpsPeriod,
    EmployeeProfile,
    GpFundAdvance,
    LeaveServicePeriod,
    ProjectionAssumptions,
    SubscriptionOverride,
)
from app.rules_loader import load_all_rules

client = TestClient(app)


def test_gp_fund_exact_annual_formula():
    """
    Verify exact Pakistan / AG Sindh formula:
    12 months of Rs. 10,000 subscription in FY 2022-23 at 12.00% rate:
    Monthly closing balances: 10k, 20k, ..., 120k -> sum = 780,000
    Annual profit = (780,000 * 12) / 1200 = 7,800
    Closing balance = 120,000 + 7,800 = 127,800
    """
    rules = load_all_rules()
    profile = EmployeeProfile(
        id="test-gp",
        name="Test Officer",
        date_of_birth="1965-06-30",
        joining_ym="2022-07",
        retirement_ym="2023-06",
        current_bps=19,
        current_basic_pay=150000,
        subscription_overrides=[
            SubscriptionOverride(from_ym="2022-07", to_ym="2023-06", monthly_amount=10000)
        ],
        profit_rate_overrides={"2022-23": 12.0},
        ag_sindh_slips=[
            AgSindhSlip(fiscal_year="2022-23", reported_closing_balance=120000)
        ],
    )
    res = reconstruct_gp_fund(profile, rules)
    assert res["total_subscriptions"] == 120000
    assert res["total_profit_earned"] == 7800
    assert res["final_balance"] == 127800
    assert res["latest_ag_audit_variance"] == 7800
    assert res["audit_findings"][0]["status"] == "AUDIT_FLAG"


def test_gp_fund_refundable_and_non_refundable_advances():
    rules = load_all_rules()
    profile = EmployeeProfile(
        id="test-adv",
        name="Test Advance",
        date_of_birth="1970-01-01",
        joining_ym="2021-07",
        retirement_ym="2023-06",
        current_bps=19,
        current_basic_pay=150000,
        interest_free_gp_fund=True,
        subscription_overrides=[
            SubscriptionOverride(from_ym="2021-07", to_ym="2023-06", monthly_amount=10000)
        ],
        gp_advances=[
            GpFundAdvance(
                id="a1",
                date_ym="2022-01",
                amount=30000,
                advance_type="refundable",
                recovery_start_ym="2022-02",
                recovery_installments=6,
                recovery_monthly=5000,
            ),
            GpFundAdvance(
                id="a2",
                date_ym="2023-01",
                amount=50000,
                advance_type="non_refundable",
            ),
        ],
    )
    res = reconstruct_gp_fund(profile, rules)
    # 24 months * 10,000 = 240,000; -30k + 30k recovered - 50k non-refundable = 190,000
    assert res["total_profit_earned"] == 0
    assert res["final_balance"] == 190000


def test_sindh_leave_rules_vacation_vs_non_vacation():
    rules = load_all_rules()["pension_and_grants"]
    profile = EmployeeProfile(
        id="test-leave",
        name="College Faculty",
        date_of_birth="1969-09-15",
        joining_ym="1999-07",
        retirement_ym="2029-06",
        current_bps=19,
        current_basic_pay=180000,
        leave_periods=[
            # 25 years (300 months) full vacation -> 300 days earned, 40 days LFP taken -> 260 net
            LeaveServicePeriod(
                id="p1",
                from_ym="1999-07",
                to_ym="2024-06",
                duty_type="vacation_full",
                lfp_taken_days=40,
            ),
            # 5 years (60 months) non-vacation (Principal) -> 240 days earned
            LeaveServicePeriod(
                id="p2",
                from_ym="2024-07",
                to_ym="2029-06",
                duty_type="non_vacation",
                lfp_taken_days=0,
            ),
        ],
        assumptions=ProjectionAssumptions(lpr_option="encash"),
    )
    res = calculate_leave_account(profile, final_basic_pay=180000, rules=rules)
    assert res["total_earned_days"] == 540.0
    assert res["total_debited_days"] == 40.0
    assert res["net_lfp_balance_days"] == 500.0
    assert res["eligible_days_capped_365"] == 365.0
    # 180,000 / 30 * 365 = 2,190,000
    assert res["actual_encashment_amount"] == 2190000


def test_pension_and_commutation_at_age_60():
    rules = load_all_rules()
    profile = EmployeeProfile(
        id="test-pen",
        name="Senior Associate Prof",
        date_of_birth="1969-09-15",
        joining_ym="1999-09",
        retirement_ym="2029-09",
        current_bps=19,
        current_basic_pay=200000,
        current_pay_as_of_ym="2029-09",
        assumptions=ProjectionAssumptions(commutation_percentage=35.0),
    )
    pay_proj = project_basic_pay_series(profile, rules)
    res = calculate_pension_and_grants(profile, pay_proj, total_eol_months=0, rules=rules)
    # Gross = 200,000 * 30 * 7 / 300 = 140,000
    assert res["gross_monthly_pension"] == 140000
    # Commuted 35% = 49,000/mo -> * 12 * 12.3719 = 7,274,677
    assert res["commuted_monthly_portion"] == 49000
    assert res["commutation_lump_sum"] == 7274677
    # Net base 65% = 91,000
    assert res["net_monthly_pension_base"] == 91000
    assert res["benevolent_farewell_grant"] == 200000
    assert res["group_insurance_payout"] == 0


def test_api_endpoints_and_presets(monkeypatch, tmp_path):
    monkeypatch.setattr(orch, "LOCAL_PROFILES_PATH", tmp_path / "missing_local_profiles.json")
    health = client.get("/api/health")
    assert health.status_code == 200

    presets = client.get("/api/presets")
    assert presets.status_code == 200
    data = presets.json()
    assert len(data) == 2
    assert [item["id"] for item in data] == ["demo-officer-a-bps19", "demo-officer-b-bps17"]

    calc = client.post("/api/calculate", json=data[0])
    assert calc.status_code == 200
    body = calc.json()
    assert body["summary"]["net_cash_at_retirement"] > 0
    assert "scenarios" in body

    xlsx = client.post("/api/export/excel", json=data[0])
    assert xlsx.status_code == 200
    assert (
        xlsx.headers["content-type"]
        == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    assert len(xlsx.content) > 2000


def test_bps16_starting_grade_supported():
    rules = load_all_rules()
    profile = EmployeeProfile(
        id="test-bps16",
        name="Starting BPS-16 Officer",
        date_of_birth="1970-01-01",
        joining_ym="2022-07",
        retirement_ym="2026-12",
        current_bps=16,
        current_basic_pay=33720,
        current_pay_as_of_ym="2026-07",
        bps_history=[BpsPeriod(effective_from="2022-07", bps=16, designation="Starting Role")],
    )
    res = evaluate_with_scenarios(profile, rules)
    # 2022-07 uses BPS-16 slab Rs. 5,010; 2026-10 uses RBPS-2026 BPS-16 slab Rs. 5,962
    first_mo = res["gp_fund"]["monthly_ledger"][0]
    last_mo = res["gp_fund"]["monthly_ledger"][-1]
    assert first_mo["bps"] == 16
    assert first_mo["subscription"] == 5010
    assert last_mo["subscription"] == 5962
    # Dec 2026 increment adds Rs. 2,720 to Rs. 33,720 -> Rs. 36,440
    assert res["pay_projection"]["final_basic_pay"] == 36440


def test_bps20_allowances_and_annual_adhoc_growth():
    rules = load_all_rules()
    profile = EmployeeProfile(
        id="test-bps20-adhoc",
        name="BPS-20 Promotee",
        date_of_birth="1972-10-21",
        joining_ym="1997-03",
        retirement_ym="2028-10",
        current_bps=19,
        current_basic_pay=200000,
        current_pay_as_of_ym="2026-12",
        assumptions=ProjectionAssumptions(
            expected_bps20_promotion_ym="2028-01",
            annual_adhoc_pay_increase_pct=10.0,
            bps20_orderly_allowance_monthly=14000,
        ),
    )
    res = evaluate_with_scenarios(profile, rules)
    pg = res["pension_and_grants"]
    assert res["pay_projection"]["final_bps"] == 20
    # Two July 10% compounding steps (Jul 2027, Jul 2028) + Dec 2027 inc + BPS-20 fixation > 250k
    assert res["pay_projection"]["final_basic_pay"] > 250000
    assert pg["senior_post_allowance_included"] == 1100
    assert pg["monthly_orderly_allowance"] == 14000
    assert res["leave"]["encashment_base_monthly"] == res["pay_projection"]["final_basic_pay"] + 1100


def test_exact_ara_based_rbps_merger():
    rules = load_all_rules()
    profile = EmployeeProfile(
        id="test-ara-merger",
        name="ARA Merger Test",
        date_of_birth="1972-10-21",
        joining_ym="1997-03",
        retirement_ym="2030-08",
        current_bps=19,
        current_basic_pay=214510,
        current_pay_as_of_ym="2030-06",
        ara_2023_frozen=45378,
        ara_2024_frozen=36267,
        assumptions=ProjectionAssumptions(
            rbps_merger_year=2030,
            merge_ara_2023=True,
            merge_ara_2024=True,
            merge_ara_2026=True,
            merge_future_ara_pct=0.0,
        ),
    )
    res = evaluate_with_scenarios(profile, rules)
    # 214,510 + 45,378 + 36,267 + (0.07 * 214,510 = 15,015.7) = 311,171
    assert res["pay_projection"]["final_basic_pay"] == 311171
    jul_row = [r for r in res["pay_projection"]["monthly_pay_series"] if r["ym"] == "2030-07"][0]
    assert "RBPS-2030 Merger" in jul_row["event"]
    assert "ARA-23 + ARA-24 + ARA-26 7%" in jul_row["event"]


def test_early_voluntary_retirement_comparison():
    rules = load_all_rules()
    synthetic_officer = EmployeeProfile(
        id="synthetic-early-ret",
        name="Synthetic Senior Officer",
        date_of_birth="1972-10-01",
        joining_ym="1997-07",
        retirement_ym="2032-10",
        current_bps=19,
        current_basic_pay=214510,
        current_pay_as_of_ym="2026-12",
        assumptions=ProjectionAssumptions(
            early_retirement_ym="2029-10",  # 3 years early -> Age 57 -> 6% penalty
        ),
    )
    res = evaluate_with_scenarios(synthetic_officer, rules)
    assert res["is_early_retirement"] is True
    assert res["retirement_ym"] == "2029-10"
    cmp = res["early_retirement_comparison"]
    assert cmp is not None
    assert cmp["early_penalty_pct"] == 6.0
    assert cmp["voluntary_eligible"] is True
    assert cmp["net_cash_diff"] < 0
    assert cmp["monthly_pension_diff"] < 0


def test_monte_carlo_1000_simulations_endpoint():
    demos = get_demo_presets()
    resp = client.post(
        "/api/simulate",
        json={
            "profile": demos[1].model_dump(),
            "config": {"n_simulations": 1000, "seed": 42},
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["n_simulations"] == 1000
    nc = body["net_cash"]
    assert nc["min"] <= nc["p10"] <= nc["p50"] <= nc["p90"] <= nc["max"]
    assert sum(b["count"] for b in nc["histogram"]) == 1000
    assert len(body["convergence"]) >= 10
    assert len(body["sensitivity"]) == 5


def test_symbolic_reasoner_and_kb_endpoint():
    kb_resp = client.get("/api/kb")
    assert kb_resp.status_code == 200
    kb = kb_resp.json()
    assert len(kb["rules"]) >= 10

    demos = get_demo_presets()
    rules = load_all_rules()

    # Demo Officer A triggers GPF audit flag, Dec 1 Pay Fixation Option (promoted Oct 2026), and Leave < 365d
    officer_a_res = evaluate_with_scenarios(demos[0], rules)
    officer_a_ids = {a["rule_id"] for a in officer_a_res["advisories"]}
    assert "SINDH-GPF-AUDIT-01" in officer_a_ids
    assert "SINDH-PAY-OPT-01" in officer_a_ids
    assert "SINDH-LEAVE-VAC-01" in officer_a_ids

    # Demo Officer B triggers GPF audit flag and BPS-17 Max Stage Ceiling
    officer_b_res = evaluate_with_scenarios(demos[1], rules)
    officer_b_ids = {a["rule_id"] for a in officer_b_res["advisories"]}
    assert "SINDH-GPF-AUDIT-01" in officer_b_ids
    assert "SINDH-PAY-CEIL-01" in officer_b_ids


def test_phase1a_pay_scales_and_rules_cover_bps_1_to_22():
    rules = load_all_rules()
    expected_grades = [str(g) for g in range(1, 23)]

    for chart_name in ("RBPS-2022", "RBPS-2026"):
        scales = rules["pay_scales"]["charts"][chart_name]["scales"]
        assert sorted(scales.keys(), key=int) == expected_grades
        for grade in expected_grades:
            row = scales[grade]
            assert row["initial"] + row["stages"] * row["increment"] == row["max"]

    rbps26 = rules["pay_scales"]["charts"]["RBPS-2026"]["scales"]
    revisions = rules["gp_fund_subscriptions"]["revisions"]
    assert len(revisions) > 0
    for rev in revisions:
        assert sorted(rev["monthly_by_bps"].keys(), key=int) == expected_grades

    rev_2026 = next(r for r in revisions if r["effective_from"] == "2026-10")
    for grade in expected_grades:
        g_int = int(grade)
        rate = 0.03 if g_int == 1 else (0.05 if g_int <= 11 else 0.08)
        mean_basic = (rbps26[grade]["initial"] + rbps26[grade]["max"]) / 2
        expected_sub = round(rate * mean_basic)
        assert rev_2026["monthly_by_bps"][grade] == expected_sub

    gi_table = rules["pension_and_grants"]["grants"]["group_insurance_sum_assured_by_bps"]
    assert sorted(gi_table.keys(), key=int) == expected_grades
    assert gi_table["1"] == 150000
    assert gi_table["22"] == 1500000


def test_phase1a_bps1_bps5_bps12_bps22_end_to_end():
    rules = load_all_rules()

    cases = [
        # (bps, basic_pay, expected_2026_sub, expected_med_ratio, include_gi, expected_gi)
        (1, 30000, 722, 0.25, True, 150000),
        (5, 30000, 1590, 0.25, False, 0),
        (12, 60000, 3964, 0.25, False, 0),
        (22, 200000, 17601, 0.20, True, 1500000),
    ]

    for bps, basic_pay, expected_sub, expected_med_ratio, include_gi, expected_gi in cases:
        profile = EmployeeProfile(
            id=f"synthetic-bps-{bps}",
            name=f"Synthetic Officer BPS-{bps}",
            date_of_birth="1967-10-01",
            joining_ym="1997-10",
            retirement_ym="2027-09",
            current_bps=bps,
            current_basic_pay=basic_pay,
            current_pay_as_of_ym="2027-09",
            assumptions=ProjectionAssumptions(
                commutation_percentage=0.0,
                include_group_insurance_refund=include_gi,
            ),
        )
        res = evaluate_with_scenarios(profile, rules)
        assert res["gp_fund"]["monthly_ledger"][-1]["bps"] == bps
        assert res["gp_fund"]["monthly_ledger"][-1]["subscription"] == expected_sub

        pg = res["pension_and_grants"]
        assert pg["net_monthly_pension_base"] == pg["gross_monthly_pension"]
        expected_med = round(pg["net_monthly_pension_base"] * expected_med_ratio)
        assert pg["monthly_medical_allowance"] == expected_med
        assert pg["group_insurance_payout"] == expected_gi

        api_resp = client.post("/api/calculate", json=profile.model_dump())
        assert api_resp.status_code == 200
        api_body = api_resp.json()
        assert api_body["pension_and_grants"]["monthly_medical_allowance"] == expected_med
        assert api_body["pension_and_grants"]["group_insurance_payout"] == expected_gi


def test_phase1a_department_type_default_leave_accrual():
    rules = load_all_rules()["pension_and_grants"]

    non_vac_profile = EmployeeProfile(
        id="synthetic-non-vac",
        name="Synthetic Admin Officer",
        department_type="non_vacation",
        date_of_birth="1975-01-01",
        joining_ym="2025-07",
        retirement_ym="2026-06",
        current_bps=12,
        current_basic_pay=50000,
    )
    non_vac_res = calculate_leave_account(non_vac_profile, final_basic_pay=50000, rules=rules)
    assert non_vac_res["total_earned_days"] == 48.0
    assert non_vac_res["periods_breakdown"][0]["duty_type"] == "non_vacation"

    vac_profile = EmployeeProfile(
        id="synthetic-vac",
        name="Synthetic Vacation Faculty",
        department_type="vacation",
        date_of_birth="1975-01-01",
        joining_ym="2025-07",
        retirement_ym="2026-06",
        current_bps=17,
        current_basic_pay=80000,
    )
    vac_res = calculate_leave_account(vac_profile, final_basic_pay=80000, rules=rules)
    assert vac_res["total_earned_days"] == 12.0
    assert vac_res["periods_breakdown"][0]["duty_type"] == "vacation_full"


def test_phase1b_demo_presets_are_anonymized():
    rules = load_all_rules()
    demos = get_demo_presets()
    assert len(demos) == 2
    assert [p.id for p in demos] == ["demo-officer-a-bps19", "demo-officer-b-bps17"]

    for profile in demos:
        assert profile.id.startswith("demo-")
        assert "Demo Officer" in profile.name
        res = evaluate_with_scenarios(profile, rules)
        assert res["summary"]["net_cash_at_retirement"] > 0


def test_phase1b_local_profile_loader_and_fallback(monkeypatch, tmp_path):
    # 1. Missing file falls back to demo presets
    missing_path = tmp_path / "nonexistent_local_profiles.json"
    monkeypatch.setattr(orch, "LOCAL_PROFILES_PATH", missing_path)
    loaded_missing = orch.get_starter_presets()
    assert [p.id for p in loaded_missing] == ["demo-officer-a-bps19", "demo-officer-b-bps17"]

    resp_missing = client.get("/api/presets")
    assert resp_missing.status_code == 200
    assert [p["id"] for p in resp_missing.json()] == ["demo-officer-a-bps19", "demo-officer-b-bps17"]

    # 2. Invalid JSON falls back safely to demo presets
    invalid_path = tmp_path / "invalid_local_profiles.json"
    invalid_path.write_text("{not valid json", encoding="utf-8")
    monkeypatch.setattr(orch, "LOCAL_PROFILES_PATH", invalid_path)
    loaded_invalid = orch.get_starter_presets()
    assert [p.id for p in loaded_invalid] == ["demo-officer-a-bps19", "demo-officer-b-bps17"]

    # 3. Valid synthetic local JSON is loaded cleanly
    valid_path = tmp_path / "valid_local_profiles.json"
    synthetic_local = EmployeeProfile(
        id="synthetic-local-1",
        name="Synthetic Local Officer",
        department_type="non_vacation",
        date_of_birth="1974-05-20",
        joining_ym="2000-07",
        retirement_ym="2034-05",
        current_bps=18,
        current_basic_pay=129770,
    )
    valid_path.write_text(json.dumps([synthetic_local.model_dump()]), encoding="utf-8")
    monkeypatch.setattr(orch, "LOCAL_PROFILES_PATH", valid_path)
    loaded_valid = orch.get_starter_presets()
    assert len(loaded_valid) == 1
    assert loaded_valid[0].id == "synthetic-local-1"

    resp_valid = client.get("/api/presets")
    assert resp_valid.status_code == 200
    assert [p["id"] for p in resp_valid.json()] == ["synthetic-local-1"]


def test_phase2b_symbolic_kb_contains_25_plus_rules():
    resp = client.get("/api/kb")
    assert resp.status_code == 200
    kb = resp.json()
    rules = kb["rules"]
    assert len(rules) >= 25

    rule_ids = {r["id"] for r in rules}
    original_11 = {
        "SINDH-GPF-AUDIT-01",
        "SINDH-GPF-CUTOFF-01",
        "SINDH-PAY-OPT-01",
        "SINDH-PAY-CEIL-01",
        "SINDH-LEAVE-VAC-01",
        "SINDH-PEN-EARLY-01",
        "SINDH-PEN-DC-2025",
        "SINDH-PEN-BPS20-01",
        "SINDH-ALLW-DIS-01",
        "SINDH-GI-001",
        "SINDH-RBPS-ARA-01",
    }
    new_6 = {
        "SINDH-SVC-REG-01",
        "SINDH-PEN-REST-01",
        "SINDH-PEN-FAM-01",
        "SINDH-TAX-01",
        "SINDH-GPF-MULT-01",
        "SINDH-LEAVE-OPT-01",
    }
    assert original_11.issubset(rule_ids)
    assert new_6.issubset(rule_ids)


def test_phase2b_new_symbolic_rules_positive_and_negative_triggers():
    rules = load_all_rules()

    # Positive baseline triggering all 6 new rules + vacation shortfall
    pos_profile = EmployeeProfile(
        id="synthetic-p2b-pos",
        name="Synthetic Positive Officer",
        department_type="vacation",
        date_of_birth="1967-12-01",
        contract_joining_ym="2005-07",
        joining_ym="2008-07",
        retirement_ym="2027-12",
        current_bps=18,
        current_basic_pay=129770,
        current_pay_as_of_ym="2026-12",
        ag_sindh_slips=[],  # Explicitly test None latest_ag_audit_variance guard
        assumptions=ProjectionAssumptions(
            commutation_percentage=35.0,
            lpr_option="encash",
        ),
    )
    pos_res = evaluate_with_scenarios(pos_profile, rules)
    pos_ids = {a["rule_id"] for a in pos_res["advisories"]}
    assert "SINDH-SVC-REG-01" in pos_ids
    assert "SINDH-PEN-REST-01" in pos_ids
    assert "SINDH-PEN-FAM-01" in pos_ids
    assert "SINDH-TAX-01" in pos_ids
    assert "SINDH-GPF-MULT-01" in pos_ids
    assert "SINDH-LEAVE-OPT-01" in pos_ids
    assert "SINDH-LEAVE-VAC-01" in pos_ids

    # Also verify SINDH-SVC-REG-01 triggers via "contract"/"ad-hoc" designation in bps_history
    adhoc_profile = pos_profile.model_copy(
        update={
            "contract_joining_ym": None,
            "bps_history": [BpsPeriod(effective_from="2008-07", bps=17, designation="Ad-hoc Lecturer")],
        }
    )
    adhoc_ids = {a["rule_id"] for a in evaluate_with_scenarios(adhoc_profile, rules)["advisories"]}
    assert "SINDH-SVC-REG-01" in adhoc_ids

    # Negative profile: none of the 6 new rules nor SINDH-LEAVE-VAC-01 should trigger
    neg_profile = EmployeeProfile(
        id="synthetic-p2b-neg",
        name="Synthetic Negative Officer",
        department_type="non_vacation",
        date_of_birth="1970-06-01",
        contract_joining_ym=None,
        joining_ym="2025-07",  # >= 2025-07 -> no SINDH-PEN-FAM-01; 48 months < 60 -> no SINDH-GPF-MULT-01
        retirement_ym="2029-06",  # 30 months after 2026-12 -> > 18 months -> no SINDH-LEAVE-OPT-01
        current_bps=17,
        current_basic_pay=74690,
        current_pay_as_of_ym="2026-12",
        ag_sindh_slips=[],
        assumptions=ProjectionAssumptions(
            commutation_percentage=0.0,  # -> no SINDH-PEN-REST-01
            pending_recoveries_hba_car=50_000_000,  # forces net_cash_at_retirement == 0 -> no SINDH-TAX-01
        ),
    )
    neg_res = evaluate_with_scenarios(neg_profile, rules)
    neg_ids = {a["rule_id"] for a in neg_res["advisories"]}
    for rule_id in (
        "SINDH-SVC-REG-01",
        "SINDH-PEN-REST-01",
        "SINDH-PEN-FAM-01",
        "SINDH-TAX-01",
        "SINDH-GPF-MULT-01",
        "SINDH-LEAVE-OPT-01",
        "SINDH-LEAVE-VAC-01",
    ):
        assert rule_id not in neg_ids


def test_phase2c_reconciliation_letter_with_slips():
    rules = load_all_rules()
    profile = EmployeeProfile(
        id="synthetic/letter 01",
        name="Synthetic Reconciliation Officer",
        department="Govt Model College, Sindh",
        department_type="vacation",
        date_of_birth="1970-05-15",
        joining_ym="2010-07",
        retirement_ym="2030-05",
        current_bps=18,
        current_basic_pay=129770,
        current_pay_as_of_ym="2026-12",
        personnel_number="10887766",
        gpf_account_no="EDU-887766",
        gpf_section="GPF-IV",
        ddo_code="KQ4321",
        ddo_designation="Principal",
        ag_sindh_slips=[
            AgSindhSlip(
                fiscal_year="2024-25",
                reported_closing_balance=500000,
                note="Missing Dec credit",
            )
        ],
    )
    calc = evaluate_with_scenarios(profile, rules)
    finding = calc["gp_fund"]["audit_findings"][0]
    expected_closing_str = f"Rs. {round(finding['expected_closing_balance']):,}"
    variance_val = round(finding["variance"])
    expected_var_str = f"+Rs. {variance_val:,}" if variance_val > 0 else f"Rs. {variance_val:,}"

    resp = client.post("/api/export/reconciliation-letter", json=profile.model_dump())
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/html")
    assert (
        resp.headers["content-disposition"]
        == 'inline; filename="ag_sindh_reconciliation_synthetic_letter_01.html"'
    )

    body = resp.text
    for token in (
        "10887766",
        "EDU-887766",
        "GPF-IV",
        "KQ4321",
        "Principal",
        "2024-25",
        expected_closing_str,
        "Rs. 500,000",
        expected_var_str,
        "Missing Dec credit",
        "Formal Attachment Checklist",
        "5-Sheet Audit Excel Workbook",
    ):
        assert token in body


def test_phase2c_reconciliation_letter_empty_slips_and_xss_escaping():
    empty_profile = EmployeeProfile(
        id="synthetic-empty-slips",
        name="Synthetic Empty Slips Officer",
        date_of_birth="1972-03-10",
        joining_ym="2015-07",
        retirement_ym="2032-03",
        current_bps=17,
        current_basic_pay=74690,
        ag_sindh_slips=[],
    )
    empty_resp = client.post("/api/export/reconciliation-letter", json=empty_profile.model_dump())
    assert empty_resp.status_code == 200
    assert empty_resp.headers["content-type"].startswith("text/html")
    assert "No AG Sindh slips entered yet" in empty_resp.text

    xss_a = "<script>alert(1)</script>"
    xss_b = '"><img src=x onerror=alert(2)>'
    xss_profile = EmployeeProfile(
        id="synthetic-xss",
        name=f"Officer {xss_a}",
        department=f"Dept {xss_b}",
        date_of_birth="1972-03-10",
        joining_ym="2018-07",
        retirement_ym="2032-03",
        current_bps=17,
        current_basic_pay=74690,
        personnel_number=xss_a,
        gpf_account_no=xss_b,
        gpf_section=xss_a,
        ddo_code=xss_b,
        ag_sindh_slips=[
            AgSindhSlip(
                fiscal_year="2024-25",
                reported_closing_balance=100000,
                note=f"{xss_a}{xss_b}",
            )
        ],
    )
    xss_resp = client.post("/api/export/reconciliation-letter", json=xss_profile.model_dump())
    assert xss_resp.status_code == 200
    html_body = xss_resp.text

    assert xss_a not in html_body
    assert "<img" not in html_body
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in html_body
    assert "&quot;&gt;&lt;img src=x onerror=alert(2)&gt;" in html_body


def test_phase3a_vasicek_ar1_parameter_recovery_and_calibration_endpoint():
    rng = random.Random(123)
    phi_true = 0.65
    mu_true = 12.0
    sigma_true = 0.5
    alpha_true = mu_true * (1.0 - phi_true)

    series = [mu_true]
    for _ in range(499):
        nxt = alpha_true + phi_true * series[-1] + rng.gauss(0.0, sigma_true)
        series.append(nxt)

    recovered = calibrate_vasicek_ar1(series)
    assert recovered["n_observations"] == 500
    assert recovered["n_transitions"] == 499
    assert abs(recovered["phi_hat"] - phi_true) < 0.1
    assert abs(recovered["mu_hat"] - mu_true) < 0.4
    assert abs(recovered["sigma_epsilon"] - sigma_true) < 0.1
    assert recovered["phi_se"] > 0
    assert recovered["mu_se"] > 0
    assert recovered["alpha_se"] > 0
    assert 0.0 < recovered["r_squared"] < 1.0

    resp = client.get("/api/calibration")
    assert resp.status_code == 200
    cal = resp.json()
    assert cal["regime_start_fy"] == "2000-01"
    assert cal["regime_end_fy"] == "2025-26"
    assert cal["n_observations"] == 26
    assert cal["n_transitions"] == 25
    assert cal["excluded_pre_2000_count"] > 0
    assert 0.0 < cal["phi_hat"] < 1.0
    assert 10.0 < cal["mu_hat"] < 15.0
    assert 0.0 < cal["r_squared"] < 1.0
    assert cal["mu_se"] > 0.0


def test_phase3a_sobol_indices_and_calibrated_simulation():
    rules = load_all_rules()
    demo_profile = get_demo_presets()[1]

    payload = {
        "profile": demo_profile.model_dump(),
        "config": {
            "n_simulations": 400,
            "use_calibrated_ar1": True,
            "compute_sobol": True,
            "sobol_samples": 256,
            "seed": 42,
        },
    }
    resp1 = client.post("/api/simulate", json=payload)
    assert resp1.status_code == 200
    body1 = resp1.json()

    assert body1["calibration"] is not None
    assert body1["calibration"]["regime_start_fy"] == "2000-01"

    sobol = body1["sobol_sensitivity"]
    assert len(sobol) == 5
    for item in sobol:
        assert item["total_effect"] >= 0.0
        assert item["total_effect"] >= item["first_order"] - 0.05
        assert item["interaction_effect"] >= 0.0

    sum_first_order = sum(item["first_order"] for item in sobol)
    assert 0.7 <= sum_first_order <= 1.3

    # Deterministic reproducibility for fixed seed
    resp2 = client.post("/api/simulate", json=payload)
    assert resp2.status_code == 200
    body2 = resp2.json()
    assert body2["sobol_sensitivity"] == sobol
    assert body2["net_cash"] == body1["net_cash"]

    # Zero-variance guard: all uncertainty sources disabled
    zero_cfg = SimulationConfig(
        n_simulations=100,
        rbps_merger_prob=0.0,
        gp_rate_volatility=0.0,
        bps20_promotion_prob=0.0,
        use_36_month_avg_prob=0.0,
        group_insurance_prob=0.0,
        compute_sobol=True,
        sobol_samples=64,
        seed=42,
    )
    zero_res = run_monte_carlo(demo_profile, rules, zero_cfg)
    assert len(zero_res["sobol_sensitivity"]) == 5
    for item in zero_res["sobol_sensitivity"]:
        assert item["first_order"] == 0.0
        assert item["total_effect"] == 0.0
        assert item["interaction_effect"] == 0.0
