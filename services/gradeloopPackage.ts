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

export interface GradeLoopSubsection extends Subsection {
  /** The longest typed answer, in characters as `countCharacters` counts them. */
  max_characters?: number;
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
const TYPES = new Set<string>(['Text', 'Image', 'Text and Image']);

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
const count = (v: unknown, where: string): number | undefined => {
  if (v === undefined) return undefined;
  if (!Number.isInteger(v) || (v as number) < 1) throw new Fault(`${where} is not a whole number from 1`);
  return v as number;
};

/**
 * Reads a decoded file that declares a format.
 *
 * The result is built from the known fields, never by passing the file's
 * object through: a key this app does not know is ignored, and cannot switch
 * on something meant for another kind of assignment (`sheet`, `aiFeedback`).
 */
export const readGradeLoopPackage = (decoded: unknown): GradeLoopRead => {
  if (!isObject(decoded)) return { ok: false, why: 'damaged', detail: 'not an object' };
  if (decoded.format !== GRADELOOP_PACKAGE_FORMAT) {
    return { ok: false, why: 'unknown', detail: `format is ${JSON.stringify(decoded.format)}` };
  }
  if (typeof decoded.inputMode === 'string' && decoded.inputMode !== 'electronic') {
    return { ok: false, why: 'unknown', detail: `inputMode is ${JSON.stringify(decoded.inputMode)}` };
  }
  try {
    if (decoded.inputMode !== 'electronic') throw new Fault('inputMode is missing');
    const fingerprint = text(decoded.assignment_fingerprint, 'assignment_fingerprint');
    if (!FINGERPRINT_RE.test(fingerprint)) throw new Fault('assignment_fingerprint is not 64 lowercase hex characters');

    const seen = new Set<string>();
    const problems = list(decoded.problems, 'problems').map((p, pi): GradeLoopProblem => ({
      id: text(p.id, `problems[${pi}].id`),
      name: text(p.name, `problems[${pi}].name`),
      description: text(p.description, `problems[${pi}].description`),
      subsections: list(p.subsections, `problems[${pi}].subsections`).map((s, si): GradeLoopSubsection => {
        const at = `problems[${pi}].subsections[${si}]`;
        const id = text(s.id, `${at}.id`);
        if (!UNIT_ID_RE.test(id)) throw new Fault(`${at}.id is ${JSON.stringify(id)}`);
        if (seen.has(id)) throw new Fault(`${at}.id ${id} appears twice`);
        seen.add(id);
        const submissionType = text(s.submissionType, `${at}.submissionType`);
        if (!TYPES.has(submissionType)) throw new Fault(`${at}.submissionType is ${JSON.stringify(submissionType)}`);
        if (typeof s.points !== 'number' || !Number.isFinite(s.points) || s.points < 0) {
          throw new Fault(`${at}.points is not a number`);
        }
        const minWords = count(s.minWords, `${at}.minWords`);
        const maxImages = count(s.maxImages, `${at}.maxImages`);
        const maxCharacters = count(s.max_characters, `${at}.max_characters`);
        return {
          id,
          name: text(s.name, `${at}.name`),
          description: text(s.description, `${at}.description`),
          points: s.points,
          submissionType,
          ...(minWords === undefined ? {} : { minWords }),
          ...(maxImages === undefined ? {} : { maxImages }),
          ...(maxCharacters === undefined ? {} : { max_characters: maxCharacters }),
        };
      }),
    }));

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
        inputMode: 'electronic',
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

/** How many images each unit's answer holds, by unit id. What a submission must carry. */
export const imagesExpected = (a: GradeLoopAssignment, data: SubmissionData): Record<string, number> =>
  Object.fromEntries(a.problems.flatMap((p, pi) => p.subsections.map((sub, si) =>
    [sub.id, sub.submissionType === 'Text' ? 0 : data[`p${pi}_s${si}`]?.imageAnswers?.length ?? 0])));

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
