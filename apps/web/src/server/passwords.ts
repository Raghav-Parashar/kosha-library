// Better Auth's own password hashing (scrypt), so what is stored reads the same as its
// email-and-password accounts would. Server-only.
import type { Passwords } from "@kosha/core";
import { hashPassword, verifyPassword } from "better-auth/crypto";

export const passwords: Passwords = {
  hash: hashPassword,
  verify: (password, hash) => verifyPassword({ password, hash }),
};
