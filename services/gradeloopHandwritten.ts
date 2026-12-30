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

import type { Assignment, GenericPart } from '../types';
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
