/**
 * gradeloopWording.ts: every line a student sees only on a GradeLoop assignment.
 *
 * **The bracketed lines are placeholders, not proposed wording.** The words are
 * written elsewhere and are put in here as given. Each placeholder carries its
 * number in the list of lines sent for wording, and `placeholdersLeft` names
 * those still waiting, so the suite can report them before a release.
 */

const waiting = (n: string, facts = ''): string => `[WORDS ${n}${facts ? `: ${facts}` : ''}]`;

export const GRADELOOP_WORDING = {
  /** 1. Beside a typed answer that asks for a number of words. */
  words: (written: number, asked: number): string => waiting('1', `${written} / ${asked}`),
  /** 2. Beside a typed answer close to its limit, and over it. */
  nearLimit: (written: number, limit: number): string => waiting('2 near', `${written} / ${limit}`),
  overLimit: (written: number, limit: number): string => waiting('2 over', `${written} / ${limit}`),
  /** 3. Download refused: an answer is too long. The units are listed under it. */
  tooLongHeading: waiting('3 heading'),
  tooLongBody: waiting('3 body'),
  tooLongClose: waiting('3 button'),
  tooLongUnit: (name: string, written: number, limit: number): string => `${name}: ${written} / ${limit}`,
  /** 4. A package of a kind this app does not know. */
  unknownPackage: waiting('4'),
  /** 5. A package that is damaged or incomplete. */
  damagedPackage: waiting('5'),
  /** 6. The heading over the reference material. */
  referenceHeading: waiting('6'),
  /** 7a. An image that could not be opened. */
  unreadableImage: (fileName: string): string => waiting('7a', fileName),
  /** 7b. Asked before a load replaces the answers on screen. */
  replaceHeading: waiting('7b heading'),
  replaceBody: waiting('7b body'),
  replaceYes: waiting('7b replace'),
  replaceNo: waiting('7b keep'),
  /** 7c. A backup made for another assignment, or another version of this one. */
  otherBackupHeading: waiting('7c heading'),
  otherBackupBody: waiting('7c body'),
  otherBackupYes: waiting('7c load'),
  otherBackupNo: waiting('7c keep'),
  /** 8. After the download. */
  downloadContents: waiting('8 contents'),
  downloadSubmit: waiting('8 submit'),
  /** 9. While the file is built. */
  building: waiting('9'),
  /** 15. Under the image box, where the older line states a size limit that is gone. */
  imageKinds: waiting('15'),
  /** 18. After a reload, when the browser no longer has some of the images. */
  imagesMissing: (images: number): string => waiting('18', String(images)),
} as const;

/** The numbers still waiting for words, for the suite's report. */
export const placeholdersLeft = (): string[] =>
  Object.values(GRADELOOP_WORDING)
    .map(v => (typeof v === 'string' ? v : (v as (...a: unknown[]) => string)('', 0, 0)))
    .flatMap(s => /^\[WORDS ([^\]:]+)/.exec(s)?.[1] ?? []);
