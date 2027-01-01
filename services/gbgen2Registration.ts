/**
 * gbgen2Registration.ts: registering a photograph of the GBGEN2 answer page, which has no QR code.
 *
 * Order B6 of `inbox\APP\2026-12-29_1520_COORDINATOR_ORDER_SUBMISSION_APP_BUILDER_HANDWRITTEN.md`;
 * plan A1 and P8 of `PLAN_GBGEN2_PAGE_AND_EEC130B_2026-12-29.md`. GBGEN1 is untouched: it keeps
 * `registration.ts`, QR first (A2).
 *
 * ## Two witnesses, neither of them the fit's own input
 *
 * With a QR, the symbol says which way is up and is the independent check on the fit. GBGEN2 has
 * neither job done by a QR, so:
 *
 *  1. **The four marks** are found as on GBGEN1 (`findMarksInWindow`, one pass over the frame), and
 *     every set of four that could be one sheet's corners is tried in each of its four rotations.
 *  2. **The box border** is the independent check (P8). For each fit, the four corners of the
 *     printed border are predicted and looked for, edge by edge, in the photograph, within
 *     `EDGE_SEARCH_MM` of where the fit puts them. The box is not symmetric on the page (31.5 mm
 *     below the top marks, 7.9 mm above the bottom ones), so a fit turned the wrong way, or onto
 *     another sheet (GBGEN1's box starts 11 mm lower), misses it by far more than that, and the
 *     border is not there to be found.
 *  2a. **The cut is made at the box's own lines** (ruling R6, coordinator 1 January 2027, 13:28;
 *     André Knoesen 13:05, "It needs to pass that one"). The four marks sit 8 to 32 mm outside the
 *     box, and a photographed sheet is not flat: paper curls, lenses bow, by a millimetre or two
 *     across a page. Until 1 January a page was refused when the marks' flat fit put a box corner
 *     more than `RESIDUAL_MAX_MM` from where it was, and that same fit cut the crop, so a good but
 *     curled sheet was refused (the three photos of 1 January: 1.24 to 1.52 mm at the top right).
 *     Now the marks find the page and say which way is up, and the border must be found within
 *     `EDGE_SEARCH_MM` of where they put it; the cut is then fitted to the border itself, found along
 *     all four edges (`fitToBorder`): a least-squares transform, and a warp that follows the border
 *     where no flat fit can. The page's residual is measured where nothing was fitted: the border
 *     looked for again half way between the fitted places, and at the four corners, through the
 *     transform and the warp. That is how far the cut is from the printed box, held to
 *     `RESIDUAL_MAX_MM` (1.0 mm): a page is refused when the box cannot be found or the cut would
 *     lose part of it.
 *  3. **The hollow mark** must be the one the winning fit calls the top left, and the other three
 *     must be solid (P2, P3). So orientation is said twice, by the box and by the hollow mark, and
 *     the page is used only when they agree.
 *
 * Fewer than four marks is a refusal: the student retakes the photo. No rescue (the reset of
 * 1 September 2026: the app judges a photograph, it does not repair it).
 *
 * Plain typed arrays only, no DOM, so the tests drive exactly this code.
 */

import { MARK_CENTRES_MM, MARK_SIZE_MM, PAGE_H_MM, PAGE_W_MM, RESIDUAL_MAX_MM } from './pageFormat';
import { Matrix3, Point, applyMatrix, homographyFromPoints, homographyFromQuad } from './homography';
import { MarkCandidate, findMarksInWindow } from './markDetect';
import { Gray, Rgba, toGray } from './raster';
import type { RegistrationResult } from './registration';
import { GBGEN2_BOX_MM, GBGEN2_BORDER_MM, GBGEN2_HOLLOW_CENTRE_MM, GBGEN2_LAYOUT_ID, GBGEN2_TEMPLATE_ID } from './gbgen2Page';

export interface Gbgen2Registration extends RegistrationResult {
  template: typeof GBGEN2_TEMPLATE_ID;
  layoutId: typeof GBGEN2_LAYOUT_ID;
  /** Box-corner misses, page mm, NW NE SW SE; Infinity where the border was not found. */
  boxCornerMm: number[] | null;
  /** True when the mark the fit calls the top left is hollow and the other three are solid. */
  hollowAgrees: boolean;
  /** 2a: where the border was found against `transform`; the cut is `gbgen2PageToPhoto(transform, boxWarp)`. */
  boxWarp?: BoxWarp | null;
}

/** Candidates kept from the one detector pass. Four of 14 in 4 rotations: 4,004 fits, each cheap. */
const MAX_CANDIDATES = 14;
/** The page's long edge is assumed to fill this much of the frame's long edge, for the mark size. */
const ASSUMED_FILL = 0.72;
/** How far, in page mm, the border is looked for on each side of where the fit puts it. */
const EDGE_SEARCH_MM = 2.5;
const EDGE_STEP_MM = 0.1;
/** Where along each border edge it is measured, mm from the corner: clear of the feint rules (8.1 mm apart). */
const EDGE_AT_MM = [4.0, 12.0];
/** The border must be at least this much darker than the paper on both sides of it to count as found. */
const EDGE_CONTRAST_MIN = 15;
/** How far each side of the line the paper is read, mm: past a blurred 0.35 mm line, short of anything else. */
const RIDGE_HALF_MM = 0.8;
/** The implied scale of every side of the mark rectangle within this factor of every other. */
const MAX_FORESHORTENING = 1.9;
/** The border's own fit (2a): places measured along each edge, from 2 mm in from each corner. */
const BORDER_SAMPLES_PER_EDGE = 16;
/** Rounds of fit and measure: each round looks for the border again where the last fit put it. */
const BORDER_FIT_ROUNDS = 3;
/** Hollowness: centre brightness as a share of the way from the mark's ink to the paper. */
const HOLLOW_MIN = 0.45;
const SOLID_MAX = 0.35;

const SPAN_X = MARK_CENTRES_MM[1][0] - MARK_CENTRES_MM[0][0];
const SPAN_Y = MARK_CENTRES_MM[2][1] - MARK_CENTRES_MM[0][1];
/** NW, NE, SE, SW: the order going round the sheet clockwise. */
const ROUND = [0, 1, 3, 2];

const sample = (g: Gray, x: number, y: number): number => {
  if (!(x >= 0 && y >= 0 && x <= g.width - 1 && y <= g.height - 1)) return NaN;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, g.width - 1), y1 = Math.min(y0 + 1, g.height - 1);
  const fx = x - x0, fy = y - y0;
  const d = g.data, w = g.width;
  return (d[y0 * w + x0] * (1 - fx) + d[y0 * w + x1] * fx) * (1 - fy)
    + (d[y1 * w + x0] * (1 - fx) + d[y1 * w + x1] * fx) * fy;
};

/**
 * Where the border actually is, against where the fit puts it, at one place on one edge, in page mm.
 *
 * The border is a thin dark line with paper on both sides, so it is found as a **ridge**: the point
 * whose brightness is furthest below the brighter-than-it on BOTH sides, `RIDGE_HALF_MM` away. The
 * darkest point alone is not enough: a dark patch of writing, or a shadow, just inside the box is
 * darker than a 0.35 mm line seen through a phone's blur, and it would pull the edge onto itself.
 * A step from paper to a dark area scores nothing as a ridge, because one side is not brighter.
 * Null when no point stands out by `EDGE_CONTRAST_MIN` grey levels.
 */
/** Page mm to photograph pixels: a transform, or a transform after the box's warp (2a). */
export type PageToPhoto = Matrix3 | ((p: Point) => Point);
const toPhoto = (m: PageToPhoto, p: Point): Point => (typeof m === 'function' ? m(p) : applyMatrix(m, p));

const edgeOffset = (g: Gray, t: PageToPhoto, across: Point, at: Point): number | null => {
  const at_ = (s: number): number => {
    const p = toPhoto(t, { x: at.x + across.x * s, y: at.y + across.y * s });
    return sample(g, p.x, p.y);
  };
  let best = -Infinity, bestS = 0;
  for (let s = -EDGE_SEARCH_MM; s <= EDGE_SEARCH_MM + 1e-9; s += EDGE_STEP_MM) {
    const v = at_(s), a = at_(s - RIDGE_HALF_MM), b = at_(s + RIDGE_HALF_MM);
    if (Number.isNaN(v) || Number.isNaN(a) || Number.isNaN(b)) return null;
    const ridge = Math.min(a, b) - v;
    if (ridge > best) { best = ridge; bestS = s; }
  }
  return best >= EDGE_CONTRAST_MIN ? bestS : null;
};

/**
 * The four border corners' misses, page mm, NW NE SW SE (P8). Each corner is the meeting of two
 * edges; each edge is measured at two places and the offsets averaged; the miss is their length.
 */
export const boxCornerMisses = (g: Gray, t: PageToPhoto): number[] => {
  const b = GBGEN2_BOX_MM, h = GBGEN2_BORDER_MM / 2;
  const left = b.x0 + h, right = b.x1 - h, top = b.y0 + h, bottom = b.y1 - h;
  const corners: Array<[number, number, number, number]> = [
    // corner x, corner y, direction into the box along x, along y
    [left, top, 1, 1], [right, top, -1, 1], [left, bottom, 1, -1], [right, bottom, -1, -1],
  ];
  return corners.map(([cx, cy, sx, sy]) => {
    const dys: number[] = [], dxs: number[] = [];
    for (const a of EDGE_AT_MM) {
      const dy = edgeOffset(g, t, { x: 0, y: 1 }, { x: cx + sx * a, y: cy });
      const dx = edgeOffset(g, t, { x: 1, y: 0 }, { x: cx, y: cy + sy * a });
      if (dy === null || dx === null) return Infinity;
      dys.push(dy); dxs.push(dx);
    }
    const my = dys.reduce((s, v) => s + v, 0) / dys.length;
    const mx = dxs.reduce((s, v) => s + v, 0) / dxs.length;
    // Two measurements of one straight edge that disagree by more than the budget are not one edge.
    if (Math.abs(dys[0] - dys[1]) > RESIDUAL_MAX_MM || Math.abs(dxs[0] - dxs[1]) > RESIDUAL_MAX_MM) return Infinity;
    return Math.hypot(mx, my);
  });
};

/** The border's four lines, page mm, at the centre of the stroke. */
const borderLines = () => {
  const b = GBGEN2_BOX_MM, h = GBGEN2_BORDER_MM / 2;
  return { left: b.x0 + h, right: b.x1 - h, top: b.y0 + h, bottom: b.y1 - h };
};

/**
 * The places the border is measured, along each edge from 2 mm in from each corner: `n` evenly
 * spaced, or (`between`) the `n - 1` places half way between those, which no fit has seen.
 */
const borderPlaces = (n: number, between: boolean): Array<{ at: Point; across: Point; edge: number; along: number }> => {
  const { left, right, top, bottom } = borderLines();
  const out: Array<{ at: Point; across: Point; edge: number; along: number }> = [];
  const count = between ? n - 1 : n;
  for (let i = 0; i < count; i++) {
    const k = between ? (i + 0.5) / (n - 1) : i / (n - 1);
    const x = left + 2 + (right - left - 4) * k;
    const y = top + 2 + (bottom - top - 4) * k;
    out.push({ at: { x, y: top }, across: { x: 0, y: 1 }, edge: 0, along: x });
    out.push({ at: { x, y: bottom }, across: { x: 0, y: 1 }, edge: 1, along: x });
    out.push({ at: { x: left, y }, across: { x: 1, y: 0 }, edge: 2, along: y });
    out.push({ at: { x: right, y }, across: { x: 1, y: 0 }, edge: 3, along: y });
  }
  return out;
};

/** The border measured at `places`; null when it is not found at half the places on any one edge. */
const measureBorder = (g: Gray, t: PageToPhoto, places: ReturnType<typeof borderPlaces>): Array<number | null> | null => {
  const offs = places.map(p => edgeOffset(g, t, p.across, p.at));
  for (let e = 0; e < 4; e++) {
    const onEdge = offs.filter((o, i) => places[i].edge === e);
    if (onEdge.filter(o => o !== null).length * 2 < onEdge.length) return null;
  }
  return offs;
};

/**
 * Where the border is, against a transform, along each edge: page mm across the edge at each place
 * along it (`along`, ascending). A place where it was not found takes the line between its
 * neighbours, or the nearest found value at an end.
 */
export interface BoxWarp {
  along: { x: number[]; y: number[] };
  top: number[]; bottom: number[]; left: number[]; right: number[];
}

const fillGaps = (v: Array<number | null>): number[] => {
  const known = v.map((o, i) => (o === null ? -1 : i)).filter(i => i >= 0);
  return v.map((o, i) => {
    if (o !== null) return o;
    const before = known.filter(k => k < i).pop(), after = known.find(k => k > i);
    if (before === undefined) return v[after!] as number;
    if (after === undefined) return v[before] as number;
    const f = (i - before) / (after - before);
    return (v[before] as number) * (1 - f) + (v[after] as number) * f;
  });
};

const interp = (xs: number[], ys: number[], x: number): number => {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  let i = 1;
  while (xs[i] < x) i++;
  const f = (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return ys[i - 1] * (1 - f) + ys[i] * f;
};

/**
 * The page point the cut takes for page point `p` (2a): moved, across each edge, by where the
 * border was found, blended linearly from one edge to the opposite one. On the border itself it is
 * exactly where the border was measured; in between it bends as the border bends. Outside the box
 * (the fields line above it) it takes the nearest edge's value.
 */
export const warpPoint = (w: BoxWarp, p: Point): Point => {
  const { left, right, top, bottom } = borderLines();
  const u = Math.min(1, Math.max(0, (p.x - left) / (right - left)));
  const v = Math.min(1, Math.max(0, (p.y - top) / (bottom - top)));
  const dx = (1 - u) * interp(w.along.y, w.left, p.y) + u * interp(w.along.y, w.right, p.y);
  const dy = (1 - v) * interp(w.along.x, w.top, p.x) + v * interp(w.along.x, w.bottom, p.x);
  return { x: p.x + dx, y: p.y + dy };
};

/** Page mm to photograph pixels for a page read with a warp: the transform after the warp. */
export const gbgen2PageToPhoto = (t: Matrix3, w: BoxWarp | null | undefined): ((p: Point) => Point) =>
  (p: Point) => applyMatrix(t, w ? warpPoint(w, p) : p);

/**
 * The cut, fitted to the box's own border (2a), starting from the marks' fit `t0`:
 *  1. a least-squares transform to where the border is found along all four edges (each round looks
 *     for it again where the last fit put it, within `EDGE_SEARCH_MM`);
 *  2. the warp: how far, at each place, the border still is from that transform (a sheet that is not
 *     flat, or a lens that bows, leaves a millimetre or two no flat fit can take up);
 *  3. **the independent check**: the border looked for again at the places half way between those
 *     the fit and the warp were made from, and at the four corners as P8 measures them, through the
 *     transform and the warp. The worst miss there is the page's residual: how far the cut is from
 *     the printed box where nothing was fitted to it.
 * Null when the border is not found at half the places on any one edge.
 */
export const fitToBorder = (g: Gray, t0: Matrix3): { t: Matrix3; warp: BoxWarp; worstMm: number } | null => {
  const places = borderPlaces(BORDER_SAMPLES_PER_EDGE, false);
  let t = t0;
  for (let round = 0; round < BORDER_FIT_ROUNDS; round++) {
    const offs = measureBorder(g, t, places);
    if (!offs) return null;
    const from: Point[] = [], to: Point[] = [];
    offs.forEach((o, i) => {
      if (o === null) return;
      const p = places[i];
      from.push(p.at);
      to.push(applyMatrix(t, { x: p.at.x + p.across.x * o, y: p.at.y + p.across.y * o }));
    });
    const next = homographyFromPoints(from, to);
    if (!next) return null;
    t = next;
  }
  const offs = measureBorder(g, t, places);
  if (!offs) return null;
  const onEdge = (e: number) => fillGaps(offs.filter((o, i) => places[i].edge === e));
  const alongOf = (e: number) => places.filter(p => p.edge === e).map(p => p.along);
  const warp: BoxWarp = {
    along: { x: alongOf(0), y: alongOf(2) },
    top: onEdge(0), bottom: onEdge(1), left: onEdge(2), right: onEdge(3),
  };
  const cut = gbgen2PageToPhoto(t, warp);
  const held = measureBorder(g, cut, borderPlaces(BORDER_SAMPLES_PER_EDGE, true));
  if (!held) return null;
  const corners = boxCornerMisses(g, cut);
  const worstMm = Math.max(...corners, ...held.filter((o): o is number => o !== null).map(Math.abs));
  return { t, warp, worstMm };
};

/**
 * How hollow a mark is: the brightness at its centre, as a share of the way from its own ink to
 * the paper just outside it. About 1 for the hollow NW mark, about 0 for a solid one.
 */
export const hollowness = (g: Gray, c: MarkCandidate): number => {
  const r = Math.max(1, Math.min(c.width, c.height) * (GBGEN2_HOLLOW_CENTRE_MM / MARK_SIZE_MM) * 0.25);
  let centre = 0, n = 0;
  for (let dy = -r; dy <= r; dy += Math.max(0.5, r / 3)) {
    for (let dx = -r; dx <= r; dx += Math.max(0.5, r / 3)) {
      const v = sample(g, c.x + dx, c.y + dy);
      if (!Number.isNaN(v)) { centre += v; n++; }
    }
  }
  if (!n) return 0;
  centre /= n;
  // The ink: the darkest of eight points on the ring, three-eighths of the side out from the centre.
  // The paper: the brightest of eight points just outside the mark.
  const ringR = 0.375, outR = 0.85;
  let ink = Infinity, paper = -Infinity;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const ca = Math.cos(a), sa = Math.sin(a);
    const vi = sample(g, c.x + ca * c.width * ringR, c.y + sa * c.height * ringR);
    const vo = sample(g, c.x + ca * c.width * outR, c.y + sa * c.height * outR);
    if (!Number.isNaN(vi) && vi < ink) ink = vi;
    if (!Number.isNaN(vo) && vo > paper) paper = vo;
  }
  if (!Number.isFinite(ink) || !Number.isFinite(paper) || paper - ink < 20) return 0;
  return Math.max(0, Math.min(1, (centre - ink) / (paper - ink)));
};

const refuse = (status: RegistrationResult['status'], message: string, marksFound: number,
  extra: Partial<Gbgen2Registration> = {}): Gbgen2Registration => ({
  status, usable: false, qr: null, transform: null, marksFound, marksDetected: [], marksDeclined: [],
  residualMm: null, heldOutMm: null, message, template: GBGEN2_TEMPLATE_ID, layoutId: GBGEN2_LAYOUT_ID,
  boxCornerMm: null, hollowAgrees: false, ...extra,
});

export const GBGEN2_WORDING = {
  tooFewMarks: 'All four corner squares must be in the photo. Retake it with the whole sheet in frame.',
  noBox: 'This page could not be lined up. Retake the photo straight on, with the whole sheet in frame and good light.',
  hollow: 'The hollow corner square could not be found at the top left. Retake the photo with the whole sheet in frame.',
} as const;

/** Registers a GBGEN2 photograph. Never throws: every way out is a status the page can show. */
export const registerGbgen2Page = (image: Rgba): Gbgen2Registration => {
  try {
    return registerOrThrow(image);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error('registerGbgen2Page failed', err);
    return refuse('no_qr', 'This page could not be read on this device. Retake the photo, and if it keeps happening, close some other apps and try again.', 0, { failureReason: reason });
  }
};

const registerOrThrow = (image: Rgba): Gbgen2Registration => {
  const gray = toGray(image);
  const longPx = Math.max(gray.width, gray.height);
  const expectedSidePx = MARK_SIZE_MM * (ASSUMED_FILL * longPx / PAGE_H_MM);
  const found = findMarksInWindow(gray, { x0: 0, y0: 0, x1: gray.width, y1: gray.height },
    expectedSidePx, { limit: MAX_CANDIDATES });
  if (found.length < 4) return refuse('too_few_marks', GBGEN2_WORDING.tooFewMarks, found.length);
  const hollow = found.map(c => hollowness(gray, c));

  let best: { t: Matrix3; misses: number[]; worst: number; picks: number[] } | null = null;
  const n = found.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) {
    const quad = [a, b, c, d];
    // Clockwise in the image (y down): sort by angle round the centroid.
    const cx = quad.reduce((s, i) => s + found[i].x, 0) / 4, cy = quad.reduce((s, i) => s + found[i].y, 0) / 4;
    const ring = quad.slice().sort((i, j) =>
      Math.atan2(found[i].y - cy, found[i].x - cx) - Math.atan2(found[j].y - cy, found[j].x - cx));
    for (let rot = 0; rot < 4; rot++) {
      // picks[k] is the candidate at corner k, NW NE SW SE.
      const picks = [0, 0, 0, 0];
      ROUND.forEach((corner, step) => { picks[corner] = ring[(step + rot) % 4]; });
      const P = picks.map(i => found[i]);
      const dist = (i: number, j: number) => Math.hypot(P[i].x - P[j].x, P[i].y - P[j].y);
      const scales = [dist(0, 1) / SPAN_X, dist(2, 3) / SPAN_X, dist(0, 2) / SPAN_Y, dist(1, 3) / SPAN_Y];
      const lo = Math.min(...scales), hi = Math.max(...scales);
      if (!(lo > 0) || hi / lo > MAX_FORESHORTENING) continue;
      const t = homographyFromQuad(
        MARK_CENTRES_MM.map(([x, y]) => ({ x, y })), P.map(p => ({ x: p.x, y: p.y })));
      if (!t) continue;
      const misses = boxCornerMisses(gray, t);
      const worst = Math.max(...misses);
      if (!best || worst < best.worst) best = { t, misses, worst, picks };
    }
  }

  const names = ['NW', 'NE', 'SW', 'SE'];
  if (!best || !Number.isFinite(best.worst)) {
    return refuse('residual', GBGEN2_WORDING.noBox, found.length);
  }
  const hollowAgrees = hollow[best.picks[0]] >= HOLLOW_MIN && best.picks.slice(1).every(i => hollow[i] <= SOLID_MAX);
  // 2a: the marks found the page and turned it; the box, found where they put it, is what is cut.
  const border = fitToBorder(gray, best.t);
  const residual = border ? border.worstMm : Infinity;
  const base = {
    qr: null, transform: (border ? border.t : null) as Matrix3 | null, marksFound: found.length, marksDetected: names,
    marksDeclined: [] as string[], residualMm: Number.isFinite(residual) ? Math.round(residual * 1000) / 1000 : null, heldOutMm: null,
    template: GBGEN2_TEMPLATE_ID as typeof GBGEN2_TEMPLATE_ID, layoutId: GBGEN2_LAYOUT_ID as typeof GBGEN2_LAYOUT_ID, boxCornerMm: best.misses.map(m => Math.round(m * 1000) / 1000), hollowAgrees,
    boxWarp: border ? border.warp : null,
  };
  if (!border || residual > RESIDUAL_MAX_MM) {
    return { ...base, status: 'residual', usable: false, transform: null, boxWarp: null, message: GBGEN2_WORDING.noBox };
  }
  if (!hollowAgrees) {
    return { ...base, status: 'residual', usable: false, transform: null, boxWarp: null, message: GBGEN2_WORDING.hollow };
  }
  return { ...base, status: 'ok', usable: true, message: '' };
};

/** The page in mm, for callers that crop: re-exported so a GBGEN2 crop needs one import. */
export { PAGE_W_MM, PAGE_H_MM };
