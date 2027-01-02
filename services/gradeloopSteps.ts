/**
 * gradeloopSteps.ts: what the GradeLoop step-by-step screens read off the assignment and the work.
 *
 * Work order of 31 December 2026 (T6, T7) and the coordinator's scope change of 13:48: one step
 * shell for every GradeLoop file, typed and handwritten alike. (1) Your assignment, (2) Answer,
 * (3) Check, (4) Download. Nothing here builds, changes or reads the Submission File: it only says
 * what to hand in and counts what is there. The screens call the existing services unchanged.
 *
 * Every sentence here is a DRAFT for the coordinator to replace (E107), written bare bones
 * (André Knoesen, 31 December 2026, 13:50): short heading, at most one short line per step.
 */

import type { CropRef, GenericPart, PageRef, SubmissionData } from '../types';
import { chosenPartIds, genericCropsInPageOrder } from './genericSheet';
import type { GradeLoopAssignment, GradeLoopSubsection } from './gradeloopPackage';
import { handwrittenChoices, unitsOfChoice } from './gradeloopHandwritten';

export type UnitKind = 'typed' | 'image' | 'typed and image' | 'handwritten';

/** One unit as step 1 lists it. */
export interface UnitToHandIn {
  /** The `submissionData` key, `p0_s1`. */
  key: string;
  id: string;
  name: string;
  /** The problem's name, shown as the unit's title where it adds something. */
  title: string;
  kind: UnitKind;
  /** Images allowed (image units), or pages allowed (handwritten units, a group's shared). */
  max: number | null;
}

const kindOf = (u: GradeLoopSubsection): UnitKind => {
  switch (u.submissionType) {
    case 'Handwritten': return 'handwritten';
    case 'Image': return 'image';
    case 'Text and Image': return 'typed and image';
    default: return 'typed';
  }
};

/** Step 1: every unit, in the file's order, with what it takes. */
export const unitsToHandIn = (a: GradeLoopAssignment): UnitToHandIn[] =>
  a.problems.flatMap((p, pi) => (p.subsections as GradeLoopSubsection[]).map((u, si) => {
    const kind = kindOf(u);
    const maxImages = Number(u.maxImages);
    return {
      key: `p${pi}_s${si}`, id: u.id, name: u.name || p.name,
      title: p.name && p.name !== u.name ? p.name : '',
      kind,
      max: kind === 'handwritten' ? (u.max_pages ?? 1)
        : kind === 'image' || kind === 'typed and image' ? (Number.isFinite(maxImages) && maxImages > 0 ? maxImages : null)
        : null,
    };
  }));

/** The handwritten choices (units and page groups) with their page maximum, groups counted once. */
export const handwrittenAllowance = (a: GradeLoopAssignment): { choices: GenericPart[]; total: number } => {
  const choices = a.parts ?? handwrittenChoices(a);
  const total = choices.reduce((s, c) => s + (unitsOfChoice(a, c.part_id)[0]?.max_pages ?? 1), 0);
  return { choices, total };
};

/** Spec H3 (coordinator, 29 Dec 14:42): one PDF may add the assignment's total of page maximums plus 10. */
export const pdfLimit = (total: number): number => total + 10;

export const hasHandwritten = (a: GradeLoopAssignment): boolean =>
  a.problems.some(p => p.subsections.some(u => u.submissionType === 'Handwritten'));

export const hasTyped = (a: GradeLoopAssignment): boolean =>
  a.problems.some(p => p.subsections.some(u => u.submissionType !== 'Handwritten'));

/** The pages in the order the student added them, each with the choice it carries (or none). */
export const labelledPages = (
  crops: Record<string, CropRef>, pages: PageRef[], choices: GenericPart[],
): { crop: CropRef; page: number; choice: GenericPart | null }[] =>
  genericCropsInPageOrder(crops, pages).map(crop => {
    const id = chosenPartIds(crop, choices)[0];
    return {
      crop,
      page: pages.findIndex(p => p.id === crop.fromPage) + 1,
      choice: choices.find(c => c.part_id === id) ?? null,
    };
  });

/**
 * T7: a file with one handwritten choice labels its pages without asking. The crops still to be
 * labelled, each with the one choice; empty when there is more than one choice.
 */
export const autoLabels = (
  crops: Record<string, CropRef>, pages: PageRef[], choices: GenericPart[],
): { key: string; partId: string }[] =>
  choices.length !== 1 ? [] : labelledPages(crops, pages, choices)
    .filter(p => p.choice === null)
    .map(p => ({ key: p.crop.regionId, partId: choices[0].part_id }));

/** Step 3, typed side: each typed or image unit and what it holds now. */
export const typedAnswers = (a: GradeLoopAssignment, data: SubmissionData) =>
  unitsToHandIn(a).filter(u => u.kind !== 'handwritten').map(u => {
    const d = data[u.key] ?? {};
    const text = typeof d.textAnswer === 'string' ? d.textAnswer.trim() : '';
    const images = Array.isArray(d.imageAnswers) ? d.imageAnswers.filter(x => typeof x === 'string' && x.length > 0) : [];
    return { ...u, text, images, empty: text === '' && images.length === 0 };
  });

/**
 * E107 (coordinator, 1 January 2027, 21:08): what the note under a handwritten part says follows
 * that part's page. `none`: no page yet. `added`: a page read and filed for it. `kept`: a page the
 * app could not read, kept by the student (E236). Worked out from `labelledPages`, the same list
 * step 3 (Check) shows, so the note and Check never disagree: a page counts for a part once its
 * question is that part's choice (with two or more choices, the one the student picked). Where a
 * part has both a read page and a kept one, it says `kept`, since one of its pages was not read.
 * Keyed by unit id; every handwritten unit has a state.
 */
export type OnPaperState = 'none' | 'added' | 'kept';

export const onPaperStates = (
  a: GradeLoopAssignment, crops: Record<string, CropRef>, pages: PageRef[],
): Record<string, OnPaperState> => {
  const out: Record<string, OnPaperState> = {};
  for (const u of unitsToHandIn(a)) if (u.kind === 'handwritten') out[u.id] = 'none';
  const kept = new Set(pages.filter(p => p.registration?.keptByStudent === true).map(p => p.id));
  for (const p of labelledPages(crops, pages, handwrittenAllowance(a).choices)) {
    if (!p.choice) continue;
    const state: OnPaperState = p.crop.fromPage !== undefined && kept.has(p.crop.fromPage) ? 'kept' : 'added';
    for (const u of unitsOfChoice(a, p.choice.part_id)) {
      if (out[u.id] !== 'kept') out[u.id] = state;
    }
  }
  return out;
};

const n = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/**
 * The step screens' words: the coordinator's E107 words of 31 December 2026, 18:46, which replace
 * every draft (bare bones, André Knoesen 13:50; one name for one thing). `tests/screen-words-tests.mjs`
 * lists each of them and fails if a draft comes back.
 */
export const STEPS_WORDING = {
  appName: 'GradeLoop Student Submission',
  steps: ['Your assignment', 'Answer', 'Check', 'Download'] as const,
  back: 'Back',
  next: 'Next',
  saveBackup: 'Save backup',
  instructions: 'Instructions',
  /** Step 1: one line per question. */
  unitLine: (u: UnitToHandIn): string => {
    switch (u.kind) {
      case 'handwritten': return `handwritten, up to ${n(u.max ?? 1, 'page', 'pages')}`;
      case 'image': return u.max ? `up to ${n(u.max, 'image', 'images')}` : 'images';
      case 'typed and image': return u.max ? `typed, and up to ${n(u.max, 'image', 'images')}` : 'typed, and images';
      default: return 'typed';
    }
  },
  /** Step 1, handwritten: the total before any page is added. */
  pagesAllowed: (total: number): string => `Hand in up to ${n(total, 'page', 'pages')}.`,
  /** Step 1, handwritten: the blank answer page, shipped with the app (clarity review, 13). */
  printAnswerPage: 'Print the answer page',
  /** Step 2, under a handwritten part (coordinator, 1 Jan 2027, 12:58, words of 13:28, R6 item 3): the first sentence is bold. */
  onPaperLead: 'Answer on paper.',
  onPaperRest: 'Write this part on the answer page, and add a photo of the page above.',
  /** The same note once a page for the part is read and filed, with a green tick (coordinator, 1 Jan 2027, 21:08, E107). */
  onPaperAdded: 'Your page is added above.',
  /** The same note once a page the app could not read is kept for the part (E107, 21:08; E236). */
  onPaperKept: 'Your page is added above, but could not be read; your instructor grades it as it is.',
  /** Step 2, handwritten: the running count. More than the total is said, never blocked. */
  pageCount: (added: number, total: number): string =>
    `${n(added, 'page', 'pages')} added. This homework allows ${total}.`,
  overCount: 'That is more than allowed. Remove the extra pages.',
  /** Step 2, the labeller's heading: "Page 1 of 2: which question is on this page?" */
  whichQuestionOn: (k: number, of: number): string => `Page ${k} of ${of}: which question is on this page?`,
  youWrote: 'You wrote this at the top of the page:',
  full: 'full',
  everyPageLabelled: 'Every page has a question.',
  /** Step 2, a page. */
  pageRead: 'Page read.',
  replace: 'Replace',
  /** E236, a page not read. "Retake" is the button of step 3 too. */
  notReadable: 'Not readable. Retake, remove or keep it.',
  /**
   * Always under `notReadable` (coordinator, 1 Jan 2027, 21:40, E107 item 2): the sentence already in
   * the code, the second sentence of `GBGEN2_WORDING.noBox` (services/gbgen2Registration.ts).
   */
  notReadableHow: 'Retake the photo straight on, with the whole sheet in frame and good light.',
  /**
   * A photo too small to read (coordinator, 1 Jan 2027, 21:40, E107 item 1; CERTIFIER 2120: mail
   * shrinks photos). GradeLoop files only: the Assignment Maker path keeps its words (freeze).
   */
  tooSmall: (w: number, h: number): string =>
    `Too low resolution (${w}×${h}). Pages need at least 1500 px on the long side. `
    + 'Use the original photo, not a copy sent by email or message, and check that your camera is not set to a small size.',
  keep: 'Keep it',
  more: 'More',
  keepMore: 'Keep it only if a new photo does not help. A person grades it; it is not sent to any AI.',
  /** Step 3. */
  check: 'Check your answers and pages.',
  noAnswer: 'No answer',
  noPage: 'No page',
  images: (k: number): string => n(k, 'image', 'images'),
  allLooksRight: 'All looks right',
  flag: 'Flag',
  flagged: 'Flagged',
  retake: 'Retake',
  pageN: (k: number): string => `Page ${k}`,
  /** Remove, asked in the page (CERTIFIER 31 Dec 18:26, fault C; coordinator 18:46). */
  removeAsk: (k: number): string => `Remove page ${k}?`,
  remove: 'Remove',
  cancel: 'Cancel',
  /** Step 4. */
  download: 'Download',
  /**
   * Step 4, the refusal's button, "Take me to the checkbox" (E107): NOT in the build. The refusal
   * is `PersonalInfoRequired.tsx`, held byte-identical to `c72450e` as pi-1 approved text
   * (`generic-sheet-tests.mjs`, section 6); it keeps "Take me to the box" until that is ruled.
   */
} as const;
