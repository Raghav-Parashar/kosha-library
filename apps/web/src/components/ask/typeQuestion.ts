// A guided question types itself into the holder (MOTION.enquiry.typeMsPerChar). Framework-free so
// the "stop when the desk goes away" rule can be tested without a DOM.

export interface TypeQuestionOptions {
  /** Shows the text typed so far. */
  setText: (text: string) => void;
  /** False once this typing is stale: another chip, a keystroke, or the desk unmounted. */
  isCurrent: () => boolean;
  pause: (ms: number) => Promise<void>;
  msPerChar: number;
  /** Reduced motion: the whole question at once. */
  instant: boolean;
}

/** Resolves true only if the question was typed in full and is still current: the caller may ask. */
export async function typeQuestion(
  text: string,
  o: TypeQuestionOptions,
): Promise<boolean> {
  if (o.instant) {
    if (!o.isCurrent()) return false;
    o.setText(text);
    return o.isCurrent();
  }
  for (let i = 1; i <= text.length; i++) {
    if (!o.isCurrent()) return false;
    o.setText(text.slice(0, i));
    await o.pause(o.msPerChar);
  }
  return o.isCurrent();
}
