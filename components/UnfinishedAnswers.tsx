import React, { useEffect, useRef } from 'react';
import { UNFINISHED_WORDING as W } from '../services/unfinished';

/**
 * Download was pressed with answers empty or short. Lists them, and lets the
 * student choose.
 *
 * GUARD DIRECTION (standing rule): **constructive**, so it must not refuse. It
 * is in the page and not a browser dialog, which could be suppressed and answer
 * for the student, and "Download anyway" is always there.
 *
 * The list takes the focus, so neither button is one keystroke away. Escape
 * goes back and never downloads.
 */
interface UnfinishedAnswersProps {
  lines: string[];
  onGoBack: () => void;
  onDownloadAnyway: () => void;
}

const UnfinishedAnswers: React.FC<UnfinishedAnswersProps> = ({ lines, onGoBack, onDownloadAnyway }) => {
  const listRef = useRef<HTMLUListElement>(null);
  const back = useRef(onGoBack);
  back.current = onGoBack;
  useEffect(() => { listRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') back.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unfinished-answers"
      data-unfinished-answers
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col">
        <ul
          ref={listRef}
          tabIndex={-1}
          id="unfinished-answers"
          className="flex-1 overflow-y-auto px-6 py-6 space-y-2 text-base font-medium text-slate-900 outline-none"
        >
          {lines.map((line, i) => <li key={i}>{line}</li>)}
        </ul>
        <div className="px-6 py-4 border-t border-gray-200 bg-slate-50 rounded-b-2xl flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={onGoBack}
            className="flex-1 min-h-[44px] px-4 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-lg font-medium text-sm transition-colors"
          >
            {W.goBack}
          </button>
          <button
            type="button"
            onClick={onDownloadAnyway}
            className="flex-1 min-h-[44px] px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg font-medium text-sm transition-colors"
          >
            {W.downloadAnyway}
          </button>
        </div>
      </div>
    </div>
  );
};

export default UnfinishedAnswers;
