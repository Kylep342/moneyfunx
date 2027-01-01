/**
 * Pure BigInt types for progressive income tax, capital gains stacking,
 * payroll taxes, phase-outs, and pluggable jurisdiction rules.
 *
 * Conventions:
 * - Monetary amounts are represented in cents as `bigint` (e.g., 500_00n = $500.00).
 * - Rates are scaled by `RATE_SCALE` (1_000_000n = 100%, 220_000n = 22%).
 */

import type { InflationLimitOptions, InflationSchedule } from '../shared/inflation.js';
import type { PaymentScheduleInput } from '../shared/primitives.js';

export type FilingStatus =
  | 'single'
  | 'marriedFilingJointly'
  | 'marriedFilingSeparately'
  | 'headOfHousehold';

/**
 * A single progressive marginal bracket.
 * Using ascending `floor` thresholds starting at `0n` guarantees contiguous,
 * gap-free, overlap-free brackets with no null sentinel on the top bracket.
 */
export interface TaxBracket {
  /** Inclusive lower bound of taxable income in cents (first bracket must be 0n). */
  floor: bigint;
  /** Marginal tax rate scaled by RATE_SCALE (1_000_000n = 100%, 220_000n = 22%). */
  rate: bigint;
}

export interface TaxSchedule {
  brackets: readonly TaxBracket[];
  standardDeduction?: bigint;
  name?: string;
}

export interface BracketSlice {
  floor: bigint;
  /** Exclusive upper bound in cents, or null for the top unbounded bracket. */
  ceiling: bigint | null;
  rate: bigint;
  taxableInBracket: bigint;
  taxInBracket: bigint;
}

export interface BracketTaxResult {
  taxableIncome: bigint;
  totalTax: bigint;
  netIncome: bigint;
  /** Scaled by RATE_SCALE (0n when taxableIncome <= 0n). */
  effectiveRate: bigint;
  /** Statutory rate on the next cent of taxable income, scaled by RATE_SCALE. */
  marginalRate: bigint;
  slices: BracketSlice[];
}

export interface MarginalTaxResult {
  taxDelta: bigint;
  /** Scaled by RATE_SCALE (0n when deltaIncome === 0n). */
  effectiveMarginalRate: bigint;
}

export interface GrossUpResult {
  grossIncome: bigint;
  tax: BracketTaxResult;
}

export interface SolvedGrossUpResult {
  grossIncome: bigint;
  totalTax: bigint;
  netIncome: bigint;
}

export type PhaseOutRule =
  | {
      mode: 'linear';
      start: bigint;
      end: bigint;
    }
  | {
      /** IRS-style discrete reduction (e.g., $50 per $1,000 or fraction thereof). */
      mode: 'step';
      start: bigint;
      stepSize: bigint;
      reductionPerStep: bigint;
    }
  | {
      /** Binary cliff elimination: full amount at or below `threshold`, 0n strictly above `threshold` (e.g., IL personal exemption). */
      mode: 'cliff';
      threshold: bigint;
    };

export interface PayrollTaxRule {
  id: string;
  name: string;
  /** Base rate scaled by RATE_SCALE (e.g., 62_000n = 6.2% Social Security). */
  rate: bigint;
  /** Optional annual wage cap in cents (e.g., 176_100_00n). Omit for uncapped (Medicare). */
  wageBaseCap?: bigint;
  /** Optional additional surtax rate above `additionalThreshold` (e.g., 9_000n = 0.9%). */
  additionalRate?: bigint;
  additionalThreshold?: bigint;
}

export interface PayrollTaxBreakdown {
  id: string;
  name: string;
  taxableWages: bigint;
  baseTax: bigint;
  additionalTax: bigint;
  totalTax: bigint;
}

export interface TaxCredit {
  id?: string;
  name?: string;
  amount: bigint;
  /** Non-refundable credits floor tax at 0n; refundable credits can produce a net refund. */
  refundable?: boolean;
  phaseOut?: PhaseOutRule;
}

export type TaxBase = 'gross' | 'federalAGI' | 'federalTaxableIncome' | 'stateTaxableIncome';

export type LtcgMode = 'ordinary' | 'separate' | 'excluded';

export interface ExemptionRule {
  /** Whether the exemption reduces taxable income ('deduction') or tax directly ('credit', e.g., CA/OR). */
  kind: 'deduction' | 'credit';
  /** Total filer exemption already resolved for the rule's filing status (e.g., combined MFJ amount). */
  filerExemption: bigint;
  perDependent?: bigint;
  phaseOut?: PhaseOutRule;
}

export interface FederalTaxDeductionRule {
  /** Optional cap in cents (e.g., OR/MO capped federal tax deduction). Omit for uncapped. */
  cap?: bigint;
  phaseOut?: PhaseOutRule;
}

/**
 * Pure declarative representation of a jurisdiction's income tax rules for one
 * filing status and tax year.
 */
export interface JurisdictionTaxRule {
  id: string;
  name: string;
  level: 'federal' | 'state' | 'local';
  taxYear?: number;
  filingStatus?: FilingStatus;
  base: TaxBase;
  /** Optional state jurisdiction ID when `base === 'stateTaxableIncome'`; defaults to first state. */
  stateId?: string;
  /** Empty array represents 0% / no ordinary income tax. */
  ordinaryBrackets: readonly TaxBracket[];
  standardDeduction?: bigint;
  standardDeductionPhaseOut?: PhaseOutRule;
  /**
   * Whether itemized deductions can replace standardDeduction.
   * Defaults to `false` when `base` is `'federalTaxableIncome'` or `'stateTaxableIncome'`
   * (or when `standardDeduction` is undefined), and `true` otherwise.
   */
  allowItemizedDeduction?: boolean;
  exemption?: ExemptionRule;
  federalTaxDeduction?: FederalTaxDeductionRule;
  /** How long-term capital gains are taxed. Defaults to `'ordinary'`. */
  ltcgMode?: LtcgMode;
  /**
   * Whether separate LTCG brackets stack on top of ordinary taxable income.
   * Defaults to `true` (Federal IRS worksheet); set `false` for standalone LTCG taxes (e.g., WA).
   */
  ltcgStacked?: boolean;
  /** Required when `ltcgMode === 'separate'`. */
  ltcgBrackets?: readonly TaxBracket[];
  /** Optional partial LTCG exclusion rate scaled by RATE_SCALE (e.g., 300_000n = 30% excluded). */
  ltcgExclusionRate?: bigint;
  payrollRules?: readonly PayrollTaxRule[];
  defaultCredits?: readonly TaxCredit[];
}

export interface SelfEmploymentTaxResult {
  /** 92.35% of net self-employment profit (Schedule SE Line 4a). */
  netEarningsFromSE: bigint;
  oasdiTax: bigint;
  medicareTax: bigint;
  additionalMedicareTax: bigint;
  totalTax: bigint;
  /** Above-the-line AGI deduction: 50% of regular SE tax (excludes 0.9% Additional Medicare). */
  deductibleHalf: bigint;
}

export interface SocialSecurityTaxabilityResult {
  grossBenefits: bigint;
  provisionalIncome: bigint;
  taxableBenefits: bigint;
  /** taxableBenefits / grossBenefits scaled by RATE_SCALE (0n when grossBenefits <= 0n). */
  taxableRatio: bigint;
}

export interface CapitalGainLossResult {
  netShortTermGain: bigint;
  netLongTermGain: bigint;
  /** Net capital loss deducted against ordinary income (capped at $3,000, or $1,500 MFS). */
  ordinaryLossDeduction: bigint;
  shortTermLossCarryforward: bigint;
  longTermLossCarryforward: bigint;
  totalLossCarryforward: bigint;
}

export interface QbiOptions {
  /** Whether the business is a Specified Service Trade or Business (SSTB) subject to full phase-out. */
  isSstb?: boolean;
  /** Optional W-2 wage / UBIA limit in cents applied above the QBI threshold. */
  w2WagesLimit?: bigint;
}

export interface AmtResult {
  amti: bigint;
  allowableExemption: bigint;
  amtTaxableExcess: bigint;
  tentativeMinimumTax: bigint;
  /** max(0n, tentativeMinimumTax - regularIncomeTax). */
  amtOwed: bigint;
}

export type IncomeBucketKey =
  | 'wages'
  | 'selfEmploymentIncome'
  | 'unearnedOrdinaryIncome'
  | 'investmentOrdinaryIncome'
  | 'shortTermCapitalGains'
  | 'longTermCapitalGains';

export interface IncomeBreakdownInput {
  /** Earned W-2 wages/salary (subject to FICA/payroll tax and ordinary income tax). */
  wages?: bigint;
  /** Net Schedule C / 1099 self-employment income (subject to SE tax + 50% AGI deduction). */
  selfEmploymentIncome?: bigint;
  /** Non-wage, non-investment ordinary income (Traditional 401k/IRA withdrawals, pensions). No FICA. */
  unearnedOrdinaryIncome?: bigint;
  /** Taxable investment ordinary income (interest, non-qualified dividends). No FICA; counts toward NII. */
  investmentOrdinaryIncome?: bigint;
  /** Gross annual Social Security benefits (0% / 50% / 85% taxable via provisional income formula). */
  socialSecurityBenefits?: bigint;
  /** Short-term capital gains (taxed as ordinary income; counts toward NII; no FICA). */
  shortTermCapitalGains?: bigint;
  /** Short-term capital losses (current year + prior ST carryforward). */
  shortTermCapitalLosses?: bigint;
  /** Long-term capital gains and qualified dividends (counts toward NII; no FICA). */
  longTermCapitalGains?: bigint;
  /** Long-term capital losses (current year + prior LT carryforward). */
  longTermCapitalLosses?: bigint;
  /** Non-taxable income (e.g., Roth withdrawals, municipal bond interest). Included in gross/net cashflow and SS provisional income. */
  taxExemptIncome?: bigint;
}

export interface PreTaxDeductionsInput {
  /** Reduces federal/state income tax, NOT FICA (e.g., Traditional 401k/403b/IRA). */
  incomeTaxOnly?: bigint;
  /** Reduces BOTH income tax and FICA (e.g., payroll HSA, Section 125 health premiums). */
  ficaAndIncomeTax?: bigint;
}

export interface IncomeTaxInput {
  filingStatus: FilingStatus;
  income: IncomeBreakdownInput;
  preTaxDeductions?: PreTaxDeductionsInput;
  itemizedDeductions?: bigint;
  /** Optional per-jurisdiction itemized deduction overrides keyed by jurisdiction id (e.g., excluding SALT). */
  stateItemizedDeductions?: Record<string, bigint>;
  /** Optional Section 199A Qualified Business Income (pass-through / sole-prop profit eligible for 20% QBI deduction). */
  qualifiedBusinessIncome?: bigint;
  qbiOptions?: QbiOptions;
  /** Optional AMT preference / adjustment addbacks (e.g., ISO bargain element, SALT itemized deduction addback). */
  amtPreferenceItems?: bigint;
  dependents?: number;
  /** Additional user-supplied credits keyed by jurisdiction id (or 'federal'). */
  credits?: Record<string, readonly TaxCredit[]>;
  federal: JurisdictionTaxRule | TaxJurisdictionPlugin;
  states?: readonly (JurisdictionTaxRule | TaxJurisdictionPlugin)[];
  locals?: readonly (JurisdictionTaxRule | TaxJurisdictionPlugin)[];
  /** Optional delta in cents used to compute combined effective marginal rate. Defaults to 100_00n ($100). */
  marginalDelta?: bigint;
}

export interface JurisdictionEvalContext {
  input: IncomeTaxInput;
  grossIncome: bigint;
  federalAGI: bigint;
  /** Federally taxable portion of Social Security benefits included in federalAGI. */
  taxableSocialSecurity: bigint;
  /** Schedule D capital gain/loss netting result (net gains, ordinary offset, carryforwards). */
  capitalGainLoss: CapitalGainLossResult;
  /** Schedule SE self-employment tax result. */
  selfEmploymentTax: SelfEmploymentTaxResult;
  federal?: JurisdictionTaxResult;
  states?: readonly JurisdictionTaxResult[];
}

/**
 * Pluggable jurisdiction pack supplying declarative rules per filing status
 * plus optional escape-hatch hooks for statutory outliers (NIIT, surtaxes, recapture).
 */
export interface TaxJurisdictionPlugin {
  id: string;
  name: string;
  level: 'federal' | 'state' | 'local';
  taxYear: number;
  getRule(filingStatus: FilingStatus): JurisdictionTaxRule;
  adjustTaxableIncome?(taxableIncome: bigint, ctx: JurisdictionEvalContext): bigint;
  adjustTax?(preliminaryTax: bigint, taxableIncome: bigint, ctx: JurisdictionEvalContext): bigint;
  index?(
    inflation: InflationSchedule,
    period: number,
    periodsPerYear: number,
    options?: InflationLimitOptions
  ): TaxJurisdictionPlugin;
}

export interface JurisdictionTaxResult {
  id: string;
  name: string;
  level: 'federal' | 'state' | 'local';
  baseIncome: bigint;
  deductionUsed: bigint;
  exemptionDeduction: bigint;
  ordinaryTaxableIncome: bigint;
  ltcgTaxableIncome: bigint;
  ordinaryTax: BracketTaxResult;
  ltcgTax: BracketTaxResult;
  payrollTaxes: PayrollTaxBreakdown[];
  payrollTotalTax: bigint;
  adjustmentTax: bigint;
  creditsApplied: bigint;
  totalTax: bigint;
  /** totalTax / grossIncome scaled by RATE_SCALE (0n when grossIncome <= 0n). */
  effectiveRate: bigint;
  /** Statutory bracket rate on the next cent of ordinary taxable income (RATE_SCALE). */
  marginalOrdinaryRate: bigint;
}

export interface IncomeTaxResult {
  filingStatus: FilingStatus;
  grossIncome: bigint;
  federalAGI: bigint;
  taxableSocialSecurity: bigint;
  capitalGainLoss: CapitalGainLossResult;
  selfEmploymentTax: SelfEmploymentTaxResult;
  federal: JurisdictionTaxResult;
  states: JurisdictionTaxResult[];
  locals: JurisdictionTaxResult[];
  totalTax: bigint;
  netIncome: bigint;
  /** Combined effective rate across all layers (RATE_SCALE). */
  effectiveRate: bigint;
  /** Combined effective marginal rate on the next `marginalDelta` of ordinary income (RATE_SCALE). */
  marginalRate: bigint;
}

export interface TaxRegistry {
  register(plugin: TaxJurisdictionPlugin): void;
  get(id: string, taxYear: number): TaxJurisdictionPlugin | undefined;
  has(id: string, taxYear: number): boolean;
  list(): TaxJurisdictionPlugin[];
}

export type PaycheckPreTax401kSpec =
  | {
      /** Smoothly splits an annual dollar amount across paychecks. */
      mode: 'annual';
      annualAmount: bigint;
    }
  | {
      /** Deducts a percentage of each check's W-2 wages (RATE_SCALE) until hitting `annualCap`. */
      mode: 'percent';
      /** Rate scaled by RATE_SCALE (e.g., 150_000n = 15% of W-2 wages). */
      rate: bigint;
      /** Statutory or user elective deferral cap in cents (e.g., 24_500_00n). */
      annualCap: bigint;
    };

export type PaycheckMilestone =
  | 'oasdiCapHit'
  | 'additionalMedicareStarted'
  | 'preTax401kCapHit';

export interface PaycheckScheduleInput {
  /** Base annual tax input (filingStatus, income, preTaxDeductions, federal, states, locals, etc.). */
  taxInput: IncomeTaxInput;
  /** Number of pay periods per year (e.g., 12 monthly, 24 semi-monthly, 26 bi-weekly, 52 weekly). */
  periodsPerYear: number;
  /** Optional 401(k) per-check deferral spec (overrides `taxInput.preTaxDeductions.incomeTaxOnly` if provided). */
  preTax401k?: PaycheckPreTax401kSpec;
  /** Optional annual post-tax deductions (Roth 401k, ESPP, after-tax benefits) in cents. Reduces netDeposit only. */
  annualPostTaxDeductions?: bigint;
  /** Optional employer 401(k) match rate on W-2 wages scaled by RATE_SCALE (informational wealth metric; untaxed). */
  employerMatchRate?: bigint;
  /**
   * Optional per-period base W-2 wage generator (1-indexed periods 1..periodsPerYear).
   * When provided, replaces the even distribution of `taxInput.income.wages` for each check
   * (enabling mid-year raises, unpaid leave, or $0 layoff windows). Any `periodWageOverrides`
   * bonuses are still added on top of the scheduled period wage.
   */
  wageSchedule?: PaymentScheduleInput;
  /**
   * Optional per-period extra W-2 wage events (e.g., bonuses, RSU vests) keyed by 1-indexed period.
   * When omitted, `taxInput.income` is distributed evenly across `periodsPerYear`.
   */
  periodWageOverrides?: Readonly<Record<number, bigint>>;
}

export interface PaycheckPeriodRecord {
  /** 1-indexed pay period (1..periodsPerYear). */
  period: number;
  grossPay: bigint;
  preTax401k: bigint;
  preTaxFica: bigint;
  postTaxDeductions: bigint;
  employerMatch: bigint;
  federalIncomeTax: bigint;
  oasdiTax: bigint;
  medicareTax: bigint;
  additionalMedicareTax: bigint;
  selfEmploymentTax: bigint;
  stateTax: bigint;
  localTax: bigint;
  totalTax: bigint;
  /** Cash hitting the employee's bank account: max(0n, grossPay - preTax401k - preTaxFica - postTaxDeductions - totalTax). */
  netDeposit: bigint;
  ytdGross: bigint;
  ytdFicaWages: bigint;
  ytdPreTax401k: bigint;
  ytdNetDeposit: bigint;
  /** Milestone flags triggered on this exact check. */
  milestones: PaycheckMilestone[];
}

export interface PaycheckScheduleResult {
  periodsPerYear: number;
  annualTaxResult: IncomeTaxResult;
  records: PaycheckPeriodRecord[];
  firstCheckNet: bigint;
  lastCheckNet: bigint;
  /** 1-indexed pay period where YTD FICA wages hit the OASDI wage base cap, or null if never reached. */
  oasdiCapPeriod: number | null;
  /** 1-indexed pay period where Additional Medicare (+0.9%) first applies, or null if never reached. */
  additionalMedicarePeriod: number | null;
  /** 1-indexed pay period where percent-mode 401(k) hits its annual cap before the final check, or null. */
  preTax401kCapPeriod: number | null;
  annualEmployerMatch: bigint;
  annualPostTaxDeductions: bigint;
  annualNetDeposit: bigint;
}

export interface PreTaxDeltaOptions {
  /** Candidate pre-tax amount in cents (e.g., 24_500_00n). */
  candidateAmount: bigint;
  /** Which pre-tax bucket is being varied. Defaults to `'incomeTaxOnly'` (Traditional 401k/IRA). */
  bucket?: 'incomeTaxOnly' | 'ficaAndIncomeTax';
  /** Optional comparison baseline amount in cents. Defaults to `0n` (pure Traditional vs. Roth). */
  baselineAmount?: bigint;
  /** Optional annual post-tax deductions in cents when computing take-home deltas. */
  postTaxDeductions?: bigint;
}

export interface PreTaxDeltaResult {
  baselineAmount: bigint;
  candidateAmount: bigint;
  contributionDelta: bigint;
  baselineTax: IncomeTaxResult;
  candidateTax: IncomeTaxResult;
  /** Positive when candidate reduces total tax compared to baseline (baselineTax.totalTax - candidateTax.totalTax). */
  taxSavings: bigint;
  /** taxSavings / |contributionDelta| scaled by RATE_SCALE (0n when contributionDelta === 0n). */
  effectiveSavingsRate: bigint;
  baselineTakeHome: bigint;
  candidateTakeHome: bigint;
  /** candidateTakeHome - baselineTakeHome (negative when increasing pre-tax contribution, cushioned by taxSavings). */
  takeHomeDelta: bigint;
}

export type IncomeTaxGrossUpBaseInput = Omit<IncomeTaxInput, 'income'> & {
  baselineIncome?: IncomeBreakdownInput;
};

export interface IncomeTaxGrossUpResult {
  targetNet: bigint;
  requiredGrossForBucket: bigint;
  result: IncomeTaxResult;
}

export interface UsWithholdingRules {
  /** Flat federal supplemental withholding rate up to threshold (RATE_SCALE: 220_000n = 22%). */
  supplementalBaseRate: bigint;
  /** Mandatory supplemental withholding rate above threshold (RATE_SCALE: 370_000n = 37%). */
  supplementalHighRate: bigint;
  /** Annual supplemental wage threshold in cents (100_000_000n = $1,000,000.00). */
  supplementalHighThreshold: bigint;
  /** Form 2210 de minimis balance-due threshold in cents (100_000n = $1,000.00). */
  safeHarborMinOwed: bigint;
  /** Current-year Form 2210 safe harbor percentage (RATE_SCALE: 900_000n = 90%). */
  safeHarborCurrentYearRate: bigint;
  /** Prior-year safe harbor percentage below high-income AGI threshold (RATE_SCALE: 1_000_000n = 100%). */
  safeHarborPriorYearBaseRate: bigint;
  /** Prior-year safe harbor percentage at/above high-income AGI threshold (RATE_SCALE: 1_100_000n = 110%). */
  safeHarborPriorYearHighRate: bigint;
  /** Prior-year AGI threshold for 110% rule in cents (15_000_000n = $150,000; 7_500_000n = $75,000 for MFS). */
  safeHarborPriorYearHighAgiThreshold: Readonly<Record<FilingStatus, bigint>>;
}

export type SupplementalWithholdingRules = Pick<
  UsWithholdingRules,
  'supplementalBaseRate' | 'supplementalHighRate' | 'supplementalHighThreshold'
>;

export interface SupplementalWithholdingGapInput {
  /** Annual bonus / RSU vesting amount in cents (>= 0n). */
  supplementalIncome: bigint;
  /** Computed annual IncomeTaxResult (used to derive top active federal ordinary bracket rate). */
  taxResult: IncomeTaxResult;
  /** Optional custom supplemental rules; defaults to IRS 22% / 37% at $1,000,000. */
  rules?: SupplementalWithholdingRules;
}

export interface SupplementalWithholdingGapResult {
  amount: bigint;
  /** Effective flat supplemental withholding rate (RATE_SCALE). */
  effectiveFlatRate: bigint;
  /** Top active federal ordinary marginal bracket rate (RATE_SCALE). */
  federalMarginalRate: bigint;
  /** Estimated federal tax withheld at flat supplemental rates in cents. */
  withheldAtFlatRate: bigint;
  /** Estimated federal ordinary tax owed at the marginal rate in cents. */
  estimatedFederalTax: bigint;
  /** Under-withholding gap in cents: max(0n, estimatedFederalTax - withheldAtFlatRate). */
  shortfall: bigint;
}

export interface WithholdingCheckupInput {
  /** Computed annual IncomeTaxResult for the earner's projected full-year income. */
  taxResult: IncomeTaxResult;
  /** Total regular pay periods in the calendar year (e.g., 12, 24, 26, 52). */
  periodsPerYear: number;
  /** Regular paychecks already received this year (clamped to 0..periodsPerYear). */
  checksCompleted: number;
  /** Federal income tax withheld YTD in cents. */
  ytdFederalWithheld: bigint;
  /** State + local income tax withheld YTD in cents. */
  ytdStateWithheld: bigint;
  /** Current per-check federal income tax withholding in cents. */
  currentPerCheckFederal: bigint;
  /** Current per-check state + local income tax withholding in cents. */
  currentPerCheckState: bigint;
  /** Optional filing status override (defaults to `taxResult.filingStatus`). */
  filingStatus?: FilingStatus;
  /** Optional bonus / RSU amount in cents to evaluate the supplemental withholding gap. */
  supplementalIncome?: bigint;
  /** Optional prior-year total federal tax (Form 1040 Line 24) in cents for prior-year safe harbor check. */
  priorYearFederalTax?: bigint;
  /** Optional prior-year AGI in cents (determines 100% vs. 110% prior-year safe harbor). */
  priorYearAgi?: bigint;
  /** Optional custom IRS rules override. */
  rules?: UsWithholdingRules;
}

export interface WithholdingCheckupResult {
  periodsPerYear: number;
  checksCompleted: number;
  checksRemaining: number;
  /** Expected Form 1040 federal liability in cents: federalIncomeTax + selfEmploymentTax. */
  expectedFederalLiability: bigint;
  /** Expected combined state + local tax liability in cents. */
  expectedStateLocalLiability: bigint;
  projectedFederalWithheld: bigint;
  projectedStateWithheld: bigint;
  /** Positive = projected refund, negative = projected amount owed in April. */
  federalBalance: bigint;
  /** Positive = projected state/local refund, negative = projected amount owed. */
  stateBalance: bigint;
  combinedBalance: bigint;
  /** Ceiling per-remaining-check extra federal withholding (Form W-4 Step 4(c)) to break even, or 0n. */
  extraFederalPerRemainingCheck: bigint;
  /** Ceiling per-remaining-check extra state withholding to break even, or 0n. */
  extraStatePerRemainingCheck: bigint;
  /** Projected federal withholding / expectedFederalLiability scaled by RATE_SCALE (1_000_000n = 100%). */
  federalCoverageRate: bigint;
  /** True if Form 2210 safe harbor is satisfied (owed < $1,000, >= 90% current year, or >= 100%/110% prior year). */
  meetsSafeHarbor: boolean;
  /** Additional federal withholding in cents needed to reach the lowest applicable safe harbor target (0n if met). */
  safeHarborShortfall: bigint;
  supplementalGap: SupplementalWithholdingGapResult | null;
}
