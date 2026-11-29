/**
 * This file contains functions for computing detailed information on paying loans
 * using pure BigInt math.
 */

import * as errors from '../errors.js';
import { TOTALS } from '../constants.js';
import type { ILoan, Loan } from '../debt/loan.js';
import * as primitives from '../shared/primitives.js';
import type {
  PaymentRecord,
  LoanPrincipals,
  LoansPaymentSchedule,
} from '../debt/paymentTypes.js';

/**
 * Calculates the extra amount in a payment after all loans' minimum payments are met.
 * Throws an exception if the payment provided is less than the collective minimum payments for all loans.
 *
 * @param {ILoan[]} loans The loans to allocate minimum payments
 * @param {bigint} payment The amount to pay across all loans (in cents)
 * @returns {bigint} The extra amount of payment (in cents)
 */
export function determineExtraPayment(
  loans: ILoan[],
  payment: bigint
): bigint {
  const totalMinPayment = loans.reduce((accumulator, loan) => accumulator + loan.minPayment, 0n);
  if (totalMinPayment > payment) {
    throw new errors.PaymentTooLowError(
      `Payment amount of ${payment} must be greater than ${totalMinPayment}`
    );
  }
  return payment - totalMinPayment;
}

/**
 * Calculates the carryover amount from loan N to loan N+1.
 *
 * @param {Loan} loan The loan serving as the base for carryover
 * @param {bigint} loanPayment The payment applied to the loan (in cents)
 * @param {bigint} loanFinalPayment The (partial) amount of the final payment to the loan (in cents)
 * @param {boolean} reduceMinimum Flag to reduce the total payment amount by a loan's minimum when that loan is paid off
 * @returns {bigint} The carryover to apply to the last payment on loan N+1 (in cents)
 */
export function determineCarryover(
  loan: Loan,
  loanPayment: bigint,
  loanFinalPayment: bigint,
  reduceMinimum: boolean,
): bigint {
  if (reduceMinimum) {
    const diff = loanPayment - loanFinalPayment - loan.minPayment;
    return diff > 0n ? diff : 0n;
  } else {
    const diff = loanPayment - loanFinalPayment;
    return diff > 0n ? diff : 0n;
  }
}

/**
 * Calculates the amortization schedule for a loan paid with a payment.
 *
 * @param {Loan} loan The loan to amortize payments for
 * @param {bigint} principal The amount borrowed (in cents)
 * @param {primitives.PaymentScheduleInput | null} payment The amount to pay to the loan's balance each period or generator
 * @param {number | null} numPayments The number of periods to make payments to the loan
 * @param {number} startPeriod An initial offset of periods to 'fast-forward' the state of the loan prior to calculation of each period
 * @param {bigint} carryover An additional amount to pay towards a loan, used when a residual amount is available from paying off the previous loan this period
 * @returns {PaymentRecord[]} The amortization schedule (in cents)
 */
export function amortizePayments(
  loan: Loan,
  principal: bigint,
  payment: primitives.PaymentScheduleInput | null,
  numPayments: number | null,
  startPeriod: number = 0,
  carryover: bigint = 0n
): PaymentRecord[] {
  const paymentStream = primitives.getPaymentStream(payment, loan.minPayment)();

  if (typeof payment === 'bigint') {
    loan.validatePayment(payment);
  }

  const actualNumPayments: number = (numPayments !== null)
    ? numPayments
    : loan.numPaymentsToZero(payment || loan.minPayment, principal, startPeriod);

  const amortizationSchedule: PaymentRecord[] = [];
  let principalRemaining = principal;

  for (let period = 0; period < actualNumPayments; period++) {
    const currentPeriod = startPeriod + period + 1;
    const interestThisPeriod = loan.accrueInterest(principalRemaining, currentPeriod);

    const nextPay = paymentStream.next({ period: currentPeriod, balance: principalRemaining });
    const payVal = nextPay.done ? 0n : nextPay.value;

    const paymentThisPeriod = period === actualNumPayments - 1
      ? payVal + carryover
      : payVal;

    // $1.00 in cents is 100n
    const isFinalPayment = principalRemaining <= (paymentThisPeriod - interestThisPeriod + 100n);

    const principalThisPeriod = isFinalPayment
      ? principalRemaining
      : paymentThisPeriod - interestThisPeriod;

    principalRemaining = principalRemaining - principalThisPeriod;
    amortizationSchedule.push({
      period: currentPeriod,
      principal: principalThisPeriod,
      interest: interestThisPeriod,
      principalRemaining,
    });
  }
  return amortizationSchedule;
}

/**
 * Calculates a wealth of information about paying off a set of loans with a total payment amount
 * or payment schedule stream.
 *
 * @param {Loan[]} loans The loans to pay off (in priority order)
 * @param {primitives.PaymentScheduleInput} payment The total amount budgeted each period or generator (in cents)
 * @param {boolean} [reduceMinimum=false] Flag to reduce the total payment amount by a loan's minimum when that loan is paid off
 * @param {number} [startPeriod=0] An initial offset of periods for aligning across lifecycle phases
 * @returns {LoansPaymentSchedule} Various totals and series of data regarding paying off the loans
 */
export function payLoans(
  loans: Loan[],
  payment: primitives.PaymentScheduleInput,
  reduceMinimum: boolean = false,
  startPeriod: number = 0
): LoansPaymentSchedule {
  const paymentSchedule: LoansPaymentSchedule = {};
  const loanPrincipalsRemaining: LoanPrincipals = {};
  const paymentStream = primitives.getPaymentStream(payment, 0n)();

  loans.forEach((loan) => {
    paymentSchedule[loan.id] = {
      lifetimeInterest: 0n,
      lifetimePrincipal: loan.currentBalance,
      amortizationSchedule: [],
    };
    loanPrincipalsRemaining[loan.id] = loan.currentBalance;
  });

  let reducedMinimums = 0n;
  let period = 0;
  const totalAmortizationSchedule: PaymentRecord[] = [];

  while (period < 1200) {
    const activeLoans = loans.filter((loan) => loanPrincipalsRemaining[loan.id] > 0n);
    if (activeLoans.length === 0) {
      break;
    }

    const currentPeriod = startPeriod + period + 1;
    const totalBalance = activeLoans.reduce(
      (sum, loan) => sum + loanPrincipalsRemaining[loan.id],
      0n
    );
    const nextPay = paymentStream.next({ period: currentPeriod, balance: totalBalance });
    const rawPayment = nextPay.done ? 0n : nextPay.value;
    const effectivePayment = rawPayment - reducedMinimums;

    let extraPool = determineExtraPayment(activeLoans, effectivePayment);
    let periodPrincipal = 0n;
    let periodInterest = 0n;
    let periodRemaining = 0n;
    let newlyReducedMinimums = 0n;

    for (const loan of activeLoans) {
      const principalBefore = loanPrincipalsRemaining[loan.id];
      const interestThisPeriod = loan.accrueInterest(principalBefore, currentPeriod);
      const paymentThisPeriod = loan.minPayment + extraPool;

      // $1.00 in cents is 100n
      const isFinalPayment = principalBefore <= (paymentThisPeriod - interestThisPeriod + 100n);
      const principalThisPeriod = isFinalPayment
        ? principalBefore
        : paymentThisPeriod - interestThisPeriod;
      const principalRemaining = principalBefore - principalThisPeriod;

      if (isFinalPayment) {
        const finalPayment = principalBefore + interestThisPeriod;
        extraPool = determineCarryover(loan, paymentThisPeriod, finalPayment, reduceMinimum);
        if (reduceMinimum) {
          newlyReducedMinimums += loan.minPayment;
        }
      } else {
        extraPool = 0n;
      }

      loanPrincipalsRemaining[loan.id] = principalRemaining;
      paymentSchedule[loan.id].amortizationSchedule.push({
        period: currentPeriod,
        principal: principalThisPeriod,
        interest: interestThisPeriod,
        principalRemaining,
      });

      periodPrincipal += principalThisPeriod;
      periodInterest += interestThisPeriod;
      periodRemaining += principalRemaining;
    }

    totalAmortizationSchedule.push({
      period: currentPeriod,
      principal: periodPrincipal,
      interest: periodInterest,
      principalRemaining: periodRemaining,
    });

    reducedMinimums += newlyReducedMinimums;
    period++;
  }

  let totalLifetimeInterest = 0n;
  let totalLifetimePrincipal = 0n;

  for (const loan of loans) {
    const loanLifetimeInterest = paymentSchedule[loan.id].amortizationSchedule.reduce(
      (lifetimeInterest: bigint, record: PaymentRecord) => lifetimeInterest + record.interest,
      0n
    );
    paymentSchedule[loan.id].lifetimeInterest = loanLifetimeInterest;
    paymentSchedule[loan.id].lifetimePrincipal = loan.currentBalance;
    totalLifetimeInterest += loanLifetimeInterest;
    totalLifetimePrincipal += loan.currentBalance;
  }

  paymentSchedule[TOTALS] = {
    lifetimeInterest: totalLifetimeInterest,
    lifetimePrincipal: totalLifetimePrincipal,
    amortizationSchedule: totalAmortizationSchedule,
  };

  return paymentSchedule;
}
