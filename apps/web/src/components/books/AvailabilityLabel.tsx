import type { Availability } from "./types";

export const AVAILABILITY_COLOR: Record<Availability, string> = {
  "on-shelf": "var(--on-shelf)",
  waitlist: "var(--waitlist)",
  "not-held": "var(--ink-2)",
  overdue: "var(--cloth-madder)",
};

/** Spine-label style status: a dot and the words, never colour alone. */
export function AvailabilityLabel({
  availability,
  children,
  className,
}: {
  availability: Availability;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[4px] border-[1.5px] px-2 py-0.5 font-mono font-semibold text-[12px] leading-[1.35] ${className ?? ""}`}
      style={{
        color: AVAILABILITY_COLOR[availability],
        borderColor: "currentColor",
      }}
    >
      <i
        aria-hidden="true"
        className="size-[7px] shrink-0 rounded-full bg-current"
      />
      {children}
    </span>
  );
}
