/**
 * unfinished.ts: the typed and picture answers of an electronic assignment that
 * are empty, or shorter than the words asked for. Said once, when the student
 * presses Download, before anything is built.
 *
 * It informs and never blocks. A handwritten assignment has its own list, by
 * page and part (`services/completeness.ts`, `services/genericSheet.ts`).
 */

import { AI_GRADED_WORD_RANGES } from '../constants';
import { Assignment, SubmissionData, SubmissionType } from '../types';
import { countWords, isGradeLoop } from './gradeloopPackage';

/** The words are given (order of 26 December 2026): do not edit one to improve it. */
export const UNFINISHED_WORDING = {
  empty: (name: string): string => `${name} is empty.`,
  short: (name: string, words: number, asked: number): string => `${name} has ${words} of ${asked} words.`,
  goBack: 'Go back and finish',
  downloadAnyway: 'Download anyway',
} as const;

/** One line for each unfinished answer, in the assignment's order. None: nothing to say. */
export const unfinishedAnswers = (a: Assignment, data: SubmissionData): string[] => {
  if (a.inputMode === 'handwritten') return [];
  const gradeLoop = isGradeLoop(a);
  return a.problems.flatMap((p, pi) => p.subsections.flatMap((sub, si) => {
    const type: string = sub.submissionType;
    if (type === SubmissionType.HANDWRITTEN) return [];
    // A GradeLoop unit is called what the assignment calls it. The older kind
    // numbers its problems and letters its parts on screen, so that is its name.
    const name = gradeLoop
      ? sub.name || p.name
      : p.subsections.length === 1 ? `${pi + 1}` : `${pi + 1}(${String.fromCharCode(97 + si)})`;

    const answer = data[`p${pi}_s${si}`];
    const range = AI_GRADED_WORD_RANGES[type];
    const imageOnly = type === SubmissionType.IMAGE;
    const words = imageOnly ? 0 : countWords((range ? answer?.aiAnswer : answer?.textAnswer) ?? '');
    const images = imageOnly || type === SubmissionType.TEXT_AND_IMAGE ? answer?.imageAnswers?.length ?? 0 : 0;
    if (words === 0 && images === 0) return [UNFINISHED_WORDING.empty(name)];

    // Only a number of words the student can see beside the answer is named.
    const asked = imageOnly ? 0 : range?.min ?? (gradeLoop ? sub.minWords ?? 0 : 0);
    return words < asked ? [UNFINISHED_WORDING.short(name, words, asked)] : [];
  }));
};
