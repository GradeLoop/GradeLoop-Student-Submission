/**
 * gradeloopWording.ts: every line a student sees only on a GradeLoop assignment.
 *
 * The words are written elsewhere and are put in here as given: do not edit one
 * to improve it. A new line waits as its number in brackets, `[WORDS 19]`, until its
 * words come. `placeholdersLeft` names those, and none may be in a build that
 * students get.
 */

export const GRADELOOP_WORDING = {
  /** 1. Beside a typed answer that asks for a number of words. */
  words: (written: number, asked: number): string => `Asked for: at least ${asked} words. You have ${written}.`,
  /** 2. Beside a typed answer close to its limit, and over it. */
  nearLimit: (written: number, limit: number): string => `${written} of ${limit} characters`,
  overLimit: (written: number, limit: number): string =>
    `Too long by ${written - limit} ${written - limit === 1 ? 'character' : 'characters'}. Shorten this answer to download.`,
  /** 3. Download refused: an answer is too long. The units are listed under it. */
  tooLongHeading: 'An answer is too long',
  tooLongBody: 'Shorten these answers, then download again:',
  tooLongClose: 'Back to my answers',
  tooLongUnit: (name: string, written: number, limit: number): string => `${name}: ${written} / ${limit}`,
  /** 4. A package of a kind this app does not know. */
  unknownPackage: 'This assignment file is newer than this version of the app. Reload the page to get the latest app, then open the file again.',
  /** 5. A package that is damaged or incomplete. */
  damagedPackage: 'This assignment file is damaged or incomplete. Get the file again from your instructor\'s course page.',
  /** 6. The heading over the reference material. */
  referenceHeading: 'Reference material',
  /** 7a. An image that could not be opened. */
  unreadableImage: (fileName: string): string => `${fileName} cannot be opened. Try a JPEG or PNG, or take the photo again.`,
  /** 7b. Asked before a load replaces the answers on screen. */
  replaceHeading: 'Replace your answers?',
  replaceBody: 'Opening this file replaces the answers you have typed and the images you have added.',
  replaceYes: 'Replace my answers',
  replaceNo: 'Keep my answers',
  /** 7c. A backup made for another assignment, or another version of this one. */
  otherBackupHeading: 'This backup is for a different assignment',
  otherBackupBody: 'The backup was made for another assignment, or for an earlier version of this one. Opening the backup replaces the answers on screen.',
  otherBackupYes: 'Open the backup anyway',
  otherBackupNo: 'Keep my answers',
  /** 8. After the download. */
  downloadContents: 'Your file holds your typed answers and your images, ready to hand in.',
  downloadSubmit: 'Hand in this file where your instructor asked.',
  /** 9. While the file is built. */
  building: 'Making your file...',
  /** 15. Under the image box, where the older line states a size limit that is gone. */
  imageKinds: 'PNG, JPG or HEIC. Large photos are made smaller for you.',
  /** 24. Above the first question, in an app's built-in browser, where an answer asks for an image. */
  inAppHeading: 'You are in an app\'s built-in browser.',
  inAppWhy: 'It has less memory than your phone\'s own browser, and a photograph can fail to load without saying so. Open this page in Chrome or Safari instead: tap the menu in the corner and choose "Open in browser".',
  inAppCarryOn: 'You can carry on here if you would rather: nothing is blocked. Check that every photo you add appears in your answer.',
  /** 18. After a reload, when the browser no longer has some of the images. */
  imagesMissing: (images: number): string =>
    images === 1
      ? '1 of your images is no longer in this browser. Your typed answers are kept. Add that image again before you download.'
      : `${images} of your images are no longer in this browser. Your typed answers are kept. Add those images again before you download.`,
} as const;

/** The numbers still waiting for words, for the suite's report. */
export const placeholdersLeft = (): string[] =>
  Object.values(GRADELOOP_WORDING)
    .map(v => (typeof v === 'string' ? v : (v as (...a: unknown[]) => string)('', 0, 0)))
    .flatMap(s => /\[WORDS ([^\]:]+)/.exec(s)?.[1] ?? []);
