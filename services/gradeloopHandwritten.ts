/**
 * gradeloopHandwritten.ts: a GradeLoop Assignment File with handwritten units, on the generic page.
 *
 * Order 1520 rows B3 and B6; Assignment File spec 1.0.1 sections 2 and 3; Submission File spec
 * 1.0.1 section 3. A GradeLoop handwritten assignment is answered on the same generic answer page
 * every course shares, GBGEN1 (Fall, with QR) or GBGEN2 (Winter, no QR), both accepted (plan
 * decision 2). So it goes through the app's generic-page path, built in the Fall and tested since,
 * with three differences, all here or keyed on what is here:
 *
 *  - **The parts the student chooses from are the file's units and page groups** (H2): one choice
 *    per handwritten unit that stands alone, and one per page group, named by its parts, "1(b) and
 *    1(c)". Nothing else is offered: a page is one unit or one group (E187, E194).
 *  - **The map is the generic page's, built in**: an Assignment File carries no layout (spec 3). The
 *    GBGEN1 map is the Fall one, byte for byte; a GBGEN2 page is cut by `GBGEN2_ROW`.
 *  - **A page with no QR is tried as GBGEN2** (`pageCrops.ts`).
 */

import type { Assignment, CropRef, GenericPart, PageRef } from '../types';
import { chosenPartIds, genericCropRecord, genericCropsInPageOrder, type ResolvedGenericCrop } from './genericSheet';
import type { LayoutRow } from './layoutMap';
import { GBGEN2_DECLARED_MM, GBGEN2_LAYOUT_ID, GBGEN2_PART_ID, GBGEN2_REGION_ID, GBGEN2_TEMPLATE_ID } from './gbgen2Page';
import { PAGE_H_MM, PAGE_W_MM, round4 } from './pageFormat';
import { GradeLoopAssignment, GradeLoopSubsection, isGradeLoop } from './gradeloopPackage';

/** The Fall generic page's map, exactly as the Assignment Maker writes it (layout `5F0B10BC`). */
export const GBGEN1_MAP_NAME = 'layout_GBGEN1.csv';
export const GBGEN1_MAP_CSV =
  'assignment_id,layout_id,region_id,part_id,page_k,x0,y0,x1,y1,is_drawing,max_points\n' +
  'GBGEN1,5F0B10BC,gen,generic,1,0.0572,0.2053,0.9428,0.9186,0,0\n';

/** GBGEN2's one region: the box interior, as the map that gives `GBGEN2_LAYOUT_ID` declares it. */
export const GBGEN2_ROW: LayoutRow = {
  assignmentId: GBGEN2_TEMPLATE_ID, layoutId: GBGEN2_LAYOUT_ID, regionId: GBGEN2_REGION_ID, partId: GBGEN2_PART_ID,
  pageK: 1, isDrawing: false, maxPoints: 0,
  x0: round4(GBGEN2_DECLARED_MM.x0 / PAGE_W_MM), y0: round4(GBGEN2_DECLARED_MM.y0 / PAGE_H_MM),
  x1: round4(GBGEN2_DECLARED_MM.x1 / PAGE_W_MM), y1: round4(GBGEN2_DECLARED_MM.y1 / PAGE_H_MM),
};

/**
 * E236: the crop record for a page the app could not read and the student kept. The whole
 * photograph, since without the corner marks nothing can be cut; `direct_capture` says so to a
 * grader (no rectangle was registered). It starts with no question, like any new page.
 */
export const keptPageCrop = (
  page: { id: string; width: number; height: number; bytes?: number; warnings?: string[] }, captureId: string,
): CropRef => ({
  ...genericCropRecord({ row: GBGEN2_ROW, flags: [], width: page.width, height: page.height,
    bytes: page.bytes ?? 0, inkBox: null, inkVerdict: 'uncertain' }, page.id, page.warnings ?? [], captureId),
  cropSource: 'direct_capture',
});

/** A page group's choice id. A unit id is `q` and digits, so the two can never meet. */
export const GROUP_CHOICE_PREFIX = 'group:';
export const groupChoiceId = (group: string): string => `${GROUP_CHOICE_PREFIX}${group}`;

/** True for a GradeLoop file with any handwritten unit. */
export const isGradeLoopHandwritten = (a: Assignment | null | undefined): a is GradeLoopAssignment =>
  isGradeLoop(a) && a.inputMode === 'handwritten';

/**
 * The choices for labelling a page (H2), in the file's order: each handwritten unit that stands
 * alone, and each page group once, at its first unit. `part_id` is the unit id or `group:<id>`;
 * `label` is what the student reads: the unit's name, or the group's names joined by "and".
 */
export const handwrittenChoices = (a: GradeLoopAssignment): GenericPart[] => {
  const out: GenericPart[] = [];
  a.problems.forEach((p, pi) => {
    const subs = p.subsections as GradeLoopSubsection[];
    subs.forEach((u, si) => {
      if (u.submissionType !== 'Handwritten') return;
      const base = { problem_number: pi + 1, subsection_letter: '' };
      if (u.page_group === undefined) {
        out.push({ ...base, part_id: u.id, label: u.name || p.name, max_points: u.points });
        return;
      }
      if (si > 0 && subs[si - 1].page_group === u.page_group) return;
      const members = subs.filter(m => m.page_group === u.page_group);
      const names = members.map(m => m.name);
      const label = names.length === 2 ? `${names[0]} and ${names[1]}`
        : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
      out.push({ ...base, part_id: groupChoiceId(u.page_group), label, max_points: members.reduce((s, m) => s + m.points, 0) });
    });
  });
  return out;
};

/** The unit ids a choice stands for: one unit, or every unit of a group in the file's order. */
export const unitsOfChoice = (a: GradeLoopAssignment, choiceId: string): GradeLoopSubsection[] => {
  const units = a.problems.flatMap(p => p.subsections as GradeLoopSubsection[]);
  if (choiceId.startsWith(GROUP_CHOICE_PREFIX)) {
    const g = choiceId.slice(GROUP_CHOICE_PREFIX.length);
    return units.filter(u => u.page_group === g);
  }
  return units.filter(u => u.id === choiceId && u.submissionType === 'Handwritten');
};

/**
 * The assignment as the generic-page path reads it: `sheet: "generic"` and the choices as its
 * `parts`. Only the in-memory copy changes; the file's own keys are untouched, and the Submission
 * File is written from the GradeLoop fields, never from these two.
 */
export const asGenericSheet = (a: GradeLoopAssignment): GradeLoopAssignment =>
  ({ ...a, sheet: 'generic', parts: handwrittenChoices(a) });

// ---------- the Submission File (spec 1.0.1, section 3; order B5) ----------


/** One crop as the Submission File carries it: one per page and unit (3.3). */
export interface ResolvedUnitCrop extends ResolvedGenericCrop {
  /** The Assignment File's unit id, or null for a page with no choice (held by intake, step 6). */
  unitId: string | null;
}

/**
 * Every crop for the archive, from the labels as they are now. A page labelled with one unit gives
 * one crop, `q00_1`; a page labelled with a page group gives one crop under EACH unit of the group,
 * each the whole box, all with the same `page_file` (E194). Within a unit, pages keep capture order
 * and are numbered from 1. A page with no choice gives one `unlabelled_n` entry with no unit, which
 * the download stops on (H5) and intake holds (step 6).
 *
 * `part` is a per-unit part: `part_id` the unit id, `label` the unit's name, `max_points` its points.
 */
export const resolveGradeLoopCrops = (
  a: GradeLoopAssignment, crops: Record<string, CropRef>, pages: PageRef[],
): ResolvedUnitCrop[] => {
  const choices = a.parts ?? handwrittenChoices(a);
  const problemOf = new Map<string, number>();
  a.problems.forEach((p, pi) => p.subsections.forEach(u => problemOf.set(u.id, pi + 1)));
  const ordered = genericCropsInPageOrder(crops, pages).map(crop => {
    const choice = chosenPartIds(crop, choices)[0];
    return { crop, units: choice === undefined ? [] : unitsOfChoice(a, choice) };
  });
  const totals = new Map<string, number>();
  for (const { units } of ordered) for (const u of units) totals.set(u.id, (totals.get(u.id) ?? 0) + 1);
  const seen = new Map<string, number>();
  const pageFile = new Map(pages.map(p => [p.id, p.file]));
  return ordered.flatMap(({ crop, units }) => (units.length ? units : [null]).map(u => {
    const stem = u ? u.id : 'unlabelled';
    const n = (seen.get(stem) ?? 0) + 1;
    seen.set(stem, n);
    return {
      crop,
      key: `${stem}_${n}`,
      file: `crops/${stem}_${n}.jpg`,
      part: u ? { part_id: u.id, label: u.name, max_points: u.points, problem_number: problemOf.get(u.id) ?? 0, subsection_letter: '' } : null,
      partPage: u ? n : null,
      partPages: u ? totals.get(u.id)! : null,
      pageFile: pageFile.get(crop.fromPage ?? '') ?? null,
      unitId: u ? u.id : null,
    };
  }));
};

/**
 * The units the answers PDF is laid out by (spec 3.4): every handwritten unit, in the file's order,
 * with its page maximum (missing means 1, E193).
 */
export const handedInUnits = (a: GradeLoopAssignment) => a.problems.flatMap(p =>
  (p.subsections as GradeLoopSubsection[]).filter(u => u.submissionType === 'Handwritten')
    .map(u => ({ part_id: u.id, label: u.name, max_pages: u.max_pages ?? 1 })));

/** The group's name, "1(a) and 1(b)", for a unit in a page group; null for a unit on its own. */
export const groupLabelOf = (a: GradeLoopAssignment) => (unitId: string): string | null => {
  const unit = a.problems.flatMap(p => p.subsections as GradeLoopSubsection[]).find(u => u.id === unitId);
  if (!unit || unit.page_group === undefined) return null;
  return handwrittenChoices(a).find(c => c.part_id === groupChoiceId(unit.page_group!))?.label ?? null;
};

/** The per-unit parts the answers PDF is laid out by: every handwritten unit, in the file's order. */
export const handwrittenUnitParts = (a: GradeLoopAssignment) => a.problems.flatMap((p, pi) =>
  (p.subsections as GradeLoopSubsection[]).filter(u => u.submissionType === 'Handwritten')
    .map(u => ({ part_id: u.id, label: u.name, max_points: u.points, problem_number: pi + 1, subsection_letter: '' })));

// ---------- the stops at hand-in (H1, H5; order B4) ----------

const pagesWord = (n: number): string => (n === 1 ? 'page' : 'pages');

/** The stop for a handwritten assignment with no page (seal 169, question 1). DRAFT wording (E107). */
export const NO_PAGE_STOP = 'No page added. Add your pages, then download.';

/** A photo the app could not read and the student has not kept. DRAFT wording (E107). */
export const unreadStop = (n: number): string => `Page ${n} could not be read. Retake it, remove it or keep it.`;
/** A photo of some other sheet (no keep offered). DRAFT wording (E107). */
export const notAnswerPageStop = (n: number): string => `Page ${n} is not the answer page. Retake it on the answer page, or remove it.`;

/**
 * Every reason the download stops, as the sentences the student reads, in page order then the
 * file's order (E196, E200 item 4):
 *  - H5, a registered page with no choice: "Page 3 has no question chosen. Choose its question, or
 *    remove the page." The page number is its place among the photographed pages.
 *  - H1, a unit or group over its page maximum, a group counted once per page: "Question 2(b)
 *    allows 1 page; you have 2. Remove one, or move it to the question it belongs to." Over by
 *    more: "Question 2 allows 3 pages; you have 5. Remove 2, or move them to the question they
 *    belong to." A group: "1(a) and 1(b) share 1 page; you have 2. ..."
 * "question", not "part", in every one (coordinator 31 Dec 2026, 20:55, point 1, E107).
 * Fewer pages than the maximum is fine; a unit with none is the completeness check's (H4).
 */
export const handInStops = (
  a: GradeLoopAssignment, crops: Record<string, CropRef>, pages: PageRef[],
): string[] => {
  const choices = a.parts ?? handwrittenChoices(a);
  const ordered = genericCropsInPageOrder(crops, pages);
  const out: string[] = [];
  // Coordinator ruling, 31 Dec 2026 15:20 (seal 169, question 1): a handwritten assignment with no
  // page filed under a question makes no file. Only when every unit is handwritten: a mixed file
  // with typed answers still hands those in.
  const allHandwritten = a.problems.every(p =>
    (p.subsections as GradeLoopSubsection[]).every(u => u.submissionType === 'Handwritten'));
  // E236, first half (coordinator 31 Dec 17:20, item 3): a photo the app could not read goes
  // into no file unless the student keeps it. Retake, remove or keep; the download waits.
  pages.forEach((p, i) => {
    const st = p.registration?.status;
    if (st === 'failed' && !p.registration?.keptByStudent) out.push(unreadStop(i + 1));
    if (st === 'layout_mismatch') out.push(notAnswerPageStop(i + 1));
  });
  if (allHandwritten && ordered.length === 0 && out.length === 0) {
    out.push(NO_PAGE_STOP);
    return out;
  }
  for (const crop of ordered) {
    if (chosenPartIds(crop, choices).length === 0) {
      const n = pages.findIndex(p => p.id === crop.fromPage) + 1;
      out.push(`Page ${n} has no question chosen. Choose its question, or remove the page.`);
    }
  }
  for (const choice of choices) {
    const have = ordered.filter(c => chosenPartIds(c, choices)[0] === choice.part_id).length;
    const units = unitsOfChoice(a, choice.part_id);
    const max = units[0]?.max_pages ?? 1;
    if (have <= max) continue;
    const over = have - max;
    const fix = over === 1
      ? 'Remove one, or move it to the question it belongs to.'
      : `Remove ${over}, or move them to the question they belong to.`;
    out.push(choice.part_id.startsWith(GROUP_CHOICE_PREFIX)
      ? `${choice.label} share ${max} ${pagesWord(max)}; you have ${have}. ${fix}`
      : `Question ${choice.label} allows ${max} ${pagesWord(max)}; you have ${have}. ${fix}`);
  }
  return out;
};

/**
 * The panel around the stops. Heading and line cleared by André Knoesen, by voice, 30 Dec 2026,
 * 18:25; the button, "Back to my pages", cleared 18:36 ("Okay, I'm clearing them"). The line names
 * the button as shown, "Download" (coordinator 31 Dec 2026, 20:55, point 4, E107).
 */
export const HAND_IN_STOP_WORDING = {
  heading: 'Nothing was downloaded yet',
  body: 'Fix these, then press Download again:',
  close: 'Back to my pages',
} as const;
