import React, { useEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Download, Flag, RefreshCw, Save } from 'lucide-react';
import type { CropRef, PageRef, StudentReview } from '../types';
import type { IngestedPage } from '../imageIngest';
import type { GradeLoopAssignment } from '../services/gradeloopPackage';
import { unitsOfChoice } from '../services/gradeloopHandwritten';
import {
  STEPS_WORDING as W, autoLabels, handwrittenAllowance, hasHandwritten, hasTyped, labelledPages, pdfLimit, typedAnswers, unitsToHandIn,
} from '../services/gradeloopSteps';
import type { SubmissionData } from '../types';
import { LatexContent } from './KatexRenderer';
import PageUploader from './PageUploader';
import PageLabeller from './PageLabeller';
import PersonalInfoConfirmation from './PersonalInfoConfirmation';

/**
 * The GradeLoop step-by-step screens (work order of 31 December 2026, T6 and T7; the
 * coordinator's scope change of 13:48: every GradeLoop file, typed and handwritten alike, one
 * shell; bare bones, 13:50).
 *
 *   1. Your assignment: what to hand in, from the file.
 *   2. Answer: the typed questions (as rendered today, passed in), and for handwritten units the
 *      pages with a running count and "which question is on this page", one tap each (E187, E194).
 *      A file with one handwritten choice labels its pages without asking (T7).
 *   3. Check: everything about to be handed in, one "All looks right"; flag, retake or change the
 *      question on any page.
 *   4. Download: the personal-information box beside the Download button.
 *
 * It holds no work of its own: every change goes through App's handlers, which are the ones the
 * old screens called, so saving, the checks and the Submission File are unchanged. Every step's
 * content stays mounted and is hidden when not shown, so nothing typed or picked is lost by moving
 * between steps. The Fall Assignment Maker path never reaches this component.
 */
export interface GradeLoopStepsProps {
  assignment: GradeLoopAssignment;
  step: number;
  onStep: (step: number) => void;
  submissionData: SubmissionData;
  /** The typed and image questions, rendered by App exactly as before (ProblemRenderer). */
  questions: React.ReactNode;
  /** Anything App shows above the questions on the Answer step (the in-app browser notice). */
  answerNotice?: React.ReactNode;
  pages: PageRef[];
  pageUrls: Record<string, string>;
  crops: Record<string, CropRef>;
  cropUrls: Record<string, string>;
  onAddPage: (page: IngestedPage) => Promise<void>;
  onReplacePage: (id: string, page: IngestedPage) => Promise<void>;
  onRemovePage: (id: string) => void;
  onMovePage: (id: string, delta: number) => void;
  onRotatePage: (id: string) => Promise<void>;
  /** E236: keep a page the app could not read. */
  onKeepPage?: (id: string) => void;
  onLabel: (cropKey: string, partId: string) => void;
  onReview: (cropKey: string, review: StudentReview) => void;
  onRetakePage: (pageId: string, file: File) => Promise<void>;
  busy: string | null;
  personalInfo: { confirmed: boolean; stale: boolean; onChange: (checked: boolean) => void };
  onDownload: () => void;
  onSaveBackup: () => void;
}

const BTN = 'min-h-[44px] px-4 rounded-lg text-sm font-medium flex items-center justify-center gap-2';
const PRIMARY = `${BTN} bg-blue-600 hover:bg-blue-500 text-white font-bold`;
const SECONDARY = `${BTN} border border-gray-300 bg-white text-gray-800 hover:bg-gray-50 disabled:opacity-40`;

const GradeLoopSteps: React.FC<GradeLoopStepsProps> = (props) => {
  const { assignment: a, step, onStep } = props;
  const units = unitsToHandIn(a);
  const handwritten = hasHandwritten(a);
  const typed = hasTyped(a);
  const { choices, total } = handwrittenAllowance(a);
  const pagesNow = handwritten ? labelledPages(props.crops, props.pages, choices) : [];
  // Each choice's title under its label, and "full" once it has its maximum (clarity review, 2;
  // coordinator 18:46: the buttons carry the question's label and title).
  const titles = Object.fromEntries(choices.map(c => {
    const unit = units.find(u => u.id === c.part_id) ?? units.find(u => unitsOfChoice(a, c.part_id)[0]?.id === u.id);
    const max = unitsOfChoice(a, c.part_id)[0]?.max_pages ?? 1;
    const have = pagesNow.filter(p => p.choice?.part_id === c.part_id).length;
    const title = unit?.title ?? '';
    return [c.part_id, have >= max ? (title ? `${title}, ${W.full}` : W.full) : title];
  }));
  // Pages the app could read: a page refused by the photo check stays in the file (spec 3.2) but
  // is not counted here (coordinator, after the review's finding 6).
  const readable = pagesNow.length;

  // After pages are added, the labeller is brought into view (clarity review, finding 5).
  const labellerRef = useRef<HTMLDivElement>(null);
  const seen = useRef(readable);
  useEffect(() => {
    const grew = readable > seen.current;
    seen.current = readable;
    if (!grew || step !== 2 || choices.length < 2) return;
    const t = setTimeout(() => labellerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 400);
    return () => clearTimeout(t);
  }, [readable, step, choices.length]);

  // T7: one handwritten choice, so every page is that choice; nothing to ask.
  const pending = handwritten ? autoLabels(props.crops, props.pages, choices) : [];
  const pendingKey = pending.map(p => p.key).join('|');
  useEffect(() => {
    for (const p of pending) props.onLabel(p.key, p.partId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey]);

  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { top.current?.scrollIntoView({ block: 'start' }); }, [step]);

  const allLooksRight = (): void => {
    for (const p of pagesNow) {
      if (p.crop.review !== 'flagged' && p.crop.review !== 'signed_off') props.onReview(p.crop.regionId, 'signed_off');
    }
    onStep(4);
  };

  const show = (n: number): string => (step === n ? '' : 'hidden');
  const nav = (n: number) => (
    <div className="mt-6 flex justify-between gap-2">
      {n > 1
        ? <button type="button" className={SECONDARY} onClick={() => onStep(n - 1)} data-step-back><ArrowLeft className="w-4 h-4" />{W.back}</button>
        : <span />}
      {n === 1 && <button type="button" className={PRIMARY} onClick={() => onStep(2)} data-step-next>{W.next}<ArrowRight className="w-4 h-4" /></button>}
      {n === 2 && <button type="button" className={PRIMARY} onClick={() => onStep(3)} data-step-next>{W.next}<ArrowRight className="w-4 h-4" /></button>}
      {n === 3 && <button type="button" className={PRIMARY} onClick={allLooksRight} data-all-looks-right><CheckCircle2 className="w-4 h-4" />{W.allLooksRight}</button>}
    </div>
  );

  return (
    <div ref={top} className="scroll-mt-4" data-gradeloop-steps data-step={step}>
      {/* The step bar: the app's name, the assignment, and the four steps. */}
      <div className="mb-6">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-blue-800 uppercase tracking-wide">{W.appName}</div>
          <button type="button" onClick={props.onSaveBackup} className="min-h-[36px] px-3 rounded-lg border border-gray-300 bg-white text-xs font-medium text-gray-800 flex items-center gap-1">
            <Save className="w-3.5 h-3.5" />{W.saveBackup}
          </button>
        </div>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">{a.courseCode} {a.title}</h1>
        <ol className="mt-3 grid grid-cols-4 gap-1" aria-label={W.appName}>
          {W.steps.map((label, i) => (
            <li key={label}>
              <button
                type="button"
                onClick={() => onStep(i + 1)}
                aria-current={step === i + 1 ? 'step' : undefined}
                data-step-tab={i + 1}
                className={`w-full min-h-[44px] rounded-lg px-1 text-xs sm:text-sm font-medium border ${
                  step === i + 1 ? 'bg-blue-600 border-blue-600 text-white'
                    : step > i + 1 ? 'bg-green-50 border-green-300 text-green-900' : 'bg-white border-gray-300 text-gray-700'
                }`}
              >
                {i + 1}. {label}
              </button>
            </li>
          ))}
        </ol>
      </div>

      {/* 1. Your assignment */}
      <section className={show(1)} data-step-panel={1}>
        <h2 className="text-lg font-bold text-slate-800 mb-2">{W.steps[0]}</h2>
        {handwritten && <p className="text-sm text-gray-800 mb-2" data-pages-allowed>{W.pagesAllowed(total)}</p>}
        {handwritten && (
          // The blank answer page, shipped with the app: no outside address (clarity review, 13).
          <p className="text-sm mb-2">
            <a href="answer-page/GradeLoop_answer_page_GBGEN2.pdf" target="_blank" rel="noopener" className="text-blue-700 underline" data-print-answer-page>
              {W.printAnswerPage}
            </a>
          </p>
        )}
        <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white" data-units>
          {units.map(u => (
            <li key={u.id} className="px-3 py-2 flex flex-wrap items-baseline justify-between gap-x-3" data-unit={u.id}>
              <span className="font-semibold text-gray-900">{u.name}</span>
              <span className="text-sm text-gray-600">{W.unitLine(u)}</span>
            </li>
          ))}
        </ul>
        {a.preamble && (
          <details className="mt-3 text-sm text-gray-800">
            <summary className="cursor-pointer text-blue-700 underline">{W.instructions}</summary>
            <div className="mt-2"><LatexContent content={a.preamble} /></div>
          </details>
        )}
        {nav(1)}
      </section>

      {/* 2. Answer */}
      <section className={show(2)} data-step-panel={2}>
        <h2 className="text-lg font-bold text-slate-800 mb-2">{W.steps[1]}</h2>
        {handwritten && (
          <>
            <p
              className={`text-sm mb-2 ${readable > total ? 'text-amber-900 font-semibold' : 'text-gray-800'}`}
              role="status" data-page-count={readable} data-page-total={total}
            >
              {W.pageCount(readable, total)}{readable > total ? ` ${W.overCount}` : ''}
            </p>
            <PageUploader
              pages={props.pages}
              pageUrls={props.pageUrls}
              onAddPage={props.onAddPage}
              onReplacePage={props.onReplacePage}
              onRemovePage={props.onRemovePage}
              onMovePage={props.onMovePage}
              onRotatePage={props.onRotatePage}
              onKeepPage={props.onKeepPage}
              pdfMaxPages={pdfLimit(total)}
              genericSheet
              acceptGbgen2
              compact
            />
            <div ref={labellerRef} className="scroll-mt-4" />
            {choices.length > 1 && (
              <PageLabeller
                parts={choices}
                problems={a.problems}
                crops={props.crops}
                cropUrls={props.cropUrls}
                pages={props.pages}
                onLabel={props.onLabel}
                oneChoice
                words={{ heading: W.whichQuestionOn, done: W.everyPageLabelled, fieldsCaption: W.youWrote, page: W.pageN }}
                titles={titles}
              />
            )}
          </>
        )}
        {typed && (
          <>
            {props.answerNotice}
            <div>{props.questions}</div>
          </>
        )}
        {nav(2)}
      </section>

      {/* 3. Check */}
      <section className={show(3)} data-step-panel={3}>
        <h2 className="text-lg font-bold text-slate-800 mb-1">{W.steps[2]}</h2>
        <p className="text-sm text-gray-700 mb-3">{W.check}</p>

        {typed && (
          <ul className="mb-4 divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white" data-check-typed>
            {typedAnswers(a, props.submissionData).map(u => (
              <li key={u.id} className="px-3 py-2" data-check-unit={u.id} data-empty={u.empty ? 'true' : 'false'}>
                <div className="font-semibold text-gray-900">{u.name}</div>
                {u.empty && <div className="text-sm text-amber-800">{W.noAnswer}</div>}
                {u.text && <div className="text-sm text-gray-800 whitespace-pre-wrap break-words line-clamp-4">{u.text}</div>}
                {u.images.length > 0 && (
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {u.images.filter(src => /^(data:image|blob:)/.test(src)).map((src, i) => (
                      <img key={i} src={src} alt="" className="h-16 w-16 object-cover rounded border border-gray-200" />
                    ))}
                    <span className="text-xs text-gray-600">{W.images(u.images.length)}</span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {handwritten && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3" data-check-pages>
            {pagesNow.length === 0 && <p className="text-sm text-amber-800 col-span-full">{W.noPage}</p>}
            {pagesNow.map(p => {
              const key = p.crop.regionId;
              const flagged = p.crop.review === 'flagged';
              return (
                <div key={key} className={`rounded-lg border bg-white p-2 ${flagged ? 'border-amber-400' : 'border-gray-200'}`} data-check-page={p.page}>
                  <div className="aspect-[3/4] bg-gray-50 rounded overflow-hidden flex items-center justify-center">
                    {props.cropUrls[key] && <img src={props.cropUrls[key]} alt={W.pageN(p.page)} className="max-w-full max-h-full object-contain" />}
                  </div>
                  <div className="mt-1 text-xs text-gray-600">{W.pageN(p.page)}</div>
                  {choices.length > 1 ? (
                    <select
                      value={p.choice?.part_id ?? ''}
                      onChange={(e) => { if (e.target.value) props.onLabel(key, e.target.value); }}
                      className={`mt-1 w-full min-h-[40px] rounded border px-1 text-sm font-semibold ${p.choice ? 'border-gray-300' : 'border-red-500 text-red-800'}`}
                      aria-label={W.whichQuestionOn(p.page, props.pages.length)}
                      data-check-label
                    >
                      {!p.choice && <option value="">?</option>}
                      {choices.map(c => <option key={c.part_id} value={c.part_id}>{c.label}</option>)}
                    </select>
                  ) : (
                    <div className="mt-1 text-sm font-semibold text-gray-900">{p.choice?.label ?? '?'}</div>
                  )}
                  <div className="mt-1 grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => props.onReview(key, flagged ? 'not_reviewed' : 'flagged')}
                      aria-pressed={flagged}
                      className={`min-h-[40px] rounded border text-xs font-medium flex items-center justify-center gap-1 ${flagged ? 'bg-amber-100 border-amber-400 text-amber-900' : 'bg-white border-gray-300 text-gray-700'}`}
                    >
                      <Flag className="w-3 h-3" />{flagged ? W.flagged : W.flag}
                    </button>
                    <label className="min-h-[40px] rounded border border-gray-300 bg-white text-xs font-medium text-gray-700 flex items-center justify-center gap-1 cursor-pointer">
                      <RefreshCw className={`w-3 h-3 ${props.busy === `page-${p.crop.fromPage}` ? 'animate-spin' : ''}`} />{W.retake}
                      <input
                        type="file" accept="image/*,.heic,.heif" className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file && p.crop.fromPage) void props.onRetakePage(p.crop.fromPage, file);
                        }}
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {nav(3)}
      </section>

      {/* 4. Download: the personal-information box beside the Download button. */}
      <section className={show(4)} data-step-panel={4}>
        <h2 className="text-lg font-bold text-slate-800 mb-2">{W.steps[3]}</h2>
        <PersonalInfoConfirmation
          confirmed={props.personalInfo.confirmed}
          stale={props.personalInfo.stale}
          onChange={props.personalInfo.onChange}
        />
        <div className="-mt-6 flex flex-wrap gap-2">
          <button type="button" className={PRIMARY} onClick={props.onDownload} data-step-download>
            <Download className="w-5 h-5" />{W.download}
          </button>
        </div>
        <div className="mt-6">
          <button type="button" className={SECONDARY} onClick={() => onStep(3)} data-step-back><ArrowLeft className="w-4 h-4" />{W.back}</button>
        </div>
      </section>
    </div>
  );
};

export default GradeLoopSteps;
