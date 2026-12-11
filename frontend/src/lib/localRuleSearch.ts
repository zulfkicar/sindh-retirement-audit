import { formatMonthLabel, formatPKR } from "../format";
import type {
  CalculationResult,
  EmployeeProfile,
  SymbolicAdvisory,
  SymbolicKbRule,
} from "../types";

export const BM25_K1 = 1.5;
export const BM25_B = 0.75;

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "can",
  "do",
  "does",
  "for",
  "from",
  "how",
  "i",
  "if",
  "in",
  "into",
  "is",
  "it",
  "my",
  "of",
  "on",
  "or",
  "should",
  "that",
  "the",
  "this",
  "to",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "will",
  "with",
]);

const QUERY_SYNONYMS: Record<string, string[]> = {
  gpf: ["gp", "fund"],
  broadsheet: ["ag", "sindh", "audit", "variance", "discrepancy"],
  discrepancy: ["variance", "understated", "audit", "missing", "credit"],
  missing: ["credit", "compounding", "audit", "variance"],
  compound: ["compounding", "multiplier", "profit", "markup"],
  compounding: ["compound", "multiplier", "profit", "markup"],
  restore: ["restoration", "commuted", "commutation"],
  restoration: ["restore", "commuted", "commutation"],
  commuted: ["commutation", "restoration", "lump", "sum"],
  family: ["spouse", "survivor", "surviving", "75"],
  tax: ["income", "exemption", "exempt", "ito", "2001"],
  lpr: ["leave", "encashment", "option", "written", "15", "365"],
  encashment: ["lpr", "leave", "option", "365"],
  contract: ["adhoc", "ad", "hoc", "regularization", "qualifying", "service"],
  adhoc: ["contract", "regularization", "qualifying", "service"],
  early: ["voluntary", "penalty", "rule", "3.5", "55"],
  ara: ["adhoc", "relief", "merger", "rbps", "2023", "2024", "2026"],
  ceiling: ["max", "stage", "stagnation", "increment"],
  insurance: ["group", "state", "life", "welfare"],
};

export function tokenizeText(raw: string): string[] {
  const lower = raw.toLowerCase();
  const baseTokens = lower
    .replace(/[^a-z0-9.-]+/g, " ")
    .split(/\s+/)
    .flatMap((tok) => {
      const cleaned = tok.replace(/^[.-]+|[.-]+$/g, "");
      if (!cleaned) return [];
      const parts = cleaned.split(/[-.]+/).filter(Boolean);
      return parts.length > 1 ? [cleaned, ...parts] : [cleaned];
    })
    .filter((tok) => tok.length > 0 && !STOP_WORDS.has(tok));
  return baseTokens;
}

function expandQueryTokens(rawQuery: string): string[] {
  const base = tokenizeText(rawQuery);
  const expanded = [...base];
  for (const tok of base) {
    const syns = QUERY_SYNONYMS[tok];
    if (syns) {
      expanded.push(...syns);
    }
  }
  return Array.from(new Set(expanded));
}

export interface IndexedRuleDoc {
  rule: SymbolicKbRule;
  advisory?: SymbolicAdvisory;
  tokens: string[];
  tf: Map<string, number>;
  length: number;
}

export interface Bm25Match {
  rule: SymbolicKbRule;
  advisory?: SymbolicAdvisory;
  score: number;
  triggered: boolean;
}

export interface AdvisorLiveMetric {
  label: string;
  value: string;
  sub?: string;
}

export interface AdvisorCitation {
  rule_id: string;
  title: string;
  authority: string;
  category: string;
  severity: SymbolicKbRule["severity"];
  score: number;
  triggered: boolean;
  detail?: string;
  recommended_action: string;
}

export interface AdvisorAnswer {
  query: string;
  headline: string;
  paragraphs: string[];
  liveMetrics: AdvisorLiveMetric[];
  citations: AdvisorCitation[];
  mode: "bm25_offline_neuro_symbolic";
}

function advisoriesToFallbackRules(advisories: SymbolicAdvisory[]): SymbolicKbRule[] {
  return advisories.map((adv) => ({
    id: adv.rule_id,
    category: adv.category,
    title: adv.title,
    authority: adv.authority,
    severity: adv.severity,
    predicate: "triggered_by_engine",
    summary: adv.detail,
    recommended_action: adv.recommended_action,
    keywords: tokenizeText(`${adv.rule_id} ${adv.title} ${adv.category}`),
  }));
}

export class Bm25RuleRetriever {
  private docs: IndexedRuleDoc[] = [];
  private df = new Map<string, number>();
  private avgdl = 1;

  constructor(kbRules: SymbolicKbRule[], advisories: SymbolicAdvisory[] = []) {
    const advById = new Map<string, SymbolicAdvisory>();
    for (const adv of advisories) {
      advById.set(adv.rule_id, adv);
    }

    const mergedRules: SymbolicKbRule[] =
      kbRules.length > 0 ? [...kbRules] : advisoriesToFallbackRules(advisories);

    const seenIds = new Set(mergedRules.map((r) => r.id));
    for (const adv of advisories) {
      if (!seenIds.has(adv.rule_id)) {
        mergedRules.push(...advisoriesToFallbackRules([adv]));
        seenIds.add(adv.rule_id);
      }
    }

    this.docs = mergedRules.map((rule) => {
      const advisory = advById.get(rule.id);
      const idTokens = tokenizeText(rule.id);
      const titleTokens = tokenizeText(rule.title);
      const keywordTokens = tokenizeText((rule.keywords || []).join(" "));
      const metaTokens = tokenizeText(`${rule.category} ${rule.authority}`);
      const bodyTokens = tokenizeText(`${rule.summary} ${rule.recommended_action}`);
      const advTokens = advisory ? tokenizeText(advisory.detail) : [];

      // Weight high-signal fields cleanly inside BM25 term frequencies
      const tokens = [
        ...idTokens,
        ...idTokens,
        ...idTokens,
        ...titleTokens,
        ...titleTokens,
        ...titleTokens,
        ...keywordTokens,
        ...keywordTokens,
        ...metaTokens,
        ...bodyTokens,
        ...advTokens,
        ...advTokens,
      ];

      const tf = new Map<string, number>();
      for (const t of tokens) {
        tf.set(t, (tf.get(t) ?? 0) + 1);
      }
      for (const uniqueTerm of tf.keys()) {
        this.df.set(uniqueTerm, (this.df.get(uniqueTerm) ?? 0) + 1);
      }

      return {
        rule,
        advisory,
        tokens,
        tf,
        length: tokens.length,
      };
    });

    const totalLen = this.docs.reduce((acc, d) => acc + d.length, 0);
    this.avgdl = this.docs.length > 0 ? totalLen / this.docs.length : 1;
  }

  search(query: string, topK = 4, focusRuleId?: string): Bm25Match[] {
    const nDocs = this.docs.length;
    if (nDocs === 0) return [];

    const qTokens = expandQueryTokens(query);
    const upperQuery = query.toUpperCase();

    const scored: Bm25Match[] = this.docs.map((doc) => {
      let score = 0;
      for (const term of qTokens) {
        const tf = doc.tf.get(term) ?? 0;
        if (tf === 0) continue;
        const df = this.df.get(term) ?? 0;
        const idf = Math.log((nDocs - df + 0.5) / (df + 0.5) + 1);
        const denom = tf + BM25_K1 * (1 - BM25_B + BM25_B * (doc.length / this.avgdl));
        score += idf * ((tf * (BM25_K1 + 1)) / denom);
      }

      const triggered = Boolean(doc.advisory);
      if (triggered && score > 0) {
        score += 0.35;
      }
      if (focusRuleId && doc.rule.id === focusRuleId) {
        score += 25;
      } else if (upperQuery.includes(doc.rule.id.toUpperCase())) {
        score += 15;
      }

      return {
        rule: doc.rule,
        advisory: doc.advisory,
        score,
        triggered,
      };
    });

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.triggered !== b.triggered) return a.triggered ? -1 : 1;
      return a.rule.id.localeCompare(b.rule.id);
    });

    const positive = scored.filter((m) => m.score > 0);
    if (positive.length > 0) {
      return positive.slice(0, topK);
    }

    // Fallback: return triggered advisories or first topK rules if query matched zero tokens
    return scored.slice(0, topK);
  }
}

function parseYm(ym: string): { year: number; month: number } {
  const [y, m] = ym.split("-").map(Number);
  return { year: y || 2026, month: m || 1 };
}

function ymIndex(ym: string): number {
  const { year, month } = parseYm(ym);
  return year * 12 + (month - 1);
}

function monthsBetween(fromYm: string, toYm: string): number {
  return ymIndex(toYm) - ymIndex(fromYm);
}

function computeCompletedAge(dobIso: string, retirementYm: string): number {
  const [dy, dm, dd] = dobIso.split("-").map(Number);
  const { year: ry, month: rm } = parseYm(retirementYm);
  if (!dy || !dm) return 60;
  let age = ry - dy;
  if (rm < dm || (rm === dm && 28 < (dd || 1))) {
    age -= 1;
  }
  return Math.max(40, Math.min(60, age));
}

function fiscalYearEndYm(fy: string): string | null {
  const match = /^(\d{4})-(\d{2})$/.exec(fy.trim());
  if (!match) return null;
  const startYear = Number(match[1]);
  return `${startYear + 1}-06`;
}

function hasAnyRule(matches: Bm25Match[], ids: string[]): boolean {
  const set = new Set(ids);
  return matches.some((m) => set.has(m.rule.id));
}

export function answerAdvisorQuestion(params: {
  query: string;
  kbRules: SymbolicKbRule[];
  profile: EmployeeProfile;
  result: CalculationResult;
  focusRuleId?: string;
}): AdvisorAnswer {
  const { query, kbRules, profile, result, focusRuleId } = params;
  const advisories = result.advisories ?? [];
  const retriever = new Bm25RuleRetriever(kbRules, advisories);
  const matches = retriever.search(query, 4, focusRuleId);

  const qLower = query.toLowerCase();
  const pg = result.pension_and_grants;
  const gp = result.gp_fund;
  const leave = result.leave;
  const pay = result.pay_projection;
  const summary = result.summary;

  const paragraphs: string[] = [];
  const liveMetrics: AdvisorLiveMetric[] = [];
  let headline = "";

  const isGpCompoundingTopic =
    hasAnyRule(matches, ["SINDH-GPF-MULT-01", "SINDH-GPF-AUDIT-01", "SINDH-GPF-CUTOFF-01"]) ||
    /\b(gpf|gp fund|missing credit|10,?000|broadsheet|compound|markup|audit|variance|cutoff)\b/i.test(
      qLower
    );

  const isRestorationTopic =
    hasAnyRule(matches, ["SINDH-PEN-REST-01"]) ||
    /\b(restore|restoration|restored|commut|35%)\b/i.test(qLower);

  const isFamilyOrTaxTopic =
    hasAnyRule(matches, ["SINDH-PEN-FAM-01", "SINDH-TAX-01", "SINDH-PEN-DC-2025"]) ||
    /\b(family|spouse|surviv|tax|exempt|ito|defined contribution)\b/i.test(qLower);

  const isLeaveLprTopic =
    hasAnyRule(matches, ["SINDH-LEAVE-OPT-01", "SINDH-LEAVE-VAC-01"]) ||
    /\b(lpr|leave|encash|15.?month|365|vacation|written option)\b/i.test(qLower);

  const isEarlyRetTopic =
    hasAnyRule(matches, ["SINDH-PEN-EARLY-01"]) ||
    /\b(early|voluntary|rule 3\.5|penalty|age 55)\b/i.test(qLower);

  const isContractTopic =
    hasAnyRule(matches, ["SINDH-SVC-REG-01"]) ||
    /\b(contract|ad.?hoc|adhoc|regulariz|qualifying service)\b/i.test(qLower);

  const isPayOrAraTopic =
    hasAnyRule(matches, [
      "SINDH-PAY-OPT-01",
      "SINDH-PAY-CEIL-01",
      "SINDH-RBPS-ARA-01",
      "SINDH-PEN-BPS20-01",
    ]) ||
    /\b(pay fixation|december 1|ceiling|max stage|ara|rbps|merger|bps-?20|senior post|orderly)\b/i.test(
      qLower
    );

  // 1. GP Fund Missing Credits & Compounding Multiplier
  if (isGpCompoundingTopic) {
    const isInterestFree = Boolean(profile.interest_free_gp_fund);
    const ratePct = isInterestFree
      ? 0
      : (profile.assumptions.future_gp_profit_rate ?? 11.5);
    const rateDecimal = ratePct / 100;

    const flaggedRows = gp.audit_findings.filter(
      (f) => f.status === "AUDIT_FLAG" || Math.abs(f.variance) > 5000
    );
    const earliestFlag = flaggedRows[0];
    let anchorLabel = "service midpoint";
    let anchorYm = profile.joining_ym;

    if (earliestFlag) {
      const fyEnd = fiscalYearEndYm(earliestFlag.fiscal_year);
      if (fyEnd) {
        anchorYm = fyEnd;
        anchorLabel = `FY ${earliestFlag.fiscal_year} (${formatMonthLabel(fyEnd)})`;
      }
    } else {
      const totalServiceMonths = Math.max(
        1,
        monthsBetween(profile.joining_ym, result.retirement_ym)
      );
      const midIdx = ymIndex(profile.joining_ym) + Math.floor(totalServiceMonths / 2);
      const midY = Math.floor(midIdx / 12);
      const midM = (midIdx % 12) + 1;
      anchorYm = `${midY}-${String(midM).padStart(2, "0")}`;
      anchorLabel = `service midpoint (${formatMonthLabel(anchorYm)})`;
    }

    const years = Math.max(0, monthsBetween(anchorYm, result.retirement_ym) / 12);
    const multiplier = Math.pow(1 + rateDecimal, years);
    const compounded10k = Math.round(10_000 * multiplier);

    headline = isInterestFree
      ? `This profile uses an interest-free GP Fund (0% markup, 1.00× multiplier), so a Rs. 10,000 missing credit from ${anchorLabel} stays ${formatPKR(
          compounded10k
        )} at ${formatMonthLabel(result.retirement_ym)}.`
      : `Every Rs. 10,000 missing GP Fund credit from ${anchorLabel} compounds to ${formatPKR(
          compounded10k
        )} (${multiplier.toFixed(2)}×) by ${formatMonthLabel(result.retirement_ym)}.`;

    paragraphs.push(
      isInterestFree
        ? `Because Interest-Free GP Fund mode is active (0.00% p.a. markup), the multiplier from ${anchorLabel} to superannuation (${formatMonthLabel(
            result.retirement_ym
          )}, ${years.toFixed(
            1
          )} years) is (1 + 0.0000)^${years.toFixed(
            1
          )} = 1.00× under SINDH-GPF-MULT-01. Missing credits do not lose compound interest, but recovering any principal discrepancy still increases final cash 1-for-1.`
        : `At the active assumed profit rate of ${ratePct.toFixed(2)}% p.a. over ${years.toFixed(
            1
          )} years to superannuation (${formatMonthLabel(
            result.retirement_ym
          )}), the compounding multiplier is (1 + ${rateDecimal.toFixed(
            4
          )})^${years.toFixed(1)} = ${multiplier.toFixed(2)}× under SINDH-GPF-MULT-01.`
    );

    if (gp.latest_ag_audit_variance !== null && gp.latest_ag_audit_variance > 0) {
      const estTerminalImpact = Math.round(gp.latest_ag_audit_variance * multiplier);
      paragraphs.push(
        `Your latest AG Sindh slip already shows a discrepancy of ${formatPKR(
          gp.latest_ag_audit_variance
        )} (reconstructed GP Fund closing balance vs. AG Sindh reported balance). Leaving that unreconciled risks ~${formatPKR(
          estTerminalImpact
        )} in terminal cash erosion at ${ratePct.toFixed(2)}% p.a. (SINDH-GPF-AUDIT-01).`
      );
    } else {
      paragraphs.push(
        `Your projected GP Fund balance at retirement is ${formatPKR(
          gp.final_balance
        )} across ${gp.total_months} months, including ${formatPKR(
          gp.total_profit_earned
        )} in cumulative compound profit. Payroll GPF deductions halt ${
          profile.stop_gp_deductions_months_before_retirement
        } months before retirement while existing balances keep earning markup (SINDH-GPF-CUTOFF-01).`
      );
    }

    liveMetrics.push(
      {
        label: "Rs. 10k Missing Credit Cost",
        value: formatPKR(compounded10k),
        sub: isInterestFree
          ? `1.00× over ${years.toFixed(1)} yrs (Interest-free 0% markup)`
          : `${multiplier.toFixed(2)}× over ${years.toFixed(1)} yrs @ ${ratePct.toFixed(1)}%`,
      },
      {
        label: "Projected GP Fund Balance",
        value: formatPKR(gp.final_balance),
        sub: `${formatPKR(gp.total_profit_earned)} profit earned`,
      },
      {
        label: "Latest AG Audit Variance",
        value:
          gp.latest_ag_audit_variance !== null
            ? formatPKR(gp.latest_ag_audit_variance)
            : "No AG slips",
        sub: `${gp.audit_findings.length} slip(s) checked`,
      }
    );
  }

  // 2. Commuted Pension Restoration
  if (isRestorationTopic) {
    const completedAge = computeCompletedAge(profile.date_of_birth, result.retirement_ym);
    const restoreYears = Math.round(pg.commutation_factor);
    const retYear = parseYm(result.retirement_ym).year;
    const restorationYear = retYear + restoreYears;
    const restorationAge = completedAge + restoreYears;
    const restoredMonthlyTotal = pg.total_monthly_pension + pg.commuted_monthly_portion;

    if (!headline) {
      headline =
        pg.commutation_percentage > 0
          ? `Your ${pg.commutation_percentage}% commuted pension (${formatPKR(
              pg.commuted_monthly_portion
            )}/mo) restores in ${restorationYear} at age ${restorationAge}.`
          : `Commutation is currently set to 0%, so 100% of gross monthly pension is already retained.`;
    }

    if (pg.commutation_percentage > 0) {
      paragraphs.push(
        `Under SINDH-PEN-REST-01 (Sindh Pension Restoration Rules), the commuted ${
          pg.commutation_percentage
        }% slice (${formatPKR(
          pg.commuted_monthly_portion
        )}/mo) restores automatically after the commutation purchase period of round(${
          pg.commutation_factor
        }) = ${restoreYears} years from ${formatMonthLabel(
          result.retirement_ym
        )} — in ${restorationYear} (age ${restorationAge}).`
      );
      paragraphs.push(
        `Upon restoration, your monthly base pension rises by +${formatPKR(
          pg.commuted_monthly_portion
        )}/mo (from ${formatPKR(pg.net_monthly_pension_base)}/mo to ${formatPKR(
          pg.gross_monthly_pension
        )}/mo), raising total monthly pension from ${formatPKR(
          pg.total_monthly_pension
        )}/mo to ${formatPKR(restoredMonthlyTotal)}/mo (excluding future pension increases).`
      );
    } else {
      paragraphs.push(
        `With 0% commutation selected, you receive Rs. 0 commutation lump sum and full gross monthly pension of ${formatPKR(
          pg.gross_monthly_pension
        )}/mo immediately upon retirement.`
      );
    }

    liveMetrics.push(
      {
        label: "Restoration Year / Age",
        value: pg.commutation_percentage > 0 ? `${restorationYear} (Age ${restorationAge})` : "N/A (0% comm.)",
        sub: `Factor ${pg.commutation_factor} → ${restoreYears} yrs`,
      },
      {
        label: "Monthly Gain on Restore",
        value: `+${formatPKR(pg.commuted_monthly_portion)}/mo`,
        sub: `Restored total: ${formatPKR(restoredMonthlyTotal)}/mo`,
      },
      {
        label: "Commutation Lump Sum",
        value: formatPKR(pg.commutation_lump_sum),
        sub: `${pg.commutation_percentage}% @ ANB ${pg.age_next_birthday}`,
      }
    );
  }

  // 3. Family Pension & Income Tax Treatment
  if (isFamilyOrTaxTopic) {
    const isLegacyDb = profile.joining_ym < "2025-07";
    const familyGross75 = Math.round(0.75 * pg.gross_monthly_pension);
    const familyNet75 = Math.round(0.75 * pg.net_monthly_pension_base);

    if (!headline) {
      headline = isLegacyDb
        ? `Legacy Family Pension entitles the surviving spouse to 75% (${formatPKR(
            familyGross75
          )}/mo gross), while core retirement cash (${formatPKR(
            summary.net_cash_at_retirement
          )}) is tax-exempt under ITO 2001.`
        : `Post-July 2025 appointment (${profile.joining_ym}) falls under Sindh Defined Contribution Pension Rules 2025 (SINDH-PEN-DC-2025).`;
    }

    if (isLegacyDb) {
      paragraphs.push(
        `Family Pension (SINDH-PEN-FAM-01): Because joining (${profile.joining_ym}) precedes July 2025, this profile is under the Legacy Defined Benefit scheme. For an eligible surviving spouse, Family Pension is 75% of pension (${formatPKR(
          familyGross75
        )}/mo on gross pension ${formatPKR(
          pg.gross_monthly_pension
        )}/mo; ${formatPKR(familyNet75)}/mo on net base ${formatPKR(
          pg.net_monthly_pension_base
        )}/mo during the un-restored commutation window), plus applicable medical/pension increases.`
      );
    } else {
      paragraphs.push(
        `Defined Contribution Guardrail (SINDH-PEN-DC-2025): Joining month ${profile.joining_ym} is on or after July 2025, so legacy 7/300 Defined Benefit and 75% Family Pension rules do not apply unless your appointment order confirms prior regular service.`
      );
    }

    paragraphs.push(
      `Tax Treatment (SINDH-TAX-01, Income Tax Ordinance 2001): Government civil-service retirement payouts — Commutation (${formatPKR(
        summary.commutation_lump_sum
      )}), GP Fund final balance (${formatPKR(
        summary.gp_fund_final_balance
      )}), Leave Encashment (${formatPKR(
        summary.leave_encashment
      )}), and Benevolent Farewell Grant (${formatPKR(
        summary.benevolent_farewell_grant
      )}) — are exempt from salary withholding tax on retirement, keeping projected Net Cash at ${formatPKR(
        summary.net_cash_at_retirement
      )}.`
    );

    liveMetrics.push(
      {
        label: "Family Pension (75% Gross)",
        value: isLegacyDb ? `${formatPKR(familyGross75)}/mo` : "DC Scheme",
        sub: isLegacyDb ? `${formatPKR(familyNet75)}/mo on net base` : `Joined ${profile.joining_ym}`,
      },
      {
        label: "Tax-Exempt Retirement Cash",
        value: formatPKR(summary.net_cash_at_retirement),
        sub: "Commutation + GPF + Leave + BF",
      },
      {
        label: "Monthly Net Pension",
        value: `${formatPKR(summary.monthly_net_pension)}/mo`,
        sub: `Gross ${formatPKR(pg.gross_monthly_pension)}/mo`,
      }
    );
  }

  // 4. Leave Encashment & Written LPR Option Deadline
  if (isLeaveLprTopic) {
    const monthsLeft = monthsBetween(profile.current_pay_as_of_ym, result.retirement_ym);
    const withinWindow = monthsLeft >= 0 && monthsLeft <= 18;

    if (!headline) {
      headline = `You have ${leave.eligible_days_capped_365} eligible LFP days (${formatPKR(
        leave.potential_encashment_amount
      )} encashment potential); written LPR option is due at least 15 months before retirement.`;
    }

    paragraphs.push(
      `Under SINDH-LEAVE-OPT-01 (Sindh Civil Servants Leave Rules, 1986 — Rule 20), an officer wishing to encash up to 365 days of LFP instead of availing Leave Preparatory to Retirement (LPR) must submit a written option to the competent authority at least 15 months before retirement (${formatMonthLabel(
        result.retirement_ym
      )}). Currently ${monthsLeft} months remain from ${formatMonthLabel(
        profile.current_pay_as_of_ym
      )}${withinWindow ? " — you are inside the critical LPR option window." : "."}`
    );

    paragraphs.push(
      `Your net LFP balance is ${leave.net_lfp_balance_days} days, capping at ${
        leave.eligible_days_capped_365
      } days (${leave.shortfall_from_365_days} days below the 365-day ceiling). Current LPR setting is "${
        leave.lpr_option === "encash" ? "Encash" : "Avail LPR"
      }", yielding ${formatPKR(leave.actual_encashment_amount)} vs. ${formatPKR(
        leave.potential_encashment_amount
      )} maximum encashment (base ${formatPKR(leave.encashment_base_monthly)}/mo).`
    );

    if (profile.department_type === "vacation" || leave.shortfall_from_365_days > 0) {
      paragraphs.push(
        `Department Rule (SINDH-LEAVE-VAC-01): ${
          profile.department_type === "vacation"
            ? "Vacation-department staff accrue 1 day/month (12d/yr) during vacation years vs. 4 days/month during Principal/Admin/detained-vacation periods."
            : "Non-vacation staff accrue 4 days/month (48d/yr)."
        } Verify your Service Book for any unrecorded administrative/detention spells.`
      );
    }

    liveMetrics.push(
      {
        label: "Eligible Leave (365 Cap)",
        value: `${leave.eligible_days_capped_365} / 365 d`,
        sub: `Net balance: ${leave.net_lfp_balance_days} d`,
      },
      {
        label: "Potential Encashment",
        value: formatPKR(leave.potential_encashment_amount),
        sub: `Active setting: ${formatPKR(leave.actual_encashment_amount)}`,
      },
      {
        label: "Months to Retirement",
        value: `${monthsLeft} mo`,
        sub: "15-mo LPR option rule",
      }
    );
  }

  // 5. Early Voluntary Retirement & Rule 3.5 Penalty
  if (isEarlyRetTopic) {
    const cmp = result.early_retirement_comparison;
    if (!headline) {
      headline = cmp
        ? `Early retirement (${formatMonthLabel(
            cmp.early_retirement_ym
          )}) applies a −${cmp.early_penalty_pct}% Rule 3.5 penalty (${formatPKR(
            cmp.monthly_pension_diff
          )}/mo pension difference vs. age 60).`
        : `Voluntary retirement requires 25 years of service and applies a 2%/yr Rule 3.5 penalty below age 60 (current penalty: ${pg.early_retirement_penalty_pct}%).`;
    }

    if (cmp) {
      paragraphs.push(
        `Under SINDH-PEN-EARLY-01 (Rule 3.5), retiring at ${formatMonthLabel(
          cmp.early_retirement_ym
        )} (ANB ${cmp.early_age_next_birthday}) applies a −${
          cmp.early_penalty_pct
        }% pension cut with ${cmp.qualifying_service_years} yrs service (${
          cmp.voluntary_eligible ? "meets 25-year threshold" : "BELOW 25-year threshold"
        }).`
      );
      paragraphs.push(
        `Side-by-side comparison vs. superannuation (${formatMonthLabel(
          cmp.superannuation_ym
        )}): Net Cash is ${formatPKR(cmp.early_net_cash)} vs. ${formatPKR(
          cmp.full_net_cash
        )} (${formatPKR(cmp.net_cash_diff)}), and Monthly Net Pension is ${formatPKR(
          cmp.early_monthly_pension
        )}/mo vs. ${formatPKR(cmp.full_monthly_pension)}/mo.`
      );
    } else {
      paragraphs.push(
        `Current calculation shows ${pg.qualifying_service_years_raw} raw years of service (${pg.qualifying_service_years_counted} counted), ${pg.early_retirement_penalty_pct}% early penalty, and commutation factor ${pg.commutation_factor} at ANB ${pg.age_next_birthday}. You can model an early date in Overview to run a side-by-side comparison.`
      );
    }

    liveMetrics.push(
      {
        label: "Early Penalty (Rule 3.5)",
        value: `${pg.early_retirement_penalty_pct}%`,
        sub: `Commutation factor: ${pg.commutation_factor}`,
      },
      {
        label: "Qualifying Service",
        value: `${pg.qualifying_service_years_counted} yrs`,
        sub: `Raw: ${pg.qualifying_service_years_raw} yrs (25-yr rule)`,
      }
    );
  }

  // 6. Contract / Ad-hoc Regularization
  if (isContractTopic) {
    if (!headline) {
      headline = profile.contract_joining_ym
        ? `Contract joining (${formatMonthLabel(
            profile.contract_joining_ym
          )}) precedes regular joining (${formatMonthLabel(
            profile.joining_ym
          )}); verify regularization orders for pensionable service counting.`
        : `Qualifying service currently counts ${pg.qualifying_service_years_counted} years from regular joining (${formatMonthLabel(
            profile.joining_ym
          )}).`;
    }

    paragraphs.push(
      `Under SINDH-SVC-REG-01, pre-regularization contract or ad-hoc service is excluded from pensionable qualifying service unless a formal Sindh Government regularization notification explicitly grants retrospective benefit. Current calculation uses regular joining ${formatMonthLabel(
        profile.joining_ym
      )} (${pg.qualifying_service_years_raw} raw yrs → ${
        pg.qualifying_service_years_counted
      } counted yrs, capped at 30).`
    );

    if (liveMetrics.length === 0) {
      liveMetrics.push(
        {
          label: "Counted Qualifying Service",
          value: `${pg.qualifying_service_years_counted} / 30 yrs`,
          sub: `Regular from ${formatMonthLabel(profile.joining_ym)}`,
        },
        {
          label: "Gross Monthly Pension",
          value: `${formatPKR(pg.gross_monthly_pension)}/mo`,
          sub: pg.pay_basis,
        }
      );
    }
  }

  // 7. Pay Fixation / Scale Ceiling / RBPS ARA Merger / BPS-20
  if (isPayOrAraTopic) {
    if (!headline) {
      headline = `Final projected Basic Pay is ${formatPKR(
        pay.final_basic_pay
      )} in BPS-${pay.final_bps} (stage ${pay.final_stage ?? "—"}/${
        pay.final_max_stages ?? "—"
      }).`;
    }

    paragraphs.push(
      `Pay Projection & Scale Status: Final Basic Pay reaches ${formatPKR(
        pay.final_basic_pay
      )} in BPS-${pay.final_bps} (36-month average: ${formatPKR(
        pay.average_last_36_months_pay
      )}; active pension basis: ${pg.pay_basis} = ${formatPKR(
        pg.pensionable_emoluments
      )}). Frozen ARAs on record: ARA-2023 = ${formatPKR(
        profile.ara_2023_frozen ?? 0
      )}, ARA-2024 = ${formatPKR(profile.ara_2024_frozen ?? 0)}.`
    );

    if (pay.final_bps >= 20) {
      paragraphs.push(
        `BPS-20 Retirement Benefits (SINDH-PEN-BPS20-01): Includes ${formatPKR(
          pg.senior_post_allowance_included
        )}/mo Senior Post Allowance in pensionable emoluments and ${formatPKR(
          pg.monthly_orderly_allowance
        )}/mo Special Additional Pension (Orderly Allowance).`
      );
    }

    if (liveMetrics.length < 3) {
      liveMetrics.push(
        {
          label: `Final Basic Pay (BPS-${pay.final_bps})`,
          value: formatPKR(pay.final_basic_pay),
          sub: `Stage ${pay.final_stage ?? "—"}/${pay.final_max_stages ?? "—"}`,
        },
        {
          label: "36-Month Avg Pay",
          value: formatPKR(pay.average_last_36_months_pay),
          sub: `Basis: ${pg.pay_basis}`,
        }
      );
    }
  }

  // Fallback / Generic rule summary when none of the specialized synthesizers ran
  if (paragraphs.length === 0) {
    const top = matches[0];
    if (top) {
      headline = `${top.rule.title} (${top.rule.id})`;
      paragraphs.push(top.advisory ? top.advisory.detail : top.rule.summary);
      paragraphs.push(`Recommended Action: ${top.rule.recommended_action}`);
    } else {
      headline = `Live Audit Summary for ${profile.name} (BPS-${pay.final_bps})`;
      paragraphs.push(
        `Projected Net Cash at retirement (${formatMonthLabel(
          result.retirement_ym
        )}) is ${formatPKR(summary.net_cash_at_retirement)}, with ${formatPKR(
          summary.monthly_net_pension
        )}/mo total net pension.`
      );
    }
  }

  if (liveMetrics.length === 0) {
    liveMetrics.push(
      {
        label: "Net Cash at Retirement",
        value: formatPKR(summary.net_cash_at_retirement),
        sub: `Retires ${formatMonthLabel(result.retirement_ym)}`,
      },
      {
        label: "Monthly Net Pension",
        value: `${formatPKR(summary.monthly_net_pension)}/mo`,
        sub: `BPS-${pay.final_bps} · ${pg.qualifying_service_years_counted} yrs`,
      },
      {
        label: "GP Fund Final Balance",
        value: formatPKR(gp.final_balance),
        sub: `${gp.total_months} months`,
      }
    );
  }

  const citations: AdvisorCitation[] = matches.map((m) => ({
    rule_id: m.rule.id,
    title: m.rule.title,
    authority: m.rule.authority,
    category: m.rule.category,
    severity: m.rule.severity,
    score: Number(m.score.toFixed(2)),
    triggered: m.triggered,
    detail: m.advisory?.detail,
    recommended_action: m.rule.recommended_action,
  }));

  return {
    query,
    headline,
    paragraphs,
    liveMetrics: liveMetrics.slice(0, 4),
    citations,
    mode: "bm25_offline_neuro_symbolic",
  };
}
