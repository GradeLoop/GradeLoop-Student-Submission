/**
 * gradeloopPackage.ts: an assignment published by GradeLoop, and the rules
 * that differ for it.
 *
 * GradeLoop's Publish writes one plain JSON file. It has the shape of this
 * app's own `Assignment`, plus a `format` and a fingerprint. **`format`, and
 * nothing else, tells it from a file made by the Assignment Maker**, which has
 * no such key. Everything GradeLoop-only in this app hangs on `isGradeLoop`;
 * with it false, every path is what it was.
 *
 * The extra fields are declared HERE and not on `Assignment` in `types.ts`.
 * The Assignment Maker's tests compare that interface with the list of fields
 * it writes, and it never writes these.
 */

import type { Assignment, Problem, SubmissionData, Subsection } from '../types';

export const GRADELOOP_PACKAGE_FORMAT = 'gradeloop-student-package-1.0';
export const GRADELOOP_SUBMISSION_FORMAT = 'gradeloop-submission-1.0';

/** What a typed answer may hold when the package does not say. */
export const DEFAULT_MAX_CHARACTERS = 4000;

/**
 * The page maximum of a handwritten unit or page group: the most pages a student may hand in for
 * it, not an exact count. Missing means 1 (E187, E193); 1 to 20 (E200). Assignment File spec 1.0.1,
 * section 2.
 */
export const DEFAULT_MAX_PAGES = 1;
export const MAX_PAGES_LIMIT = 20;
/** A page group's id: "a short text id" (spec 1.0.1, section 2). Read here as 1 to 32 letters, digits, `-` or `_`. */
const PAGE_GROUP_RE = /^[A-Za-z0-9_-]{1,32}$/;

export interface GradeLoopSubsection extends Subsection {
  /** The longest typed answer, in characters as `countCharacters` counts them. */
  max_characters?: number;
  /** `Handwritten` only: the page maximum, always set after reading (missing in the file means 1). */
  max_pages?: number;
  /** `Handwritten` only: units sharing it are parts of one problem that share pages (E194). */
  page_group?: string;
}

export interface GradeLoopProblem extends Problem {
  subsections: GradeLoopSubsection[];
}

export interface GradeLoopAssignment extends Assignment {
  format: typeof GRADELOOP_PACKAGE_FORMAT;
  /** 64 lowercase hex. Copied into the submission unchanged. */
  assignment_fingerprint: string;
  term?: string;
  kind?: string;
  problems: GradeLoopProblem[];
  /** Reference material, shown after the last question. */
  reference?: string;
}

/** True for an assignment `readGradeLoopPackage` accepted, also after an autosave and reload. */
export const isGradeLoop = (a: Assignment | null | undefined): a is GradeLoopAssignment =>
  !!a && (a as Partial<GradeLoopAssignment>).format === GRADELOOP_PACKAGE_FORMAT;

/** The assignment's fingerprint, or null for one GradeLoop did not publish. */
export const fingerprintOf = (a: Assignment | null | undefined): string | null =>
  isGradeLoop(a) ? a.assignment_fingerprint : null;

// ---------- reading a package ----------

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Whether a decoded file says what format it is. No Assignment Maker file does. */
export const declaresFormat = (decoded: unknown): boolean =>
  isObject(decoded) && Object.prototype.hasOwnProperty.call(decoded, 'format');

export type GradeLoopRead =
  | { ok: true; assignment: GradeLoopAssignment }
  /**
   * `unknown`: a format, or a way of answering, this app does not know.
   * `damaged`: the right format with something missing or wrong.
   * `detail` is for the console, never the student.
   */
  | { ok: false; why: 'unknown' | 'damaged'; detail: string };

const FINGERPRINT_RE = /^[0-9a-f]{64}$/;
const UNIT_ID_RE = /^q[0-9]{2,}$/;
const TYPES = new Set<string>(['Text', 'Image', 'Text and Image', 'Handwritten']);
const HANDWRITTEN = 'Handwritten';

/**
 * The keys an Assignment File may hold (spec 1.0.1, sections 1 and 2). A key not on these lists is
 * refused (section 5): Publish writes the fixed list and nothing else, so another key means the
 * file is not what Publish wrote, and nothing in it may switch anything on.
 */
const TOP_KEYS = new Set(['format', 'assignment_fingerprint', 'id', 'courseCode', 'title', 'term', 'kind',
  'inputMode', 'preamble', 'problems', 'reference']);
const PROBLEM_KEYS = new Set(['id', 'name', 'description', 'subsections']);
const UNIT_KEYS = new Set(['id', 'name', 'description', 'points', 'submissionType', 'max_characters',
  'minWords', 'maxImages', 'max_pages', 'page_group']);
/** Which unit keys belong to which answer types (section 2). */
const TYPED_ONLY = ['max_characters', 'minWords'] as const;
const IMAGES_ONLY = ['maxImages'] as const;
const HANDWRITTEN_ONLY = ['max_pages', 'page_group'] as const;

class Fault extends Error {}

const text = (v: unknown, where: string): string => {
  if (typeof v !== 'string') throw new Fault(`${where} is not text`);
  return v;
};
const filled = (v: unknown, where: string): string => {
  if (text(v, where).trim() === '') throw new Fault(`${where} is empty`);
  return v as string;
};
const list = (v: unknown, where: string): Record<string, unknown>[] => {
  if (!Array.isArray(v) || v.length === 0 || !v.every(isObject)) throw new Fault(`${where} is not a list of entries`);
  return v as Record<string, unknown>[];
};
const onlyKnown = (o: Record<string, unknown>, keys: Set<string>, where: string) => {
  const extra = Object.keys(o).filter(k => !keys.has(k));
  if (extra.length) throw new Fault(`${where} has a key the Assignment File does not have: ${extra.map(k => JSON.stringify(k)).join(', ')}`);
};
const count = (v: unknown, where: string): number | undefined => {
  if (v === undefined) return undefined;
  if (!Number.isInteger(v) || (v as number) < 1) throw new Fault(`${where} is not a whole number from 1`);
  return v as number;
};

/**
 * Reads a decoded file that declares a format, against the Assignment File spec 1.0.1.
 *
 * The result is built from the known fields, never by passing the file's object through. A key
 * that is not in the spec's sections 1 and 2 is refused (section 5), so nothing meant for another
 * kind of assignment (`sheet`, `aiFeedback`) can be carried in.
 *
 * Handwritten units (B2): `max_pages` 1 to 20, missing means 1; `page_group` only on handwritten
 * units, the units of one group in one problem, next to each other, with one `max_pages`, and at
 * least two of them (a page group is "two or more handwritten parts", spec terms). `inputMode` must
 * say what the units say: `handwritten` when any unit is, `electronic` when none is (section 3).
 */
export const readGradeLoopPackage = (decoded: unknown): GradeLoopRead => {
  if (!isObject(decoded)) return { ok: false, why: 'damaged', detail: 'not an object' };
  if (decoded.format !== GRADELOOP_PACKAGE_FORMAT) {
    return { ok: false, why: 'unknown', detail: `format is ${JSON.stringify(decoded.format)}` };
  }
  if (typeof decoded.inputMode === 'string' && decoded.inputMode !== 'electronic' && decoded.inputMode !== 'handwritten') {
    return { ok: false, why: 'unknown', detail: `inputMode is ${JSON.stringify(decoded.inputMode)}` };
  }
  try {
    onlyKnown(decoded, TOP_KEYS, 'the file');
    if (decoded.inputMode !== 'electronic' && decoded.inputMode !== 'handwritten') throw new Fault('inputMode is missing');
    const fingerprint = text(decoded.assignment_fingerprint, 'assignment_fingerprint');
    if (!FINGERPRINT_RE.test(fingerprint)) throw new Fault('assignment_fingerprint is not 64 lowercase hex characters');

    const seen = new Set<string>();
    const problems = list(decoded.problems, 'problems').map((p, pi): GradeLoopProblem => (onlyKnown(p, PROBLEM_KEYS, `problems[${pi}]`), {
      id: text(p.id, `problems[${pi}].id`),
      name: text(p.name, `problems[${pi}].name`),
      description: text(p.description, `problems[${pi}].description`),
      subsections: list(p.subsections, `problems[${pi}].subsections`).map((s, si): GradeLoopSubsection => {
        const at = `problems[${pi}].subsections[${si}]`;
        onlyKnown(s, UNIT_KEYS, at);
        const id = text(s.id, `${at}.id`);
        if (!UNIT_ID_RE.test(id)) throw new Fault(`${at}.id is ${JSON.stringify(id)}`);
        if (seen.has(id)) throw new Fault(`${at}.id ${id} appears twice`);
        seen.add(id);
        const submissionType = text(s.submissionType, `${at}.submissionType`);
        if (!TYPES.has(submissionType)) throw new Fault(`${at}.submissionType is ${JSON.stringify(submissionType)}`);
        if (typeof s.points !== 'number' || !Number.isFinite(s.points) || s.points < 0) {
          throw new Fault(`${at}.points is not a number`);
        }
        const has = (k: string) => Object.prototype.hasOwnProperty.call(s, k);
        const handwritten = submissionType === HANDWRITTEN;
        // Section 2: a handwritten unit has no typed or image limits; a typed or image unit has no
        // page maximum or group. (Which typed limits go with which typed type is left as it was.)
        const misplaced = (handwritten ? [...TYPED_ONLY, ...IMAGES_ONLY] : [...HANDWRITTEN_ONLY]).filter(has);
        if (misplaced.length) throw new Fault(`${at} is ${submissionType} and has ${misplaced.join(', ')}`);
        const minWords = count(s.minWords, `${at}.minWords`);
        const maxImages = count(s.maxImages, `${at}.maxImages`);
        const maxCharacters = count(s.max_characters, `${at}.max_characters`);
        let maxPages: number | undefined;
        let pageGroup: string | undefined;
        if (handwritten) {
          maxPages = count(s.max_pages, `${at}.max_pages`) ?? DEFAULT_MAX_PAGES;
          if (maxPages > MAX_PAGES_LIMIT) throw new Fault(`${at}.max_pages is ${maxPages}, above ${MAX_PAGES_LIMIT}`);
          if (has('page_group')) {
            pageGroup = text(s.page_group, `${at}.page_group`);
            if (!PAGE_GROUP_RE.test(pageGroup)) throw new Fault(`${at}.page_group is ${JSON.stringify(pageGroup)}`);
          }
        }
        return {
          id,
          name: text(s.name, `${at}.name`),
          description: text(s.description, `${at}.description`),
          points: s.points,
          submissionType,
          ...(minWords === undefined ? {} : { minWords }),
          ...(maxImages === undefined ? {} : { maxImages }),
          ...(maxCharacters === undefined ? {} : { max_characters: maxCharacters }),
          ...(maxPages === undefined ? {} : { max_pages: maxPages }),
          ...(pageGroup === undefined ? {} : { page_group: pageGroup }),
        };
      }),
    }));

    // Page groups (E194): one problem, next to each other, one maximum, two or more parts.
    const groupAt = new Map<string, { pi: number; last: number; maxPages: number; n: number }>();
    problems.forEach((p, pi) => p.subsections.forEach((u, si) => {
      if (u.page_group === undefined) return;
      const g = groupAt.get(u.page_group);
      if (!g) { groupAt.set(u.page_group, { pi, last: si, maxPages: u.max_pages!, n: 1 }); return; }
      if (g.pi !== pi) throw new Fault(`page group ${JSON.stringify(u.page_group)} spans problems ${g.pi + 1} and ${pi + 1}`);
      if (g.last !== si - 1) throw new Fault(`the units of page group ${JSON.stringify(u.page_group)} are not next to each other in problem ${pi + 1}`);
      if (g.maxPages !== u.max_pages) throw new Fault(`page group ${JSON.stringify(u.page_group)} has max_pages ${g.maxPages} and ${u.max_pages}`);
      g.last = si; g.n += 1;
    }));
    for (const [id, g] of groupAt) if (g.n < 2) throw new Fault(`page group ${JSON.stringify(id)} has one unit; a page group is two or more parts`);

    const anyHandwritten = problems.some(p => p.subsections.some(u => u.submissionType === HANDWRITTEN));
    const inputMode = anyHandwritten ? 'handwritten' : 'electronic';
    if (decoded.inputMode !== inputMode) throw new Fault(`inputMode is ${JSON.stringify(decoded.inputMode)} but ${anyHandwritten ? 'a unit is' : 'no unit is'} Handwritten`);

    return {
      ok: true,
      assignment: {
        format: GRADELOOP_PACKAGE_FORMAT,
        assignment_fingerprint: fingerprint,
        id: text(decoded.id, 'id'),
        courseCode: filled(decoded.courseCode, 'courseCode'),
        title: filled(decoded.title, 'title'),
        ...(typeof decoded.term === 'string' ? { term: decoded.term } : {}),
        ...(typeof decoded.kind === 'string' ? { kind: decoded.kind } : {}),
        inputMode,
        preamble: decoded.preamble === undefined ? '' : text(decoded.preamble, 'preamble'),
        problems,
        ...(decoded.reference === undefined ? {} : { reference: text(decoded.reference, 'reference') }),
        createdAt: 0,
        updatedAt: 0,
      },
    };
  } catch (err) {
    if (err instanceof Fault) return { ok: false, why: 'damaged', detail: err.message };
    throw err;
  }
};

// ---------- image answers ----------

export const JPEG_DATA_URI = 'data:image/jpeg;base64,';
/** A JPEG data URI, by its label and by its first three bytes (FF D8 FF). */
export const isJpegDataUri = (uri: string): boolean => uri.startsWith(`${JPEG_DATA_URI}/9j/`);

// ---------- typed answers ----------

/**
 * Characters as the limit counts them: Unicode characters, a line break one.
 * `length` would count an emoji, and many mathematical letters, twice. The
 * intake counts the same way, so an answer that passes here passes there.
 */
export const countCharacters = (answer: string): number => {
  let n = 0;
  for (const _ of answer.replace(/\r\n?/g, '\n')) n += 1;
  return n;
};

/** Pieces separated by spaces or line breaks. Shown to the student, never enforced. */
export const countWords = (answer: string): number => {
  const trimmed = answer.trim();
  return trimmed === '' ? 0 : trimmed.split(/\s+/).length;
};

/** The answer as the submission carries it: null when empty or only spaces, otherwise as typed. */
export const answerOrNull = (answer: string | undefined): string | null =>
  answer === undefined || answer.trim() === '' ? null : answer;

/**
 * The name a typed answer's fingerprint has in the submission's `files` list.
 * No archive entry ends in `.answer`.
 */
export const answerFileKey = (unitId: string): string => `${unitId}.answer`;

export const maxCharactersOf = (sub: GradeLoopSubsection): number =>
  sub.max_characters ?? DEFAULT_MAX_CHARACTERS;

/** A handwritten unit's page maximum (missing means 1); its group's, when it is in one. */
export const maxPagesOf = (sub: GradeLoopSubsection): number => sub.max_pages ?? DEFAULT_MAX_PAGES;

export interface TooLongAnswer {
  unitId: string;
  /** What the assignment calls the unit, for example `1(b)`. */
  name: string;
  characters: number;
  limit: number;
}

/**
 * Every typed answer over its limit, in the assignment's order. The text
 * itself is never shortened: the student sees which one and shortens it.
 */
export const answersTooLong = (a: Assignment, data: SubmissionData): TooLongAnswer[] => {
  if (!isGradeLoop(a)) return [];
  return a.problems.flatMap((p, pi) => p.subsections.flatMap((sub, si) => {
    if (sub.submissionType === 'Image') return [];
    const answer = answerOrNull(data[`p${pi}_s${si}`]?.textAnswer);
    const characters = answer === null ? 0 : countCharacters(answer);
    const limit = maxCharactersOf(sub);
    return characters > limit ? [{ unitId: sub.id, name: sub.name || p.name, characters, limit }] : [];
  }));
};

/** Whether any answer on this assignment can hold an image. */
export const asksForImages = (a: GradeLoopAssignment): boolean =>
  a.problems.some(p => p.subsections.some(sub => sub.submissionType === 'Image' || sub.submissionType === 'Text and Image'));

/**
 * How many images each unit's answer holds, by unit id. What a submission must carry. A
 * handwritten unit is not listed: its answers are crops, and its payload entry has no
 * `images_submitted` at all (Submission File spec 1.0.1, 3.1).
 */
export const imagesExpected = (a: GradeLoopAssignment, data: SubmissionData): Record<string, number> =>
  Object.fromEntries(a.problems.flatMap((p, pi) => p.subsections
    .map((sub, si) => [sub, si] as const)
    .filter(([sub]) => sub.submissionType !== 'Handwritten')
    .map(([sub, si]) => [sub.id, sub.submissionType === 'Text' ? 0 : data[`p${pi}_s${si}`]?.imageAnswers?.length ?? 0])));

// ---------- work that a load would replace ----------

/** Whether there is anything a student would lose. Emptied boxes are not work. */
export const hasAnswers = (s: {
  submissionData: SubmissionData; pages: readonly unknown[]; crops: Readonly<Record<string, unknown>>;
}): boolean =>
  s.pages.length > 0 || Object.keys(s.crops).length > 0 ||
  Object.values(s.submissionData).some(d =>
    answerOrNull(d?.textAnswer) !== null || answerOrNull(d?.aiAnswer) !== null || (d?.imageAnswers?.length ?? 0) > 0);

/**
 * Whether to ask before a load replaces what is on screen. Only when GradeLoop
 * is involved on either side; two Assignment Maker files keep their own rule.
 */
export const asksBeforeReplacing = (
  open: Assignment | null, incoming: Assignment | null, work: Parameters<typeof hasAnswers>[0],
): boolean => (isGradeLoop(open) || isGradeLoop(incoming)) && hasAnswers(work);

/**
 * Whether a backup belongs to the open assignment, by fingerprint.
 * `'not-gradeloop'` leaves the decision to the older course-code check.
 */
export const backupMatch = (
  open: Assignment | null, backupFingerprint: unknown,
): 'same' | 'other' | 'not-gradeloop' => {
  const mine = fingerprintOf(open);
  const theirs = typeof backupFingerprint === 'string' ? backupFingerprint : null;
  if (open === null || (mine === null && theirs === null)) return 'not-gradeloop';
  return mine === theirs ? 'same' : 'other';
};
