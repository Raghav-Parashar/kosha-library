"use client";

import { type ReactNode, useState } from "react";

/**
 * Several values in one text box. The words typed stay as typed: turning them into a list and back on
 * every keystroke would swallow the separator the moment it was typed.
 */
export function ListField({
  label,
  values,
  separator,
  max,
  onChange,
}: {
  label: ReactNode;
  values: string[];
  /** ";" for subjects: a heading can hold a comma ("Authors, Indic"). */
  separator: "," | ";";
  max: number;
  onChange: (values: string[]) => void;
}) {
  const [text, setText] = useState(values.join(`${separator} `));
  return (
    <label>
      {label}
      <input
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(
            e.target.value
              .split(separator)
              .map((v) => v.trim())
              .filter(Boolean)
              .slice(0, max),
          );
        }}
      />
    </label>
  );
}
