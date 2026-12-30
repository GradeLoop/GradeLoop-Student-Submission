/**
 * gbgen2Page.ts: the Winter 2027 generic answer page, GBGEN2.
 *
 * Order B1 of `inbox\APP\2026-12-29_1520_COORDINATOR_ORDER_SUBMISSION_APP_BUILDER_HANDWRITTEN.md`;
 * geometry from section 1 of `PLAN_GBGEN2_PAGE_AND_EEC130B_2026-12-29.md` (P1 to P12).
 *
 * **What changes from GBGEN1** (`GradeBridge-Assignment-Maker/services/genericAnswerPage.ts`,
 * layout id `5F0B10BC`), by André Knoesen's decision of 11 November 2026, confirmed 29 December:
 *
 * - **No QR code.** On the generic page the QR said only "this is our answer page" and which way is up.
 * - **The NW corner mark is hollow** (P2, P3): a 5.0 mm square with a 2.5 mm white centre. The other
 *   three are solid. Wherever the hollow mark lands in a photograph, that corner is the top left.
 * - **A larger writing box** (P5): it starts at y 46.0 instead of 57.0, 211 mm tall instead of 200.
 *   The bottom stays at y 257.0, the limit set by the SW and SE corner keep-outs.
 * - **The independent check is the box border** (P8): with no QR, four marks fit exactly and prove
 *   nothing; the four corners of the printed border, found after the fit, are what is checked.
 * - **The line under the box** (P7): "Write inside the box. Only what is inside the box is submitted."
 *   (André Knoesen, 11 Nov 2026, 15:54). It replaces GBGEN1's "Write only inside the box. ... Start
 *   each problem on a new page.", whose last sentence E187 and E194 overtook.
 * - **No "This side up"** (André Knoesen, 30 Dec 2026, 09:28: with all the writing, which way is up
 *   is obvious). The hollow top-left mark still names the top left for the app.
 * - **The printing line** names the hollow mark (E107, coordinator 0936): "... All four corner squares
 *   must appear; the top left one is hollow."
 * - **The font is inside the PDF** (R6, coordinator 0936): Liberation Sans (SIL Open Font License
 *   1.1, `vendor/fonts/`), metric-compatible with Helvetica, so every printer and tablet draws the
 *   same text at the same width. The generator takes the two TTF files as base64.
 *
 * **Unchanged from GBGEN1:** US Letter; the four mark positions and size, so the mark search is the
 * same; the fields line, at the same place; the identity and pencil lines, word for word; the feint
 * writing rules at 75 percent grey; two identical sides, so the PDF prints duplex.
 *
 * **Everything is a constant.** Changing any number below moves `GBGEN2_LAYOUT_ID`: that is a new
 * page version, never an edit to this one. `tests/gbgen2-page-tests.mjs` holds the numbers.
 *
 * **Nothing printed sits in a mark's search window** (spec 3.2: 30 mm square on each predicted mark
 * centre), so no letter can be taken for a mark: text stays right of x 30.0 near the top-left mark,
 * left of x 186.4 near the top-right one, and between those at the bottom.
 */

import { jsPDF } from 'jspdf';
import {
  MARK_CENTRES_MM, MARK_SEARCH_WINDOW_MM, MARK_SIZE_MM, PAGE_H_MM, PAGE_W_MM, RectMm,
} from './pageFormat';
import { HashableRegion, computeLayoutId } from './qrPayload';

// ---- Identity --------------------------------------------------------------

export const GBGEN2_TEMPLATE_ID = 'GBGEN2';
/** The one region, as on GBGEN1: the map's `region_id` and `part_id`. */
export const GBGEN2_REGION_ID = 'gen';
export const GBGEN2_PART_ID = 'generic';
export const GBGEN2_PDF_NAME = `GradeBridge_answer_page_${GBGEN2_TEMPLATE_ID}.pdf`;
/**
 * The page's layout id: the first 8 hex of the SHA-256 of the map (spec 2.2). Recomputed by
 * `gbgen2LayoutId()` and held equal to this constant by the test; the generator refuses to draw
 * if they disagree.
 */
export const GBGEN2_LAYOUT_ID = '0019F273';

// ---- Geometry, mm on US Letter ------------------------------------------------

const round4 = (n: number): number => Math.round(n * 10000) / 10000;

/** The printed border: 1 pt, black. */
export const GBGEN2_BORDER_MM = round4(25.4 / 72);

/** The writing box, outer edge of its border. */
export const GBGEN2_BOX_MM: RectMm = { x0: 12.0, y0: 46.0, x1: 203.9, y1: 257.0 };

/** The declared rectangle: the box interior, inside the border, so no crop carries the border's ink. */
export const GBGEN2_DECLARED_MM: RectMm = {
  x0: round4(GBGEN2_BOX_MM.x0 + GBGEN2_BORDER_MM), y0: round4(GBGEN2_BOX_MM.y0 + GBGEN2_BORDER_MM),
  x1: round4(GBGEN2_BOX_MM.x1 - GBGEN2_BORDER_MM), y1: round4(GBGEN2_BOX_MM.y1 - GBGEN2_BORDER_MM),
};

/**
 * The four corners of the border, at the centre of its stroke, NW, NE, SW, SE: the independent
 * check (P8). After the fit on the four marks, each is predicted and looked for; the worst miss is
 * the page's `residual_mm`.
 */
export const GBGEN2_BOX_CORNERS_MM: ReadonlyArray<readonly [number, number]> = (() => {
  const h = GBGEN2_BORDER_MM / 2;
  const b = GBGEN2_BOX_MM;
  return [
    [round4(b.x0 + h), round4(b.y0 + h)], [round4(b.x1 - h), round4(b.y0 + h)],
    [round4(b.x0 + h), round4(b.y1 - h)], [round4(b.x1 - h), round4(b.y1 - h)],
  ] as const;
})();

/** 26 equal writing bands; the feint rules stop 3 mm short of each side. */
export const GBGEN2_BANDS = 26;
export const GBGEN2_BAND_MM = round4((GBGEN2_BOX_MM.y1 - GBGEN2_BOX_MM.y0) / GBGEN2_BANDS);
export const GBGEN2_RULE_INSET_MM = 3.0;
/** The rules' grey, 0 to 255: 191 is 75 percent, as on GBGEN1 (the known-darkness reference). */
export const GBGEN2_RULE_GREY = 191;

/** The hollow NW mark: a 5.0 mm square with this white centre (P2). */
export const GBGEN2_HOLLOW_CENTRE_MM = 2.5;

/**
 * The fields line's strip, for the review (as `GENERIC_FIELDS_STRIP_MM` on GBGEN1). The line's top
 * is at y 28.0 as on GBGEN1, but it starts at x 30.0, not 12.0, so it stays out of the NW mark's
 * search window; the strip stops above the identity line, which on GBGEN2 starts at y 33.8.
 */
export const GBGEN2_FIELDS_STRIP_MM: RectMm = { x0: 27.0, y0: 21.0, x1: 160.0, y1: 33.6 };

// ---- The printed strings ------------------------------------------------------

export const GBGEN2_HEADER_TEXT = `GradeBridge   answer page   ${GBGEN2_TEMPLATE_ID}`;
export const GBGEN2_FIELDS_TEXT = 'Problem __________   Part __________   Page ______ of ______';
/** GBGEN1's, word for word. */
export const GBGEN2_IDENTITY_TEXT =
  'Do not write your name, student ID or email address anywhere on this page.';
/** GBGEN1's, word for word. */
export const GBGEN2_PENCIL_TEXT =
  'Write with a soft pencil (2B or B) or a pen. Hard pencils come out faint and photograph badly.';
/** GBGEN1's, with its last sentence naming the hollow mark (E107, coordinator 0936). */
export const GBGEN2_PRINTING_TEXT =
  'Print on US Letter at 100%, not "fit to page", single or double sided. All four corner squares must appear; the top left one is hollow.';
/** P7, André Knoesen, 11 Nov 2026, 15:54. */
export const GBGEN2_UNDER_BOX_TEXT =
  'Write inside the box. Only what is inside the box is submitted.';

/** Every string the page prints, for the test that asserts each is on the page. */
export const GBGEN2_PRINTED_STRINGS: readonly string[] = [
  GBGEN2_HEADER_TEXT, GBGEN2_FIELDS_TEXT, GBGEN2_IDENTITY_TEXT,
  GBGEN2_PENCIL_TEXT, GBGEN2_PRINTING_TEXT, GBGEN2_UNDER_BOX_TEXT,
];

/** Where each line is drawn: top of the line (jsPDF `baseline: 'top'`), size, weight, alignment. */
export const GBGEN2_TEXT_LAYOUT = {
  header: { x: 32.0, y: 10.0, pt: 9, bold: false },
  fields: { x: 30.0, y: 28.0, pt: 12, bold: false },
  identity: { x: 12.0, y: 33.8, pt: 10, bold: true },
  pencil: { x: 12.0, y: 38.5, pt: 8, bold: false },
  printing: { x: 12.0, y: 41.9, pt: 8, bold: false },
  underBox: { xCentre: PAGE_W_MM / 2, y: 258.3, pt: 9, bold: true },
} as const;

/** Two identical sides, so a duplex print gives one sheet with an answer page on each side. */
export const GBGEN2_PDF_PAGES = 2;

/**
 * A fixed date, written as the PDF date string itself, so the PDF is byte for byte the same every
 * time and on every machine (a `Date` would be written in the building machine's time zone).
 */
export const GBGEN2_PDF_DATE = "D:20261230000000+00'00'";
export const GBGEN2_PDF_FILE_ID = '474247454E3200000000000000000002';

/** The embedded font (R6): Liberation Sans 2, SIL OFL 1.1, files in `vendor/fonts/`. */
export const GBGEN2_FONT_NAME = 'LiberationSans';
export const GBGEN2_FONT_FILES = { regular: 'LiberationSans-Regular.ttf', bold: 'LiberationSans-Bold.ttf' } as const;
/** The two TTF files, base64, as `generateGbgen2` takes them. */
export interface Gbgen2Fonts { regular: string; bold: string }

// ---- The map and its id -------------------------------------------------------

const toFraction = (r: RectMm) => ({
  x0: round4(r.x0 / PAGE_W_MM), y0: round4(r.y0 / PAGE_H_MM),
  x1: round4(r.x1 / PAGE_W_MM), y1: round4(r.y1 / PAGE_H_MM),
});

export const gbgen2LayoutRows = (): HashableRegion[] => [{
  regionId: GBGEN2_REGION_ID, partId: GBGEN2_PART_ID, pageK: 1, ...toFraction(GBGEN2_DECLARED_MM),
}];

export const gbgen2LayoutId = (): Promise<string> => computeLayoutId(gbgen2LayoutRows());

// ---- Checks on the drawing ------------------------------------------------------

export interface TextBox { what: string; x0: number; y0: number; x1: number; y1: number }

const overlaps = (a: RectMm, b: RectMm) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Every reason the drawn text breaks the page's rules; empty when it keeps them. */
export const gbgen2TextViolations = (boxes: readonly TextBox[]): string[] => {
  const bad: string[] = [];
  const half = MARK_SEARCH_WINDOW_MM / 2;
  MARK_CENTRES_MM.forEach(([cx, cy], i) => {
    const w = { x0: cx - half, y0: cy - half, x1: cx + half, y1: cy + half };
    for (const t of boxes) if (overlaps(t, w)) bad.push(`${t.what} enters the search window of mark ${['NW', 'NE', 'SW', 'SE'][i]}`);
  });
  for (const t of boxes) {
    if (t.what !== 'header' && t.y0 < 25.0) bad.push(`${t.what} is in the 25 mm identity band`);
    if (overlaps(t, GBGEN2_BOX_MM)) bad.push(`${t.what} overlaps the writing box`);
    if (t.x0 < 12.0 || t.x1 > 203.9) bad.push(`${t.what} runs outside x 12.0 to 203.9`);
  }
  if (GBGEN2_TEXT_LAYOUT.identity.y < GBGEN2_FIELDS_STRIP_MM.y1) bad.push('the identity line starts inside the fields strip');
  return bad;
};

// ---- Drawing --------------------------------------------------------------------

const drawMarks = (doc: jsPDF) => {
  doc.setFillColor(0, 0, 0);
  for (const [cx, cy] of MARK_CENTRES_MM) {
    doc.rect(cx - MARK_SIZE_MM / 2, cy - MARK_SIZE_MM / 2, MARK_SIZE_MM, MARK_SIZE_MM, 'F');
  }
  // The NW mark's white centre.
  const [cx, cy] = MARK_CENTRES_MM[0];
  const c = GBGEN2_HOLLOW_CENTRE_MM;
  doc.setFillColor(255, 255, 255);
  doc.rect(cx - c / 2, cy - c / 2, c, c, 'F');
  doc.setFillColor(0, 0, 0);
};

export const gbgen2Text = (
  doc: jsPDF, s: string, x: number, y: number, pt: number, bold: boolean,
  boxes: TextBox[], what: string, align: 'left' | 'right' | 'centre' = 'left',
) => {
  doc.setFont(GBGEN2_FONT_NAME, bold ? 'bold' : 'normal');
  doc.setFontSize(pt);
  doc.setTextColor(0);
  const w = doc.getTextWidth(s);
  const x0 = align === 'right' ? x - w : align === 'centre' ? x - w / 2 : x;
  doc.text(s, x0, y, { baseline: 'top' });
  boxes.push({ what, x0: round4(x0), y0: y, x1: round4(x0 + w), y1: round4(y + pt * 1.2 * 25.4 / 72) });
};

const drawBox = (doc: jsPDF) => {
  const b = GBGEN2_BOX_MM;
  const s = GBGEN2_BORDER_MM;
  doc.setDrawColor(0);
  doc.setLineWidth(s);
  doc.setLineDashPattern([], 0);
  doc.rect(b.x0 + s / 2, b.y0 + s / 2, (b.x1 - b.x0) - s, (b.y1 - b.y0) - s, 'S');
  const x0 = b.x0 + GBGEN2_RULE_INSET_MM;
  const x1 = b.x1 - GBGEN2_RULE_INSET_MM;
  doc.setDrawColor(GBGEN2_RULE_GREY);
  doc.setLineWidth(0.5 * 25.4 / 72);
  doc.setLineDashPattern([], 0);
  for (let k = 1; k < GBGEN2_BANDS; k++) {
    const y = round4(b.y0 + k * (b.y1 - b.y0) / GBGEN2_BANDS);
    doc.line(x0, y, x1, y);
  }
  doc.setDrawColor(0);
};

/** Draws one side of the page into `doc`'s current page; the fonts must already be added. */
export const drawGbgen2Side = (doc: jsPDF, boxes: TextBox[]) => {
  drawMarks(doc);
  const L = GBGEN2_TEXT_LAYOUT;
  gbgen2Text(doc, GBGEN2_HEADER_TEXT, L.header.x, L.header.y, L.header.pt, L.header.bold, boxes, 'header');
  gbgen2Text(doc, GBGEN2_FIELDS_TEXT, L.fields.x, L.fields.y, L.fields.pt, L.fields.bold, boxes, 'fields line');
  gbgen2Text(doc, GBGEN2_IDENTITY_TEXT, L.identity.x, L.identity.y, L.identity.pt, L.identity.bold, boxes, 'identity line');
  gbgen2Text(doc, GBGEN2_PENCIL_TEXT, L.pencil.x, L.pencil.y, L.pencil.pt, L.pencil.bold, boxes, 'pencil line');
  gbgen2Text(doc, GBGEN2_PRINTING_TEXT, L.printing.x, L.printing.y, L.printing.pt, L.printing.bold, boxes, 'printing line');
  gbgen2Text(doc, GBGEN2_UNDER_BOX_TEXT, L.underBox.xCentre, L.underBox.y, L.underBox.pt, L.underBox.bold, boxes, 'under-box line', 'centre');
  drawBox(doc);
};

export interface GeneratedGbgen2 {
  pdf: ArrayBuffer;
  layoutId: string;
  textBoxes: TextBox[];
}

/** Puts the two font files inside `doc` (R6). */
export const addGbgen2Fonts = (doc: jsPDF, fonts: Gbgen2Fonts) => {
  doc.addFileToVFS(GBGEN2_FONT_FILES.regular, fonts.regular);
  doc.addFont(GBGEN2_FONT_FILES.regular, GBGEN2_FONT_NAME, 'normal');
  doc.addFileToVFS(GBGEN2_FONT_FILES.bold, fonts.bold);
  doc.addFont(GBGEN2_FONT_FILES.bold, GBGEN2_FONT_NAME, 'bold');
};

/**
 * Draws the page as a PDF of two identical sides. **Throws** rather than return a page whose text
 * breaks a rule above, or whose map no longer hashes to `GBGEN2_LAYOUT_ID`.
 */
export const generateGbgen2 = async (fonts: Gbgen2Fonts): Promise<GeneratedGbgen2> => {
  if (!fonts?.regular || !fonts?.bold) throw new Error('GBGEN2 not drawn: the two font files are needed, so the font is inside the PDF (R6)');
  const layoutId = await gbgen2LayoutId();
  if (layoutId !== GBGEN2_LAYOUT_ID) {
    throw new Error(`GBGEN2's map hashes to ${layoutId}, not ${GBGEN2_LAYOUT_ID}: the geometry changed, which is a new page version`);
  }
  const doc = new jsPDF({ unit: 'mm', format: [PAGE_W_MM, PAGE_H_MM], orientation: 'portrait' });
  doc.setCreationDate(GBGEN2_PDF_DATE);
  doc.setFileId(GBGEN2_PDF_FILE_ID);
  doc.setProperties({ title: `GradeBridge answer page ${GBGEN2_TEMPLATE_ID}` });
  addGbgen2Fonts(doc, fonts);
  const reset = () => { doc.setLineWidth(GBGEN2_BORDER_MM); doc.setDrawColor(0); };
  reset();
  const boxes: TextBox[] = [];
  for (let side = 1; side <= GBGEN2_PDF_PAGES; side++) {
    doc.addPage([PAGE_W_MM, PAGE_H_MM], 'portrait');
    const sideBoxes: TextBox[] = [];
    drawGbgen2Side(doc, sideBoxes);
    if (side === 1) boxes.push(...sideBoxes);
    reset();
  }
  doc.deletePage(1);
  const bad = gbgen2TextViolations(boxes);
  if (bad.length) throw new Error(`GBGEN2 not drawn:\n  ${bad.join('\n  ')}`);
  return { pdf: doc.output('arraybuffer'), layoutId, textBoxes: boxes };
};
