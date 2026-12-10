/**
 * The confirm request for one click on a slip. Each click gets a fresh idempotency key: a stored
 * refusal would otherwise replay forever, so a retry could never succeed. Core still runs a
 * proposal at most once (it locks the row and re-checks its status).
 */
export function confirmRequest(): RequestInit {
  return {
    method: "POST",
    headers: { "idempotency-key": crypto.randomUUID() },
  };
}
