/**
 * genericWording.ts — every NEW sentence a student sees on the generic-sheet
 * path, and nowhere else.
 *
 * `WORKORDER_SS_PAGE_LABELLING_2026-09-24` §5: every new string a student sees
 * goes to Andre for approval before it ships. Keeping them in one file makes
 * that approval one file to read and one file to edit, and lets a test hold
 * all of them to the platform-neutral rule at once.
 *
 * **STATUS: APPROVED by Andre, 2026-09-25**, with two changes: `reviewIntro`
 * and `unlabelledNote` no longer say "grader". EEC130A students submit reader
 * work and conventional homework through this same app, and the app cannot
 * tell the two apart, so no student-facing sentence may assume a grader exists.
 * A change to any string here needs approval again.
 *
 * **APPROVED by Andre, 2026-10-07** (`FINDINGS_SS_MULTIPART_PAGES_2026-10-07`
 * §4, ruling A): `choosePrompt`, `choosePlaceholder` and `partsPrompt` below,
 * and the dropdown's "Problem N: {the problem's name}" (or "Problem N") for a
 * multi-part problem, built in `GenericPageReview.tsx`.
 *
 * Strings the generic path REUSES unchanged from the printed-sheet path are
 * not here: "Looks right", "Something is wrong", "Flagged", "Not checked yet",
 * "{n} of {m} checked", the blank-page sentence, and the download gate's
 * heading, headline, choice and buttons.
 *
 * **"answer page" became "answer template", 2026-10-10**, in `notTheAnswerPage`
 * (twice), by `WORKORDER_SS_SUBMISSION_RULE_PER_ASSIGNMENT_2026-10-10` "Done
 * when" 4, which is Andre's direction. Nothing else in the sentence moved.
 *
 * The flagging footnote in `GenericPageReview.tsx` is no longer the printed
 * sheet's: its second sentence is "The flag goes with your submission, beside
 * the picture." (approved 2026-09-25), because the printed sheet's version
 * sends the flag "to your grader".
 */

export const GENERIC_WORDING = {
  /** PageUploader, before the photograph controls. §2 item 8: one line, no platform. */
  noIdentityReminder:
    'Do not write your name, student ID or email address anywhere on your pages.',

  /** PageUploader, on a page that registered. Replaces "Read as page k of n." */
  pageReadOk: 'This page lined up.',

  /** PageUploader, on a photograph of some other sheet. Replaces the layout-mismatch sentence. */
  notTheAnswerPage:
    'This is not the answer template this assignment uses, so nothing was taken from it. ' +
    'Write your answers on the GradeBridge answer template.',

  /** PageUploader footer. Replaces the sentence about the code in the top-right corner. */
  uploaderFooter:
    'You can photograph your pages in any order. In the next section, say which part each page is.',

  /** GenericPageReview. */
  reviewHeading: 'Say which part each page is, then check it',
  reviewIntro:
    'This is exactly what is collected from each page: the box, under the part you choose. ' +
    'You can change a part at any time.',
  photoHeading: (n: number): string => `Photo ${n}`,
  // APPROVED by Andre, 7 October 2026 (FINDINGS_SS_MULTIPART_PAGES_2026-10-07
  // §4, ruling A). The page is labelled by problem first, so `choosePrompt` and
  // `choosePlaceholder` replace "Which part is this page?" and "Choose a part",
  // and `partsPrompt` is new. "...this page for?", not "...this page?",
  // because a page is not a problem.
  choosePrompt: 'Which problem is this page for?',
  choosePlaceholder: 'Choose a problem',
  // CLEARED by André Knoesen, 11 Nov 2026 15:10. Since Phase 1.1 (EEC170-120)
  // no part starts ticked, so "Untick any that are not." was no longer true.
  // The review golden was amended for this one string and nothing else.
  partsPrompt: 'Which parts of it are on this page? Tick each one.',
  // GradeLoop's handwritten files only (H2): one choice per page, each a unit or a page group.
  // The Fall wording before 7 October 2026, with "for" as in `choosePrompt`. Cleared by André
  // Knoesen, by voice, 30 Dec 2026, 18:36 ("Okay, I'm clearing them").
  chooseOnePrompt: 'Which part is this page for?',
  choosePlaceholderOne: 'Choose a part',
  // CLEARED by André Knoesen, 11 Nov 2026 15:10 (Phase 1.2): the caption over the strip
  // that shows the fields line the student wrote, Problem / Part / Page.
  fieldsCaption: 'What you wrote at the top of this page',
  unlabelledNote:
    'No part chosen yet. This page is still submitted, but it will not be filed under any part.',
  // GradeLoop's handwritten files: a page with no part stops the download (H5), so it is not
  // "still submitted". Cleared by André Knoesen, by voice, 30 Dec 2026, 18:36.
  unlabelledNoteOne: 'No part chosen yet. Choose its part, or remove the page, before you download.',
  retakeThisPage: 'Retake this page',

  // PageLabeller. The words are given, 26 December 2026: do not edit one to improve it.
  /** Above the page and its part buttons. */
  labelOnePage: 'Tap the part this page belongs to.',
  /** Button: the page before. */
  labelPrevious: 'Previous page',
  /** Button: the next page, choosing nothing. */
  labelNext: 'Skip this page',
  /** Under the part buttons: a page with several parts is ticked in the list below. */
  labelSeveralParts: 'A page with more than one part: tick its parts in the list below.',
  /** When every page has a part. */
  labelAllDone: 'Every page has a part. Check them in the list below, then continue.',

  /** GenericPageReview, the coverage panel above the list. §2 item 6: say, never block. */
  coverageMissing: 'No page yet for:',
  coverageRepeated: (label: string, n: number): string =>
    `${label} has ${n} pages while another part has none. If one of them belongs to another part, change it.`,
  coverageUnlabelled: (n: number): string =>
    n === 1 ? '1 page has no part chosen.' : `${n} pages have no part chosen.`,
  coverageBlank: (n: number): string =>
    n === 1 ? '1 page looks blank.' : `${n} pages look blank.`,
  coverageNeverBlocks: 'None of this stops you downloading.',
  chipUnlabelled: (n: number): string => `${n} without a part`,

  /** Loading a generic-sheet file that is not well formed. */
  badGenericFile:
    'This assignment file is incomplete, or was made by a newer version of the app. ' +
    'Ask your instructor for the file again.',
} as const;
