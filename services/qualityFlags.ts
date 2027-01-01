// The quality flags the ingest step writes on a page, and their GradeLoop form.
/**
 * The two quality flags, as the Assignment Maker (Fall) path writes them into the submission file,
 * byte for byte (freeze). On a GradeLoop file they are written with a colon in place of the dash
 * (coordinator 31 Dec 2026, 20:55, point 2, E107): a declared output change on that path only.
 */
export const QUALITY_FLAG_LOW_CONTRAST = 'Low contrast — the writing may be hard to read. More even light usually fixes it.';
export const QUALITY_FLAG_BLURRY = 'This page looks blurry — worth retaking now while you still have the paper.';
export const GRADELOOP_QUALITY_FLAG: Readonly<Record<string, string>> = {
  [QUALITY_FLAG_LOW_CONTRAST]: 'Low contrast: the writing may be hard to read. More even light usually fixes it.',
  [QUALITY_FLAG_BLURRY]: 'This page looks blurry: worth retaking now while you still have the paper.',
};
/** A GradeLoop file's flags: the two above with a colon; every other flag as it is. Idempotent. */
export const gradeLoopQualityFlags = (flags: readonly string[]): string[] =>
  flags.map(f => GRADELOOP_QUALITY_FLAG[f] ?? f);
