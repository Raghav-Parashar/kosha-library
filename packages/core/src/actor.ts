import type { AgeBand } from "./ages";
import { DomainError } from "./errors";

export type Role = "member" | "librarian" | "admin";

/**
 * Who is acting. Built only from the server session, never from request input or model output.
 * See .claude/claude-security-guidance.md.
 */
export interface Actor {
  userId: string;
  memberId: string;
  libraryId: string;
  role: Role;
  /** Which books this account may see; read it through readerBand(). */
  ageBand: AgeBand;
  /** Set when signed in as a demo persona. */
  persona?: string | undefined;
}

export function isStaff(actor: Actor): boolean {
  return actor.role === "librarian" || actor.role === "admin";
}

export function requireStaff(actor: Actor): void {
  if (!isStaff(actor))
    throw new DomainError("forbidden", "Only library staff can do this");
}

/**
 * Resolves whose record an action is for. Members act only for themselves; staff may act for any
 * member of their library. A member naming someone else is refused.
 */
export function subjectMemberId(
  actor: Actor,
  requested: string | undefined,
): string {
  if (requested === undefined || requested === actor.memberId)
    return actor.memberId;
  requireStaff(actor);
  return requested;
}

/** Owners and staff may see a member's records. Everyone else gets "not found", so ids don't leak. */
export function assertCanSee(actor: Actor, ownerMemberId: string | null): void {
  if (isStaff(actor)) return;
  if (ownerMemberId === null || ownerMemberId !== actor.memberId)
    throw new DomainError("not_found");
}
