export type DomainErrorCode =
  | "not_found"
  | "forbidden"
  | "unauthenticated"
  | "validation_failed"
  | "copy_unavailable"
  | "held_for_another_member"
  | "loan_limit_reached"
  | "fines_over_threshold"
  | "already_returned"
  | "renewal_limit_reached"
  | "holds_waiting"
  | "loan_overdue"
  | "hold_exists"
  | "already_on_loan"
  | "hold_limit_reached"
  | "invalid_state"
  | "idempotency_key_reused"
  | "action_not_pending"
  | "sign_in_failed"
  | "sign_in_locked";

const TITLES: Record<DomainErrorCode, string> = {
  not_found: "Not found",
  forbidden: "Not allowed",
  unauthenticated: "Sign in first",
  validation_failed: "Invalid request",
  copy_unavailable: "This copy can't be lent right now",
  held_for_another_member: "This copy is set aside for someone else",
  loan_limit_reached: "Loan limit reached",
  fines_over_threshold: "Open fines are over the limit",
  already_returned: "Already returned",
  renewal_limit_reached: "No renewals left",
  holds_waiting: "Someone is waiting for this book",
  loan_overdue: "Overdue loans can't be renewed",
  hold_exists: "You already have a hold on this book",
  already_on_loan: "You already have this book",
  hold_limit_reached: "Hold limit reached",
  invalid_state: "Not possible in the current state",
  idempotency_key_reused:
    "Idempotency key already used for a different request",
  action_not_pending: "This suggestion is no longer open",
  sign_in_failed: "That didn’t match",
  sign_in_locked: "Too many tries",
};

/** A refusal from the domain rules. The API maps `code` to an HTTP status and a problem+json body. */
export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly title: string;
  readonly detail: Record<string, unknown> | undefined;

  constructor(
    code: DomainErrorCode,
    message?: string,
    detail?: Record<string, unknown>,
  ) {
    super(message ?? TITLES[code]);
    this.name = "DomainError";
    this.code = code;
    this.title = TITLES[code];
    this.detail = detail;
  }
}

export function isDomainError(e: unknown): e is DomainError {
  return e instanceof DomainError;
}

/** True for Postgres unique violations, whether raw or wrapped by Drizzle. */
export function isUniqueViolation(e: unknown, constraint?: string): boolean {
  for (
    let cur: unknown = e, i = 0;
    cur && i < 5;
    cur = (cur as { cause?: unknown }).cause, i++
  ) {
    const c = cur as { code?: string; constraint?: string; message?: string };
    if (c.code === "23505") {
      return (
        !constraint ||
        c.constraint === constraint ||
        (c.message ?? "").includes(constraint)
      );
    }
  }
  return false;
}
