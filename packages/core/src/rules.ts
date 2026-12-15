// Pure circulation rules: fines, policy checks and predicted wait. No database.
import {
  type Calendar,
  closedDaysBetween,
  type LocalDate,
  openDaysLate,
} from "./dates";
import type { DomainErrorCode } from "./errors";

export interface Policy {
  memberType: "student" | "faculty" | "staff";
  loanDays: number;
  maxLoans: number;
  maxRenewals: number;
  maxHolds: number;
  finePerDayPaise: number;
  graceDays: number;
  fineCapPaise: number;
  maxOpenFinesPaise: number;
  holdShelfDays: number;
}

/** Stored on every fine so the amount can be explained later, even after the policy changes. */
export interface FineRule {
  version: 1;
  memberType: Policy["memberType"];
  finePerDayPaise: number;
  graceDays: number;
  fineCapPaise: number;
  timeZone: string;
  dueDate: LocalDate;
  returnDate: LocalDate;
  lateOpenDays: number;
  chargeableDays: number;
  closedDaysSkipped: LocalDate[];
  capped: boolean;
}

export interface FineResult {
  amountPaise: number;
  rule: FineRule;
}

/**
 * Overdue fine. Only open days after the due date count as late; the first `graceDays`
 * of those are free; the rest are charged per day, up to the cap.
 */
export function computeFine(
  calendar: Calendar,
  policy: Pick<
    Policy,
    "memberType" | "finePerDayPaise" | "graceDays" | "fineCapPaise"
  >,
  dueDate: LocalDate,
  returnDate: LocalDate,
): FineResult {
  const lateOpenDays = openDaysLate(calendar, dueDate, returnDate);
  const chargeableDays = Math.max(0, lateOpenDays - policy.graceDays);
  const uncapped = chargeableDays * policy.finePerDayPaise;
  const amountPaise = Math.min(uncapped, policy.fineCapPaise);
  return {
    amountPaise,
    rule: {
      version: 1,
      memberType: policy.memberType,
      finePerDayPaise: policy.finePerDayPaise,
      graceDays: policy.graceDays,
      fineCapPaise: policy.fineCapPaise,
      timeZone: calendar.timeZone,
      dueDate,
      returnDate,
      lateOpenDays,
      chargeableDays,
      closedDaysSkipped: closedDaysBetween(calendar, dueDate, returnDate),
      capped: uncapped > policy.fineCapPaise,
    },
  };
}

export interface CheckoutFacts {
  policy: Pick<Policy, "maxLoans" | "maxOpenFinesPaise">;
  copyStatus: string;
  activeLoans: number;
  openFinesPaise: number;
  /** Member whose ready hold has this copy set aside, if any. */
  readyHoldMemberId: string | null;
  borrowerId: string;
}

/** The first reason a checkout must be refused, or null when it may go ahead. */
export function checkoutBlocker(f: CheckoutFacts): DomainErrorCode | null {
  if (f.copyStatus === "on_hold_shelf") {
    if (f.readyHoldMemberId !== f.borrowerId) return "held_for_another_member";
  } else if (f.copyStatus !== "available") {
    return "copy_unavailable";
  }
  if (f.activeLoans >= f.policy.maxLoans) return "loan_limit_reached";
  if (f.openFinesPaise > f.policy.maxOpenFinesPaise)
    return "fines_over_threshold";
  return null;
}

export interface RenewalFacts {
  policy: Pick<Policy, "maxRenewals">;
  renewals: number;
  overdue: boolean;
  waitingHolds: number;
}

export function renewalBlocker(f: RenewalFacts): DomainErrorCode | null {
  if (f.overdue) return "loan_overdue";
  if (f.renewals >= f.policy.maxRenewals) return "renewal_limit_reached";
  if (f.waitingHolds > 0) return "holds_waiting";
  return null;
}

export interface HoldFacts {
  policy: Pick<Policy, "maxHolds">;
  openHolds: number;
  hasOpenHoldOnEdition: boolean;
  hasActiveLoanOfEdition: boolean;
}

export function holdBlocker(f: HoldFacts): DomainErrorCode | null {
  if (f.hasOpenHoldOnEdition) return "hold_exists";
  if (f.hasActiveLoanOfEdition) return "already_on_loan";
  if (f.openHolds >= f.policy.maxHolds) return "hold_limit_reached";
  return null;
}

export interface WaitInput {
  /** 1-based position among waiting holds. */
  position: number;
  /** Copies that circulate (not lost, damaged or withdrawn). */
  copies: number;
  /** Days left on each copy's current loan, if known; overdue loans count as 1. */
  daysLeftOnLoans: number[];
  medianLoanDays: number;
}

export interface WaitEstimate {
  /** Always an estimate. Never shown as a promise. */
  kind: "estimate";
  days: number;
  lowDays: number;
  highDays: number;
  position: number;
  copies: number;
  medianLoanDays: number;
}

/**
 * Predicted wait for the hold at `position`. The queue is first in, first out: whichever copy comes
 * back first goes to the earliest person still waiting, who keeps it for a median loan, so a later
 * place never waits less than an earlier one. Null when nothing circulates.
 */
export function predictWait(input: WaitInput): WaitEstimate | null {
  const { position, copies, medianLoanDays } = input;
  if (copies <= 0 || position <= 0) return null;
  // Copy i comes back at free[i], free[i] + m, free[i] + 2m, … and each return serves the next
  // place in line. Copies not on loan are counted as free after one median loan (`spare`), without
  // an array entry each. Place `position` is served at the earliest day by which `position` returns
  // have happened: found by binary search, so a long queue costs no more than a short one.
  const m = Math.max(1, Math.round(medianLoanDays));
  const free = input.daysLeftOnLoans
    .map((d) => Math.max(1, Math.ceil(d)))
    .sort((a, b) => a - b)
    .slice(0, copies);
  const spare = copies - free.length;
  const spareAt = m;
  const returnsFrom = (t: number, f: number) =>
    t < f ? 0 : Math.floor((t - f) / m) + 1;
  const returnsBy = (t: number) =>
    free.reduce((n, f) => n + returnsFrom(t, f), 0) +
    spare * returnsFrom(t, spareAt);
  let lo = free.reduce(
    (a, b) => Math.min(a, b),
    spare > 0 ? spareAt : Number.POSITIVE_INFINITY,
  );
  let hi = lo + (position - 1) * m;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (returnsBy(mid) >= position) hi = mid;
    else lo = mid + 1;
  }
  const days = lo;
  return {
    kind: "estimate",
    days,
    lowDays: Math.max(1, Math.floor(days * 0.7)),
    highDays: Math.ceil(days * 1.5),
    position,
    copies,
    medianLoanDays,
  };
}

/** Median of whole-day loan lengths, or `fallback` when there is no history. */
export function medianDays(lengths: number[], fallback: number): number {
  if (lengths.length === 0) return fallback;
  const s = [...lengths].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const v =
    s.length % 2
      ? (s[mid] as number)
      : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
  return Math.max(1, Math.round(v));
}
