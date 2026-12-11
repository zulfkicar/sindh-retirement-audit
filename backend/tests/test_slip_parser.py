from __future__ import annotations

from io import BytesIO

from fastapi.testclient import TestClient
from pypdf import PdfWriter

from app.engine.slip_parser import MAX_PDF_BYTES, TRACKED_FIELDS, parse_slip_text
from app.main import app
from app.rules_loader import load_all_rules

client = TestClient(app)


def _build_text_pdf(lines: list[str]) -> bytes:
    """Build a minimal valid single-page PDF 1.4 with Type1 Helvetica text."""
    ops = ["BT", "/F1 10 Tf", "50 750 Td", "14 TL"]
    for idx, line in enumerate(lines):
        safe = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        if idx == 0:
            ops.append(f"({safe}) Tj")
        else:
            ops.append(f"T* ({safe}) Tj")
    ops.append("ET")
    stream_bytes = ("\n".join(ops) + "\n").encode("latin-1")

    objects = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        (
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
        ),
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        (
            f"5 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("latin-1")
            + stream_bytes
            + b"endstream\nendobj\n"
        ),
    ]

    body = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = []
    for obj in objects:
        offsets.append(len(body))
        body.extend(obj)

    xref_pos = len(body)
    xref = [f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("latin-1")]
    for off in offsets:
        xref.append(f"{off:010d} 00000 n \n".encode("latin-1"))
    trailer = (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
        f"startxref\n{xref_pos}\n%%EOF\n"
    ).encode("latin-1")
    body.extend(b"".join(xref))
    body.extend(trailer)
    return bytes(body)


def test_parse_pre_july_2026_rbps2022_slip_text():
    rules = load_all_rules()
    slip_text = """
    ACCOUNTANT GENERAL SINDH - SAP SALARY STATEMENT (APPM 4.6.12.9)
    Salary Statement for the Month of: March 2026
    Name: Synthetic Officer Alpha    Personnel No: 10990011
    DDO Code: KQ1234    Pay Scale: BPS-18
    GPF A/C No: EDU-990011    GPF Section: GPF-III
    Date of Birth: 15.08.1971    Entry into Govt. Service: 01.07.2001
    Basic Pay: Rs. 108,000    GPF Interest: Yes
    GPF Subscription: Rs. 7,960    Provisional GPF Balance: Rs. 1,245,000
    Adhoc Relief All 2023 (30%): 32,400
    Adhoc Relief All 2024 (22%): 23,760
    House Building Advance (HBA) 12/120  8,500  Balance: 240,000
    GPF Refundable Advance 6/24  5,000  Balance: 45,000
    """
    parsed = parse_slip_text(slip_text, rules["pay_scales"])

    assert parsed.template_detected == "AG Sindh SAP APPM 4.6.12.9"
    assert parsed.slip_ym == "2026-03"
    assert parsed.scale_regime == "RBPS-2022"
    assert parsed.name == "Synthetic Officer Alpha"
    assert parsed.personnel_number == "10990011"
    assert parsed.ddo_code == "KQ1234"
    assert parsed.gpf_account_no == "EDU-990011"
    assert parsed.gpf_section == "GPF-III"
    assert parsed.date_of_birth == "1971-08-15"
    assert parsed.joining_ym == "2001-07"
    assert parsed.retirement_ym == "2031-08"
    assert parsed.field_confidence["retirement_ym"] == "inferred"

    # RBPS-2022 BPS-18 stage 12 (108,000) -> RBPS-2026 BPS-18 stage 12 (129,770)
    assert parsed.bps == 18
    assert parsed.pay_stage == 12
    assert parsed.basic_pay_raw == 108000.0
    assert parsed.basic_pay_rbps2026 == 129770.0
    assert parsed.field_confidence["basic_pay_rbps2026"] == "inferred"

    assert parsed.interest_free_gp_fund is False
    assert parsed.gpf_subscription == 7960.0
    assert parsed.gpf_balance_provisional == 1245000.0
    assert parsed.ara_2023_frozen == 32400.0
    assert parsed.ara_2024_frozen == 23760.0

    loans = {loan.label: loan for loan in parsed.active_loans_advances}
    assert set(loans.keys()) == {"HBA", "GPF Advance"}
    assert loans["HBA"].monthly_deduction == 8500.0
    assert loans["HBA"].balance == 240000.0
    assert loans["GPF Advance"].monthly_deduction == 5000.0
    assert loans["GPF Advance"].balance == 45000.0
    assert any("RBPS-2022" in w and "RBPS-2026" in w for w in parsed.warnings)


def test_parse_post_july_2026_rbps2026_and_offstage_fallback():
    rules = load_all_rules()

    exact_text = """
    AG Sindh SAP APPM 4.6.12.9
    Pay Month: October 2026
    Employee Name: Synthetic Officer Beta
    Pay Scale: BPS-17
    Running Basic Pay: 74,690
    GPF Interest: No
    """
    exact = parse_slip_text(exact_text, rules["pay_scales"])
    assert exact.slip_ym == "2026-10"
    assert exact.scale_regime == "RBPS-2026"
    assert exact.bps == 17
    assert exact.pay_stage == 5
    assert exact.basic_pay_raw == 74690.0
    assert exact.basic_pay_rbps2026 == 74690.0
    assert exact.field_confidence["basic_pay_rbps2026"] == "extracted"
    assert exact.interest_free_gp_fund is True

    offstage_text = """
    AG Sindh SAP APPM 4.6.12.9
    Pay Month: November 2026
    Employee Name: Synthetic Officer Gamma
    Pay Scale: BPS-17
    Running Basic Pay: 76,000
    """
    offstage = parse_slip_text(offstage_text, rules["pay_scales"])
    assert offstage.scale_regime == "RBPS-2026"
    assert offstage.pay_stage is None
    assert offstage.basic_pay_raw == 76000.0
    assert offstage.basic_pay_rbps2026 == 76000.0
    assert offstage.field_confidence["basic_pay_rbps2026"] == "inferred"
    assert any("does not match any RBPS-2026 stage" in w for w in offstage.warnings)


def test_parse_slip_endpoint_valid_pdf_and_missing_fields():
    pdf_bytes = _build_text_pdf(
        [
            "ACCOUNTANT GENERAL SINDH - APPM 4.6.12.9",
            "Salary Month: 2026-09",
            "Employee Name: Synthetic Officer Delta",
            "Personnel No: 20440055",
            "DDO Code: HY9876",
            "GPF A/C No: GEN-440055",
            "Date of Birth: 1973-04-20",
            "Pay Scale: BPS-16",
            "Basic Pay: 47320",
            "GPF Subscription: 5962",
        ]
    )
    resp = client.post(
        "/api/parse-slip",
        files={"file": ("synthetic_slip.pdf", pdf_bytes, "application/pdf")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["template_detected"] == "AG Sindh SAP APPM 4.6.12.9"
    assert body["slip_ym"] == "2026-09"
    assert body["name"] == "Synthetic Officer Delta"
    assert body["personnel_number"] == "20440055"
    assert body["ddo_code"] == "HY9876"
    assert body["gpf_account_no"] == "GEN-440055"
    assert body["date_of_birth"] == "1973-04-20"
    assert body["retirement_ym"] == "2033-04"
    assert body["bps"] == 16
    assert body["pay_stage"] == 5
    assert body["basic_pay_rbps2026"] == 47320.0
    assert body["gpf_subscription"] == 5962.0

    conf = body["field_confidence"]
    assert set(conf.keys()) == set(TRACKED_FIELDS)
    assert conf["basic_pay_rbps2026"] == "extracted"
    assert conf["retirement_ym"] == "inferred"
    for missing_field in (
        "joining_ym",
        "gpf_section",
        "gpf_balance_provisional",
        "ara_2023_frozen",
        "ara_2024_frozen",
        "active_loans_advances",
    ):
        assert conf[missing_field] == "missing"


def test_parse_slip_endpoint_blank_scanned_pdf():
    writer = PdfWriter()
    writer.add_blank_page(width=612, height=792)
    buf = BytesIO()
    writer.write(buf)

    resp = client.post(
        "/api/parse-slip",
        files={"file": ("scanned_blank.pdf", buf.getvalue(), "application/pdf")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["template_detected"] == "Scanned / Image-Only PDF"
    assert all(level == "missing" for level in body["field_confidence"].values())
    assert any("manual entry" in w.lower() for w in body["warnings"])


def test_parse_slip_endpoint_rejects_invalid_and_oversized_files():
    # Empty file -> 400
    empty_resp = client.post(
        "/api/parse-slip",
        files={"file": ("empty.pdf", b"", "application/pdf")},
    )
    assert empty_resp.status_code == 400

    # Non-PDF bytes -> 400
    non_pdf_resp = client.post(
        "/api/parse-slip",
        files={"file": ("notes.txt", b"Plain text not a PDF", "text/plain")},
    )
    assert non_pdf_resp.status_code == 400

    # Corrupt PDF -> 400
    corrupt_resp = client.post(
        "/api/parse-slip",
        files={"file": ("corrupt.pdf", b"%PDF-1.4\n%%corrupt-no-xref", "application/pdf")},
    )
    assert corrupt_resp.status_code == 400

    # >10 MB payload -> 400
    oversized = b"%PDF-1.4\n" + (b"0" * (MAX_PDF_BYTES + 1))
    oversized_resp = client.post(
        "/api/parse-slip",
        files={"file": ("huge.pdf", oversized, "application/pdf")},
    )
    assert oversized_resp.status_code == 400
