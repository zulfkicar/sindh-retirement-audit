export interface BpsPeriod {
  effective_from: string;
  bps: number;
  designation: string;
}

export interface SubscriptionOverride {
  from_ym: string;
  to_ym: string;
  monthly_amount: number;
  note: string;
}

export interface GpFundAdvance {
  id: string;
  date_ym: string;
  amount: number;
  advance_type: "refundable" | "non_refundable";
  recovery_start_ym?: string | null;
  recovery_installments: number;
  recovery_monthly: number;
  note: string;
}

export interface AgSindhSlip {
  fiscal_year: string;
  reported_closing_balance: number;
  reported_profit?: number | null;
  note: string;
}

export interface LeaveServicePeriod {
  id: string;
  from_ym: string;
  to_ym: string;
  duty_type: "vacation_full" | "vacation_partial" | "non_vacation";
  vacation_days_not_availed: number;
  total_vacation_days: number;
  lfp_taken_days: number;
  lhp_taken_days: number;
  eol_months: number;
  note: string;
}

export interface ProjectionAssumptions {
  future_gp_profit_rate: number;
  expected_bps20_promotion_ym?: string | null;
  early_retirement_ym?: string | null;
  annual_adhoc_pay_increase_pct: number;
  future_pay_revision_pct: number;
  future_pay_revision_ym?: string | null;
  rbps_merger_year?: number | null;
  merge_ara_2023?: boolean;
  merge_ara_2024?: boolean;
  merge_ara_2026?: boolean;
  merge_future_ara_pct?: number;
  use_36_month_average_pay: boolean;
  commutation_percentage: number;
  lpr_option: "encash" | "avail_lpr";
  include_group_insurance_refund: boolean;
  group_insurance_override_amount: number;
  pension_medical_allowance_monthly: number;
  bps20_orderly_allowance_monthly: number;
  cumulative_pension_increase_pct: number;
  pending_recoveries_hba_car: number;
}

export type JurisdictionId = "sindh" | "federal" | "punjab" | "kp" | "balochistan";

export interface EmployeeProfile {
  id: string;
  name: string;
  jurisdiction?: JurisdictionId;
  relation: string;
  department: string;
  department_type?: "vacation" | "non_vacation";
  personnel_number?: string;
  gpf_account_no?: string;
  gpf_section?: string;
  ddo_code?: string;
  ddo_designation?: string;
  date_of_birth: string;
  joining_ym: string;
  contract_joining_ym?: string | null;
  retirement_ym: string;
  current_bps: number;
  current_basic_pay: number;
  current_pay_as_of_ym: string;
  additional_pensionable_pay: number;
  senior_post_allowance: number;
  ara_2023_frozen?: number;
  ara_2024_frozen?: number;
  interest_free_gp_fund: boolean;
  stop_gp_deductions_months_before_retirement: number;
  opening_gp_balance: number;
  bps_history: BpsPeriod[];
  subscription_overrides: SubscriptionOverride[];
  gp_advances: GpFundAdvance[];
  profit_rate_overrides: Record<string, number>;
  ag_sindh_slips: AgSindhSlip[];
  leave_periods: LeaveServicePeriod[];
  assumptions: ProjectionAssumptions;
}

export interface GpYearlyRow {
  fiscal_year: string;
  months_count: number;
  bps_end: number;
  opening_balance: number;
  subscriptions: number;
  recoveries: number;
  advances: number;
  profit_rate_pct: number;
  profit_rate_source: string;
  profit_earned: number;
  cumulative_principal?: number;
  closing_balance: number;
  ag_reported_closing: number | null;
  audit_variance: number | null;
  audit_status: "MATCH" | "MINOR_DIFF" | "AUDIT_FLAG" | "UNVERIFIED";
}

export interface GpMonthlyRow {
  ym: string;
  fiscal_year: string;
  bps: number;
  subscription: number;
  subscription_source: string;
  recovery: number;
  advance: number;
  closing_balance_pre_profit: number;
}

export interface AuditFinding {
  fiscal_year: string;
  expected_closing_balance: number;
  ag_reported_closing_balance: number;
  variance: number;
  incremental_new_error: number;
  expected_profit: number;
  ag_reported_profit: number | null;
  rate_pct: number;
  status: "MATCH" | "MINOR_DIFF" | "AUDIT_FLAG";
  note: string;
}

export interface ScenarioEntry {
  label: string;
  net_cash_at_retirement: number;
  gp_fund_final_balance: number;
  commutation_lump_sum: number;
  monthly_net_pension: number;
}

export interface CalculationResult {
  profile_id: string;
  profile_name: string;
  retirement_ym: string;
  superannuation_ym?: string;
  is_early_retirement?: boolean;
  early_retirement_comparison?: {
    early_retirement_ym: string;
    superannuation_ym: string;
    early_age_next_birthday: number;
    early_penalty_pct: number;
    voluntary_eligible: boolean;
    qualifying_service_years: number;
    early_net_cash: number;
    full_net_cash: number;
    net_cash_diff: number;
    early_gp_fund: number;
    full_gp_fund: number;
    early_commutation: number;
    full_commutation: number;
    early_monthly_pension: number;
    full_monthly_pension: number;
    monthly_pension_diff: number;
  } | null;
  pay_projection: {
    final_basic_pay: number;
    average_last_36_months_pay: number;
    final_bps: number;
    final_stage?: number;
    final_max_stages?: number;
    monthly_pay_series: Array<{
      ym: string;
      bps: number;
      stage?: number;
      max_stages?: number;
      basic_pay: number;
      delta?: number;
      event?: string;
    }>;
  };
  gp_fund: {
    final_balance: number;
    total_subscriptions: number;
    total_recoveries: number;
    total_advances_refundable: number;
    total_advances_non_refundable: number;
    total_profit_earned: number;
    total_months: number;
    latest_ag_audit_variance: number | null;
    audit_findings: AuditFinding[];
    yearly_summary: GpYearlyRow[];
    monthly_ledger: GpMonthlyRow[];
  };
  leave: {
    total_earned_days: number;
    total_debited_days: number;
    total_eol_months: number;
    net_lfp_balance_days: number;
    eligible_days_capped_365: number;
    shortfall_from_365_days: number;
    lpr_option: "encash" | "avail_lpr";
    encashment_base_monthly: number;
    potential_encashment_amount: number;
    actual_encashment_amount: number;
    periods_breakdown: Array<{
      id: string;
      from_ym: string;
      to_ym: string;
      duty_type: string;
      total_months: number;
      duty_months: number;
      eol_months: number;
      earned_days: number;
      debited_days: number;
      net_days: number;
      note: string;
    }>;
  };
  pension_and_grants: {
    qualifying_service_years_raw: number;
    qualifying_service_years_counted: number;
    age_next_birthday: number;
    commutation_factor: number;
    early_retirement_penalty_pct: number;
    voluntary_retirement_eligible?: boolean;
    senior_post_allowance_included: number;
    pensionable_emoluments: number;
    pay_basis: string;
    gross_monthly_pension: number;
    commutation_percentage: number;
    commuted_monthly_portion: number;
    commutation_lump_sum: number;
    net_monthly_pension_base: number;
    monthly_medical_allowance: number;
    monthly_orderly_allowance: number;
    monthly_pension_increases: number;
    total_monthly_pension: number;
    benevolent_farewell_grant: number;
    group_insurance_payout: number;
    group_insurance_note: string;
  };
  summary: {
    commutation_lump_sum: number;
    gp_fund_final_balance: number;
    leave_encashment: number;
    benevolent_farewell_grant: number;
    group_insurance: number;
    gross_total_lump_sum: number;
    pending_deductions: number;
    net_cash_at_retirement: number;
    monthly_net_pension: number;
    latest_ag_audit_variance: number | null;
  };
  scenarios: {
    conservative: ScenarioEntry;
    baseline: ScenarioEntry;
    optimistic: ScenarioEntry;
  };
  advisories?: SymbolicAdvisory[];
}

export interface SymbolicAdvisory {
  rule_id: string;
  category: string;
  severity: "action_required" | "opportunity" | "warning" | "info";
  title: string;
  authority: string;
  detail: string;
  recommended_action: string;
}

export interface SymbolicKbRule {
  id: string;
  category: string;
  title: string;
  authority: string;
  severity: "action_required" | "opportunity" | "warning" | "info";
  predicate: string;
  summary: string;
  recommended_action: string;
  keywords: string[];
}

export interface SymbolicKbResponse {
  schema_version: string;
  jurisdiction: string;
  designed_for: string;
  rules: SymbolicKbRule[];
}

export interface CalibrationResult {
  regime_start_fy: string;
  regime_end_fy: string;
  n_observations: number;
  n_transitions: number;
  mu_hat: number;
  mu_se: number;
  phi_hat: number;
  phi_se: number;
  alpha_hat: number;
  alpha_se: number;
  sigma_epsilon: number;
  sigma_mle: number;
  r_squared: number;
  kappa_continuous: number | null;
  excluded_pre_2000_count: number;
}

export interface SobolSensitivityItem {
  factor: string;
  first_order: number;
  total_effect: number;
  interaction_effect: number;
}

export interface SimulationConfig {
  n_simulations: number;
  gp_rate_mean: number;
  gp_rate_volatility: number;
  bps20_promotion_prob: number;
  rbps_merger_prob: number;
  use_36_month_avg_prob: number;
  group_insurance_prob: number;
  seed: number;
  use_calibrated_ar1?: boolean;
  compute_sobol?: boolean;
  sobol_samples?: number;
}

export interface DistributionSummary {
  min: number;
  p10: number;
  p25: number;
  p50: number;
  mean: number;
  mode: number;
  p75: number;
  p90: number;
  max: number;
  std: number;
  histogram: Array<{
    bin_start: number;
    bin_end: number;
    bin_mid: number;
    count: number;
    pct: number;
  }>;
}

export interface SimulationResult {
  n_simulations: number;
  retirement_ym: string;
  config: SimulationConfig;
  net_cash: DistributionSummary;
  gp_fund: DistributionSummary;
  commutation: DistributionSummary;
  monthly_pension: DistributionSummary;
  convergence: Array<{
    iteration: number;
    running_mean: number;
    running_median: number;
    running_p10: number;
    running_p90: number;
  }>;
  sensitivity: Array<{
    factor: string;
    correlation: number;
    variance_share_pct: number;
    direction: "positive" | "negative";
  }>;
  sobol_sensitivity?: SobolSensitivityItem[];
  calibration?: CalibrationResult | null;
}

export type ConfidenceLevel = "extracted" | "inferred" | "missing";

export interface ParsedSlipLoan {
  label: string;
  monthly_deduction: number;
  balance: number;
}

export interface ParsedSlipResponse {
  template_detected: string;
  slip_ym: string | null;
  scale_regime: "RBPS-2022" | "RBPS-2026" | null;
  name: string | null;
  personnel_number: string | null;
  ddo_code: string | null;
  gpf_account_no: string | null;
  gpf_section: string | null;
  date_of_birth: string | null;
  joining_ym: string | null;
  retirement_ym: string | null;
  bps: number | null;
  pay_stage: number | null;
  basic_pay_raw: number | null;
  basic_pay_rbps2026: number | null;
  interest_free_gp_fund: boolean | null;
  gpf_subscription: number | null;
  gpf_balance_provisional: number | null;
  ara_2023_frozen: number | null;
  ara_2024_frozen: number | null;
  active_loans_advances: ParsedSlipLoan[];
  field_confidence: Record<string, ConfidenceLevel>;
  warnings: string[];
}
