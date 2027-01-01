/**
 * selfCheck.ts — the app reads back the suitcase it has just built and says
 * whether it is complete. Phase 1.6 of
 * `PLAN_SUBMISSION_APP_FIXES_AND_REVAMP_2026-11-08`.
 *
 * **The minimal check, by Andre Knoesen's ruling of 11 November 2026**: the
 * answers PDF is present with exactly `fixed_layout.pages` pages, every one
 * Letter size (the relay's R8); `fixed_layout` is present (R7, presence only);
 * and the `files` map is present and matches the archive, entry for entry. The
 * full R1 to R8 of `CONTRACT_HOMEWORK_TO_GRADESCOPE_v1_2026-10-19` §6 waits
 * until after turnover. **The relay stays the gatekeeper**; this is a
 * convenience, so it informs and never blocks: a download is a constructive
 * action and its guard fails open (standing rule, `CLAUDE.md`).
 *
 * It reads the archive's bytes, not the builder's account of them, so it
 * checks what the student is about to upload.
 *
 * WORDING: the four sentences the student sees (`completeWithPages`,
 * `complete`, `incomplete`, `incompleteAdvice`) are CLEARED by André Knoesen, 11 Nov 2026 15:10;
 * `incompleteAdvice` in the form he set.
 * Kept quiet by André Knoesen's ruling of 11 Nov 15:05: minimum wording, calm,
 * never sounding like an error.
 * The rest name each problem for tests and for anyone reading the result;
 * they are not shown to the student.
 */

import JSZip from 'jszip';
import { GRADELOOP_SUBMISSION_FORMAT, answerFileKey } from './gradeloopPackage';

export const SELF_CHECK_WORDING = {
  completeWithPages: (n: number): string => `Your submission file is complete: ${n} pages.`,
  complete: 'Your submission file is complete.',
  incomplete: 'Please press Download submission once more.',
  incompleteAdvice:
    'The file just saved is not quite complete. Your work is saved. If you see this again, reload this page and download once more.',
  unreadable: 'The file could not be opened.',
  noPayload: 'The submission data is missing.',
  noFixedLayout: 'The description of the answers PDF is missing.',
  noAnswersPdf: 'The answers PDF is missing.',
  wrongPageCount: (got: number, want: number): string =>
    `The answers PDF has ${got} pages; it should have ${want}.`,
  notLetter: 'A page of the answers PDF is not Letter size.',
  noFilesMap: 'The list of files in the submission is missing.',
  fileUnlisted: (name: string): string => `${name} is in the file but not in its list.`,
  fileMissing: (name: string): string => `${name} is listed but not in the file.`,
  fileChanged: (name: string): string => `${name} does not match its fingerprint.`,
} as const;

const W = SELF_CHECK_WORDING;

/**
 * The incomplete line on a GradeLoop file, naming the button as shown, "Download" (coordinator 31
 * Dec 2026, 20:55, point 4, E107). The Assignment Maker path keeps the cleared `incomplete` (freeze).
 */
export const GRADELOOP_INCOMPLETE = 'Press Download once more.';

/** DRAFT (E107, coordinator to replace): the complete line on a GradeLoop handwritten file. */
export const HANDED_IN_COMPLETE = (n: number): string =>
  `Your submission file is complete: ${n} ${n === 1 ? 'page' : 'pages'}.`;

/**
 * The line the student reads. On a GradeLoop handwritten file the count is the pages the student
 * handed in (T2), drafted in the cleared sentence's own form, "Your submission file is complete: 2
 * pages." (a draft for the coordinator, E107). Every other file keeps the cleared sentence on the
 * answers PDF's pages, unchanged.
 */
export const selfCheckHeading = (result: SelfCheckResult, gradeLoop = false): string => {
  if (!result.ok) return gradeLoop ? GRADELOOP_INCOMPLETE : W.incomplete;
  if (typeof result.handedIn === 'number') return HANDED_IN_COMPLETE(result.handedIn);
  return result.pages !== null ? W.completeWithPages(result.pages) : W.complete;
};

export interface SelfCheckResult {
  ok: boolean;
  /** Pages of the answers PDF, on the generic page; null elsewhere. */
  pages: number | null;
  /**
   * GradeLoop handwritten files only: the pages the student handed in, counted from the payload's
   * `pages` list (Submission File spec 3.2), which is what the complete line names (work order of
   * 31 December 2026, T2). Null on every other file, which keeps the cleared sentence on `pages`.
   */
  handedIn?: number | null;
  /** What is wrong, in the student's words. Empty when `ok`. */
  problems: string[];
}

const hex = (buf: ArrayBuffer): string =>
  [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

/** Letter in PDF points, as jsPDF writes it: `[0 0 612. 792.]`. */
const LETTER_BOX = /^\[\s*0\.?\s+0\.?\s+612(\.0*)?\s+792(\.0*)?\s*\]$/;

/** The pages of a PDF and whether every one is Letter: read from its page objects. */
export const pdfPages = (pdf: string): { count: number; allLetter: boolean } => {
  const count = (pdf.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
  const boxes: string[] = pdf.match(/\/MediaBox\s*\[[^\]]*\]/g) ?? [];
  const allLetter = boxes.length > 0 && boxes.every(b => LETTER_BOX.test(b.replace(/^\/MediaBox\s*/, '')));
  return { count, allLetter };
};

/**
 * GradeLoop: the units whose images are not all in the archive, by unit id.
 * Counted three ways, and all must agree: the image entries really in the
 * archive's bytes, the number its payload states, and the number the student's
 * answers hold. Empty when every photograph is there.
 */
export const unitsShortOfImages = async (
  zipData: Blob | Uint8Array | ArrayBuffer, expected: Record<string, number>,
): Promise<string[]> => {
  const zip = await JSZip.loadAsync(zipData);
  const names = Object.keys(zip.files);
  const payloadName = names.find(n => !n.includes('/') && n.endsWith('.json'));
  const payload = JSON.parse(await zip.file(payloadName ?? '')!.async('string')) as {
    submission_data?: Record<string, { images_submitted?: unknown }>;
  };
  return Object.keys(expected).filter(unit => {
    const inside = names.filter(n => n.startsWith(`${unit}_image_`) && n.endsWith('.jpg')).length;
    return inside !== expected[unit] || payload.submission_data?.[unit]?.images_submitted !== expected[unit];
  });
};

/**
 * Checks a built archive. `generic` says whether it is a generic-page
 * submission, which carries the answers PDF; the caller knows, and the archive
 * is not trusted to say.
 */
export const checkBuiltSuitcase = async (
  zipData: Blob | Uint8Array | ArrayBuffer, generic: boolean,
): Promise<SelfCheckResult> => {
  const problems: string[] = [];
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(zipData); }
  catch { return { ok: false, pages: null, problems: [W.unreadable] }; }

  const names = Object.keys(zip.files).filter(n => !zip.files[n].dir);
  const payloadName = names.find(n => !n.includes('/') && n.endsWith('.json'));
  if (!payloadName) return { ok: false, pages: null, problems: [W.noPayload] };
  let payload: Record<string, unknown>;
  try { payload = JSON.parse(await zip.file(payloadName)!.async('string')); }
  catch { return { ok: false, pages: null, problems: [W.noPayload] }; }

  // The `files` map: present, and naming exactly the archive minus the payload,
  // each with the SHA-256 of the bytes actually in it. A GradeLoop file's list
  // also names each typed answer, whose bytes are in the payload.
  const files = payload.files as Record<string, unknown> | undefined;
  if (!files || typeof files !== 'object') {
    problems.push(W.noFilesMap);
  } else {
    const others = names.filter(n => n !== payloadName);
    const typed = new Map<string, Uint8Array>();
    if (payload.format === GRADELOOP_SUBMISSION_FORMAT) {
      const data = (payload.submission_data ?? {}) as Record<string, { answer?: unknown }>;
      for (const [unit, d] of Object.entries(data)) {
        if (typeof d?.answer === 'string') typed.set(answerFileKey(unit), new TextEncoder().encode(d.answer));
      }
      others.push(...typed.keys());
    }
    for (const n of others) if (!(n in files)) problems.push(W.fileUnlisted(n));
    for (const n of Object.keys(files)) {
      const bytes = typed.get(n) ?? await zip.file(n)?.async('uint8array');
      if (!bytes) { problems.push(W.fileMissing(n)); continue; }
      const sum = hex(await crypto.subtle.digest('SHA-256', bytes));
      if (sum !== files[n]) problems.push(W.fileChanged(n));
    }
  }

  let pages: number | null = null;
  if (generic) {
    const fixed = payload.fixed_layout as { file?: unknown; pages?: unknown } | undefined;
    if (!fixed || typeof fixed !== 'object') {
      problems.push(W.noFixedLayout);
    } else {
      const entry = typeof fixed.file === 'string' ? zip.file(fixed.file) : null;
      if (!entry) {
        problems.push(W.noAnswersPdf);
      } else {
        const { count, allLetter } = pdfPages(await entry.async('binarystring'));
        pages = count;
        if (typeof fixed.pages !== 'number' || count !== fixed.pages) {
          problems.push(W.wrongPageCount(count, typeof fixed.pages === 'number' ? fixed.pages : 0));
        }
        if (!allLetter) problems.push(W.notLetter);
      }
    }
  }
  if (payload.format === GRADELOOP_SUBMISSION_FORMAT && payload.input_mode === 'handwritten') {
    // Coordinator ruling, 31 Dec 2026 15:20 (seal 169, question 2): count only the pages filed
    // under a question, that is the distinct pages a crop with a unit came from. A photo the app
    // could not read stays in `pages` (spec 3.2) and is not counted.
    const crops = (payload.crops ?? {}) as Record<string, { unit_id?: unknown; page_file?: unknown }>;
    const filed = new Set(Object.values(crops)
      .filter(c => typeof c?.unit_id === 'string' && typeof c?.page_file === 'string')
      .map(c => c.page_file as string));
    const handedIn = filed.size;
    return { ok: problems.length === 0, pages, handedIn, problems };
  }
  return { ok: problems.length === 0, pages, problems };
};
