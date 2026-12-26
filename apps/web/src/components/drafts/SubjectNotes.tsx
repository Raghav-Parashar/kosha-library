import type { CheckedSubject } from "@kosha/core";

const list = (s: CheckedSubject[]) => s.map((x) => x.given).join("; ");

/** After filing: what the Library of Congress's list made of the book's subjects. */
export function SubjectNotes({ subjects }: { subjects: CheckedSubject[] }) {
  if (subjects.length === 0) return null;
  const by = (status: CheckedSubject["status"]) =>
    subjects.filter((s) => s.status === status);
  const [changed, unknown, unchecked] = [
    by("changed"),
    by("unknown"),
    by("unchecked"),
  ];
  return (
    <span className="subject-notes">
      {changed.length > 0 && (
        <span>
          Filed under Library of Congress headings:{" "}
          {changed.map((s) => `${s.given} → ${s.filed}`).join("; ")}.
        </span>
      )}
      {unknown.length > 0 && (
        <span>
          Not Library of Congress headings, kept as written: {list(unknown)}.
        </span>
      )}
      {unchecked.length > 0 && (
        <span>
          The Library of Congress didn’t answer, so these weren’t checked:{" "}
          {list(unchecked)}.
        </span>
      )}
      {changed.length + unknown.length + unchecked.length === 0 && (
        <span>Every subject is a Library of Congress heading.</span>
      )}
    </span>
  );
}
