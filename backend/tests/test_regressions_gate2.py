from __future__ import annotations

from fastapi.testclient import TestClient

from app.engine.orchestrator import evaluate_with_scenarios
from app.engine.pension import compute_age_at_retirement
from app.engine.slip_parser import parse_slip_text
from app.main import app
from app.models import EmployeeProfile
from app.rules_loader import load_all_rules

client = TestClient(app)


def test_superannuation_dob_days_29_30_31_no_early_penalty():
    """
    Regression: Employees born on the 29th (including Feb 29 leap day), 30th, or 31st
    retiring at full 60-year superannuation (DOB + 60y) must have completed_age == 60
    and early_retirement_penalty_pct == 0.0 (previously penalized 2% due to hardcoded day 28).
    """
    rules = load_all_rules()
    for dob, ret_ym in [
        ("1968-02-29", "2028-02"),
        ("1967-03-31", "2027-03"),
        ("1967-05-30", "2027-05"),
    ]:
        completed_age, age_nb = compute_age_at_retirement(dob, ret_ym)
        assert completed_age == 60, f"Expected completed_age=60 for DOB={dob}, ret={ret_ym}, got {completed_age}"
        assert age_nb == 60

        profile = EmployeeProfile(
            id=f"reg-dob-{dob}",
            name="Synthetic Superannuation Officer",
            date_of_birth=dob,
            joining_ym="1997-06",
            retirement_ym=ret_ym,
            current_bps=18,
            current_basic_pay=129770,
            current_pay_as_of_ym=ret_ym,
        )
        res = evaluate_with_scenarios(profile, rules)
        assert res["pension_and_grants"]["early_retirement_penalty_pct"] == 0.0


def test_export_endpoints_handle_non_latin1_profile_id():
    """
    Regression: Non-ASCII Unicode alphanumeric characters in profile.id (e.g. 'officer-üğअ中')
    must be sanitized to ASCII-safe characters for HTTP Content-Disposition headers
    instead of triggering UnicodeEncodeError -> HTTP 400.
    """
    profile = EmployeeProfile(
        id="officer-üğअ中",
        name="Synthetic Unicode ID Officer",
        date_of_birth="1970-05-15",
        joining_ym="2010-07",
        retirement_ym="2030-05",
        current_bps=18,
        current_basic_pay=129770,
    )
    letter_resp = client.post("/api/export/reconciliation-letter", json=profile.model_dump())
    assert letter_resp.status_code == 200
    assert letter_resp.headers["content-disposition"].isascii()

    excel_resp = client.post("/api/export/excel", json=profile.model_dump())
    assert excel_resp.status_code == 200
    assert excel_resp.headers["content-disposition"].isascii()


def test_slip_parser_preserves_name_with_extra_spaces_before_next_column():
    """
    Regression: Multi-column SAP lines with extra horizontal spaces inside an employee's
    name must not truncate the name prematurely before the next column label.
    """
    rules = load_all_rules()
    slip_text = """
    ACCOUNTANT GENERAL SINDH - SAP SALARY STATEMENT (APPM 4.6.12.9)
    Pay  Period :   Feb   2026
    Name  :   Synthetic   Leap   Officer     Pers.  No. :  99887766
    Date  of  Birth :   29.02.1968     BPS :  01
    Basic  Pay :   Rs.  13,550.00
    """
    parsed = parse_slip_text(slip_text, rules["pay_scales"])
    assert parsed.name == "Synthetic Leap Officer"
    assert parsed.personnel_number == "99887766"
    assert parsed.date_of_birth == "1968-02-29"
    assert parsed.retirement_ym == "2028-02"
