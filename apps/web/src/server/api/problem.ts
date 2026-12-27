// RFC 9457 problem details (application/problem+json).
import { type DomainErrorCode, isDomainError } from "@kosha/core";

export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  /** Stable machine-readable code. */
  code: string;
  errors?: { path: string; message: string }[];
  [extension: string]: unknown;
}

export const PROBLEM_CONTENT_TYPE = "application/problem+json";

const STATUS: Partial<Record<DomainErrorCode, number>> = {
  not_found: 404,
  forbidden: 403,
  unauthenticated: 401,
  validation_failed: 422,
  idempotency_key_reused: 422,
  sign_in_failed: 401,
  sign_in_locked: 429,
};

/** An API-level refusal that becomes a problem+json response. */
export class ProblemError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly title: string,
    readonly detail?: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(detail ?? title);
    this.name = "ProblemError";
  }
}

export function problemFrom(err: unknown, instance: string): Problem {
  if (err instanceof ProblemError) {
    return {
      type: `urn:kosha:problem:${err.code}`,
      title: err.title,
      status: err.status,
      ...(err.detail ? { detail: err.detail } : {}),
      instance,
      code: err.code,
      ...err.extra,
    };
  }
  if (isDomainError(err)) {
    return {
      type: `urn:kosha:problem:${err.code}`,
      title: err.title,
      status: STATUS[err.code] ?? 409,
      ...(err.message !== err.title ? { detail: err.message } : {}),
      instance,
      code: err.code,
    };
  }
  return {
    type: "urn:kosha:problem:internal",
    title: "Something went wrong",
    status: 500,
    instance,
    code: "internal",
  };
}

export function problemResponse(
  p: Problem,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(p), {
    status: p.status,
    headers: {
      "content-type": PROBLEM_CONTENT_TYPE,
      "cache-control": "no-store",
      ...headers,
    },
  });
}
