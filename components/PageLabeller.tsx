import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2 } from 'lucide-react';
import { CropRef, GenericPart, PageRef } from '../types';
import {
  chosenPartIds, fieldsUrlKey, genericCropsInPageOrder, partDisplayLabel, partSubsectionTitle,
} from '../services/genericSheet';
import { GENERIC_WORDING as W } from '../services/genericWording';

/**
 * The quick way to say which part each page is: one page shown large, one tap
 * on its part, and the next page that has none is shown at once.
 *
 * It records what the list below it records, by the same rules
 * (`labelGenericPage`), and the list stays: a page with several parts, the
 * sign-off and the retake are there.
 *
 * Everything keeps its height from page to page, so the buttons stay under the
 * student's thumb.
 */
interface PageLabellerProps {
  parts: GenericPart[];
  problems?: readonly { subsections?: readonly { name?: unknown }[] }[];
  crops: Record<string, CropRef>;
  cropUrls: Record<string, string>;
  pages: PageRef[];
  onLabel: (cropKey: string, partId: string) => void;
  /**
   * GradeLoop's handwritten files (H2, E187, E194): each choice is one unit or one page group, and
   * a page takes exactly one. The buttons show the choice's own name ("1(b) and 1(c)"), and there
   * is no hint about ticking several parts.
   */
  oneChoice?: boolean;
  /**
   * The GradeLoop step screens (work order of 31 December 2026, T6): the heading and the
   * all-done line in their words (drafts, E107), and each choice's title under its name. Absent,
   * the labeller is as it was.
   */
  words?: {
    /** "Page 1 of 2: which question is on this page?" */
    heading: (page: number, of: number) => string;
    done: string;
    fieldsCaption: string;
    /** "Page 3", never "Photo" (coordinator 18:46). */
    page: (n: number) => string;
  };
  titles?: Record<string, string>;
}

/** A second tap sooner than this after a page appears was meant for the page before. */
const TOO_SOON_MS = 300;

const NAV = 'min-h-[44px] px-4 rounded-lg text-sm font-medium flex items-center gap-2 border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40';

const PageLabeller: React.FC<PageLabellerProps> = ({ parts, problems, crops, cropUrls, pages, onLabel, oneChoice = false, words, titles }) => {
  const [at, setAt] = useState<string | null>(null);
  const ordered = genericCropsInPageOrder(crops, pages);
  const isOpen = (c: CropRef): boolean => chosenPartIds(c, parts).length === 0;
  // The page the student went to; otherwise the first one with no part.
  const current = ordered.find(c => c.regionId === at) ?? ordered.find(isOpen) ?? null;
  const index = current ? ordered.indexOf(current) : ordered.length;
  const key = current?.regionId ?? null;
  const url = key ? cropUrls[key] : undefined;

  // When this page's picture appeared; null until it has. A tap before then
  // would label a page the student has not seen.
  const seenAt = useRef<number | null>(null);
  const seenKey = useRef<string | null>(null);
  if (seenKey.current !== key) { seenKey.current = key; seenAt.current = null; }
  const appeared = (): void => { seenAt.current = performance.now(); };

  // The next picture is read ahead, so it is there at once.
  const nextUrl = cropUrls[ordered[index + 1]?.regionId ?? ''];
  useEffect(() => { if (nextUrl) new Image().src = nextUrl; }, [nextUrl]);

  if (ordered.length === 0) return null;

  const choose = (partId: string): void => {
    if (!key) return;
    // A page whose picture this browser no longer has can still be labelled.
    if (url && (seenAt.current === null || performance.now() - seenAt.current < TOO_SOON_MS)) return;
    onLabel(key, partId);
    const next = ordered.slice(index + 1).find(isOpen) ?? ordered.slice(0, index).find(isOpen);
    setAt(next?.regionId ?? null);
  };

  const ticked = current ? chosenPartIds(current, parts) : [];
  // The page's place among the pages added, as the uploader, Check and the stops number it.
  const pageNo = current ? pages.findIndex(p => p.id === current.fromPage) + 1 : 0;
  const heading = words ? words.heading(pageNo, pages.length) : W.labelOnePage;
  const fieldsUrl = key ? cropUrls[fieldsUrlKey(key)] : undefined;

  return (
    <section className="bg-white rounded-xl shadow-sm border border-gray-200 mb-8 p-4 sm:p-6" data-page-labeller>
      {current && key ? (
        <>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-800" data-labeller-position={words ? pageNo : undefined}>{heading}</h2>
            {!words && (
              <span className="text-sm text-gray-600 whitespace-nowrap" data-labeller-position>
                {`${index + 1} / ${ordered.length}`}
              </span>
            )}
          </div>

          <p className="mt-2 text-xs text-gray-600">{words ? words.fieldsCaption : W.fieldsCaption}</p>
          <div className="w-full rounded border border-gray-200 bg-white overflow-hidden" style={{ aspectRatio: '141 / 15.5' }}>
            {fieldsUrl && <img key={fieldsUrl} src={fieldsUrl} alt={words ? words.fieldsCaption : W.fieldsCaption} className="w-full h-full object-contain" />}
          </div>

          <div className="mt-2 h-[36svh] sm:h-[42svh] rounded-lg border border-gray-200 bg-gray-50 flex items-center justify-center overflow-hidden">
            {url && (
              <img
                key={url} src={url} onLoad={appeared} onError={appeared}
                alt={words ? words.page(pageNo) : W.photoHeading(index + 1)}
                className="max-w-full max-h-full object-contain bg-white"
              />
            )}
          </div>

          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={heading}>
            {parts.map(p => {
              const on = ticked.includes(p.part_id);
              const title = partSubsectionTitle(p, problems);
              return (
                <button
                  key={p.part_id} type="button" data-part={p.part_id}
                  onClick={() => choose(p.part_id)}
                  aria-pressed={on} aria-label={partDisplayLabel(p, problems)} title={partDisplayLabel(p, problems)}
                  className={`min-w-[52px] max-w-[11rem] min-h-[44px] px-2 sm:px-3 py-1 rounded-lg border text-base font-semibold ${
                    on ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-400 text-gray-900 hover:bg-blue-50'
                  }`}
                >
                  {oneChoice ? p.label : p.part_id}
                  {titles?.[p.part_id] && <span className="block truncate text-xs font-normal">{titles[p.part_id]}</span>}
                  {!oneChoice && title && <span className="hidden sm:block truncate text-xs font-normal">{title}</span>}
                </button>
              );
            })}
          </div>
          {!oneChoice && <p className="mt-2 text-xs text-gray-600">{W.labelSeveralParts}</p>}
        </>
      ) : (
        <p className="flex items-center gap-2 font-medium text-green-800" role="status" data-labeller-done>
          <CheckCircle2 className="w-5 h-5 flex-shrink-0" />{words ? words.done : W.labelAllDone}
        </p>
      )}

      <div className="mt-3 flex justify-between gap-2">
        <button type="button" disabled={index === 0} onClick={() => setAt(ordered[index - 1].regionId)} className={NAV}>
          <ArrowLeft className="w-4 h-4" />{W.labelPrevious}
        </button>
        {current && (
          <button type="button" disabled={index === ordered.length - 1} onClick={() => setAt(ordered[index + 1].regionId)} className={NAV}>
            {W.labelNext}<ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </section>
  );
};

export default PageLabeller;
