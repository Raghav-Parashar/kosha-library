// English ordinals that work for every number: 1st 2nd 3rd 4th … 11th 12th 13th … 21st 101st 111th.
export function ordinalWord(n: number): string {
  const mod100 = n % 100;
  const suffix =
    mod100 >= 11 && mod100 <= 13
      ? "th"
      : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ??
        "th");
  return `${n}${suffix}`;
}

export function ordinal(n: number): string {
  return ordinalWord(n).toUpperCase();
}
