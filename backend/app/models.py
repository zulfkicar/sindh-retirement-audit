from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator
import re

YM_PATTERN = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _validate_ym(v: str) -> str:
    if not YM_PATTERN.match(v):
        raise ValueError(f"Expected YYYY-MM format, got '{v}'")
    return v


class BpsPeriod(BaseModel):
    effective_from: str = Field(..., description="YYYY-MM when this BPS started")
    bps: int = Field(..., ge=1, le=22)
    designation: str = Field(default="College Faculty")

    @field_validator("effective_from")
    @classmethod
    def check_ym(cls, v: str) -> str:
        return _validate_ym(v)


class SubscriptionOverride(BaseModel):
    from_ym: str
    to_ym: str
    monthly_amount: float = Field(..., ge=0)
    note: str = ""

    @field_validator("from_ym", "to_ym")
    @classmethod
    def check_ym(cls, v: str) -> str:
        return _validate_ym(v)


class GpFundAdvance(BaseModel):
    id: str
    date_ym: str = Field(..., description="YYYY-MM when advance was drawn")
    amount: float = Field(..., gt=0)
    advance_type: Literal["refundable", "non_refundable"]
    recovery_start_ym: Optional[str] = None
    recovery_installments: int = Field(default=0, ge=0)
    recovery_monthly: float = Field(default=0.0, ge=0)
    note: str = ""

    @field_validator("date_ym")
    @classmethod
    def check_date_ym(cls, v: str) -> str:
        return _validate_ym(v)

    @field_validator("recovery_start_ym")
    @classmethod
    def check_rec_ym(cls, v: Optional[str]) -> Optional[str]:
        if v is None or v == "":
            return None
        return _validate_ym(v)


class AgSindhSlip(BaseModel):
    fiscal_year: str = Field(..., description="e.g. '2023-24'")
    reported_closing_balance: float = Field(..., ge=0)
    reported_profit: Optional[float] = Field(default=None, ge=0)
    note: str = ""


class LeaveServicePeriod(BaseModel):
    id: str
    from_ym: str
    to_ym: str
    duty_type: Literal["vacation_full", "vacation_partial", "non_vacation"]
    vacation_days_not_availed: int = Field(default=0, ge=0)
    total_vacation_days: int = Field(default=60, gt=0)
    lfp_taken_days: float = Field(default=0.0, ge=0)
    lhp_taken_days: float = Field(default=0.0, ge=0)
    eol_months: int = Field(default=0, ge=0)
    note: str = ""

    @field_validator("from_ym", "to_ym")
    @classmethod
    def check_ym(cls, v: str) -> str:
        return _validate_ym(v)


class ProjectionAssumptions(BaseModel):
    future_gp_profit_rate: float = Field(default=11.5, ge=0, le=30)
    expected_bps20_promotion_ym: Optional[str] = None
    early_retirement_ym: Optional[str] = Field(
        default=None,
        description="Optional voluntary/early retirement month (YYYY-MM) prior to superannuation",
    )
    annual_adhoc_pay_increase_pct: float = Field(
        default=0.0,
        ge=0,
        le=25,
        description="Optional smoothed annual % growth applied every July 1 (0% = strict Dec 1 stage increments only)",
    )
    future_pay_revision_pct: float = Field(default=0.0, ge=0, le=50)
    future_pay_revision_ym: Optional[str] = None
    rbps_merger_year: Optional[int] = Field(
        default=None,
        ge=2027,
        le=2035,
        description="Year of next Revised Basic Pay Scale merger (applies Jul 1 of that year)",
    )
    merge_ara_2023: bool = Field(default=True, description="Merge frozen ARA-2023 (30% of PS-2022)")
    merge_ara_2024: bool = Field(default=True, description="Merge frozen ARA-2024 (22% of PS-2022)")
    merge_ara_2026: bool = Field(default=True, description="Merge ARA-2026 (7% of RBPS-2026)")
    merge_future_ara_pct: float = Field(
        default=0.0,
        ge=0,
        le=50,
        description="Additional % from post-2026 ARAs merged in the same revision",
    )
    use_36_month_average_pay: bool = Field(
        default=False,
        description="Toggle between last drawn basic pay vs 36-month average basic pay",
    )
    commutation_percentage: float = Field(default=35.0, ge=0, le=35)
    lpr_option: Literal["encash", "avail_lpr"] = "encash"
    include_group_insurance_refund: bool = False
    group_insurance_override_amount: float = Field(default=0.0, ge=0)
    pension_medical_allowance_monthly: float = Field(default=0.0, ge=0)
    bps20_orderly_allowance_monthly: float = Field(default=14000.0, ge=0)
    cumulative_pension_increase_pct: float = Field(default=0.0, ge=0, le=100)
    pending_recoveries_hba_car: float = Field(default=0.0, ge=0)

    @field_validator("expected_bps20_promotion_ym", "early_retirement_ym", "future_pay_revision_ym")
    @classmethod
    def check_opt_ym(cls, v: Optional[str]) -> Optional[str]:
        if v is None or v == "":
            return None
        return _validate_ym(v)


class EmployeeProfile(BaseModel):
    id: str
    name: str
    jurisdiction: Literal["sindh", "federal", "punjab", "kp", "balochistan"] = Field(
        default="sindh",
        description="Pakistan government jurisdiction governing pension, leave, and grant rules",
    )
    relation: str = Field(default="Parent")
    department: str = Field(default="College Education Department, Govt of Sindh")
    department_type: Literal["vacation", "non_vacation"] = Field(default="non_vacation")
    date_of_birth: str = Field(..., description="YYYY-MM-DD")
    joining_ym: str = Field(..., description="YYYY-MM of regular service start")
    contract_joining_ym: Optional[str] = Field(
        default=None,
        description="Optional YYYY-MM of initial contract/ad-hoc appointment prior to regularization",
    )
    retirement_ym: str = Field(..., description="YYYY-MM of retirement")
    current_bps: int = Field(default=19, ge=1, le=22)
    current_basic_pay: float = Field(..., gt=0, description="Current running basic pay (RBPS-2026)")
    current_pay_as_of_ym: str = Field(default="2026-12")
    personnel_number: str = Field(default="")
    gpf_account_no: str = Field(default="")
    gpf_section: str = Field(default="")
    ddo_code: str = Field(default="")
    ddo_designation: str = Field(default="Drawing & Disbursing Officer (DDO)")
    additional_pensionable_pay: float = Field(default=0.0, ge=0)
    senior_post_allowance: float = Field(default=0.0, ge=0)
    ara_2023_frozen: float = Field(
        default=0.0, ge=0, description="Exact frozen ARA-2023 (30%) amount from 2026 pay slip"
    )
    ara_2024_frozen: float = Field(
        default=0.0, ge=0, description="Exact frozen ARA-2024 (22%) amount from 2026 pay slip"
    )
    interest_free_gp_fund: bool = False
    stop_gp_deductions_months_before_retirement: int = Field(default=0, ge=0, le=12)
    opening_gp_balance: float = Field(
        default=0.0, ge=0, description="Usually 0 for full reconstruction from start of service"
    )
    bps_history: list[BpsPeriod] = Field(default_factory=list)
    subscription_overrides: list[SubscriptionOverride] = Field(default_factory=list)
    gp_advances: list[GpFundAdvance] = Field(default_factory=list)
    profit_rate_overrides: dict[str, float] = Field(default_factory=dict)
    ag_sindh_slips: list[AgSindhSlip] = Field(default_factory=list)
    leave_periods: list[LeaveServicePeriod] = Field(default_factory=list)
    assumptions: ProjectionAssumptions = Field(default_factory=ProjectionAssumptions)

    @field_validator("joining_ym", "retirement_ym", "current_pay_as_of_ym")
    @classmethod
    def check_ym(cls, v: str) -> str:
        return _validate_ym(v)

    @field_validator("contract_joining_ym")
    @classmethod
    def check_contract_joining_ym(cls, v: Optional[str]) -> Optional[str]:
        if v is None or v == "":
            return None
        return _validate_ym(v)


ConfidenceLevel = Literal["extracted", "inferred", "missing"]


class ParsedSlipLoan(BaseModel):
    label: str
    monthly_deduction: float = 0.0
    balance: float = 0.0


class ParsedSlipResponse(BaseModel):
    template_detected: str  # e.g. "AG Sindh SAP APPM 4.6.12.9"
    slip_ym: Optional[str] = None
    jurisdiction: Optional[Literal["sindh", "federal", "punjab", "kp", "balochistan"]] = None
    scale_regime: Optional[Literal["RBPS-2022", "RBPS-2026"]] = None
    name: Optional[str] = None
    personnel_number: Optional[str] = None
    ddo_code: Optional[str] = None
    gpf_account_no: Optional[str] = None
    gpf_section: Optional[str] = None
    date_of_birth: Optional[str] = None  # YYYY-MM-DD
    joining_ym: Optional[str] = None  # YYYY-MM
    retirement_ym: Optional[str] = None  # YYYY-MM (DOB + 60y)
    bps: Optional[int] = Field(default=None, ge=1, le=22)
    pay_stage: Optional[int] = None
    basic_pay_raw: Optional[float] = None
    basic_pay_rbps2026: Optional[float] = None  # Mapped point-to-point if pre-Jul 2026
    interest_free_gp_fund: Optional[bool] = None
    gpf_subscription: Optional[float] = None
    gpf_balance_provisional: Optional[float] = None
    ara_2023_frozen: Optional[float] = None
    ara_2024_frozen: Optional[float] = None
    active_loans_advances: list[ParsedSlipLoan] = Field(default_factory=list)
    field_confidence: dict[str, ConfidenceLevel] = Field(default_factory=dict)
    warnings: list[str] = Field(default_factory=list)
