// Renewing a loan from the member's side: the click is the confirmation. Shared by Home and the
// Book page so both word a refusal the same way.

export const RENEW_REFUSALS: Record<string, string> = {
  holds_waiting: "Can’t renew: someone is waiting for it.",
  renewal_limit_reached: "No renewals left on this loan.",
  loan_overdue: "Can’t renew an overdue loan. Return it at the desk.",
  demo_write_limit: "The demo’s daily limit is reached. Try again tomorrow.",
};

export const NETWORK_FAILURE = "That didn’t go through. Try again.";

export type RenewResult =
  | { ok: true; dueDate: string; renewals: number }
  | { ok: false; refused: string };

/** POST /loans/{id}/renew. The key carries the renewal count, so a retry can't renew twice. */
export async function renewLoan(
  loanId: string,
  renewals: number,
): Promise<RenewResult> {
  let res: Response;
  try {
    res = await fetch(`/api/v1/loans/${loanId}/renew`, {
      method: "POST",
      headers: { "Idempotency-Key": `renew-${loanId}-${renewals}` },
    });
  } catch {
    return { ok: false, refused: NETWORK_FAILURE };
  }
  if (!res.ok) {
    const problem = (await res.json().catch(() => ({}))) as {
      code?: string;
      title?: string;
    };
    return {
      ok: false,
      refused:
        RENEW_REFUSALS[problem.code ?? ""] ?? problem.title ?? NETWORK_FAILURE,
    };
  }
  const loan = (await res.json().catch(() => null)) as {
    dueDate: string;
    renewals?: number;
  } | null;
  if (!loan?.dueDate) return { ok: false, refused: NETWORK_FAILURE };
  return {
    ok: true,
    dueDate: loan.dueDate,
    renewals: loan.renewals ?? renewals + 1,
  };
}
