import type { Metadata } from "next";
import { Room } from "@/components/rooms/Room";
import { ConfirmEmail } from "@/components/signin/ConfirmEmail";

export const metadata: Metadata = { title: "Confirm your email" };

/** Where the link in a confirmation message leads: one card, one button. */
export default function VerifyEmailPage() {
  return (
    <Room id="search" as="main" className="notice-room">
      <ConfirmEmail />
    </Room>
  );
}
