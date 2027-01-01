import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw } from 'lucide-react';
import { SELF_CHECK_WORDING as W, SelfCheckResult, selfCheckHeading } from '../services/selfCheck';

/**
 * The app's own reading of the file it has just built (Phase 1.6): complete,
 * with the answers PDF's page count, or what is wrong. In the page, never a
 * browser dialog. **It informs and never blocks**: the file has been saved
 * either way, and the relay stays the gatekeeper. See `services/selfCheck.ts`.
 */
/**
 * What the download alert said until 31 December 2026 (work order T3): the file's name, the lines
 * in view, and the rest behind "More". In the page, so no browser can suppress it.
 */
export interface DownloadDone {
  fileName: string;
  /** GradeLoop files: the heading, naming the file; shown when the file reads back complete. */
  heading?: string;
  lines: string[];
  more: string[];
}

interface SelfCheckPanelProps {
  /** The reading of the file; null when it could not be made (the file was saved either way). */
  result: SelfCheckResult | null;
  download?: DownloadDone | null;
  /** A GradeLoop file: the incomplete line names the button as shown, "Download". */
  gradeLoop?: boolean;
  onClose: () => void;
}

/** DRAFT (E107): the heading when the file was saved and could not be read back. The alert's own first line. */
export const DOWNLOAD_DONE_HEADING = 'Your submission file is saved.';

/** The done panel on a GradeLoop file: the coordinator's E107 words, 31 December 2026, 18:46. */
export const DOWNLOAD_DONE_WORDING = {
  saved: (fileName: string): string => `Your submission file is saved: ${fileName}.`,
  hasPages: (n: number): string => `It has your ${n} ${n === 1 ? 'page' : 'pages'}.`,
  handIn: 'Hand it in where your instructor asked. Do not open or rename it.',
  where: 'It is in Downloads. On a phone, open Files, then Downloads.',
} as const;

const SelfCheckPanel: React.FC<SelfCheckPanelProps> = ({ result, download = null, gradeLoop = false, onClose }) => {
  const [more, setMore] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { headingRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // A GradeLoop file names itself in the heading, unless it did not read back complete.
  const heading = download?.heading && (!result || result.ok) ? download.heading
    : result ? selfCheckHeading(result, gradeLoop) : DOWNLOAD_DONE_HEADING;
  const ok = result ? result.ok : true;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="self-check-heading"
      data-self-check={result ? (result.ok ? 'complete' : 'incomplete') : 'unread'}
      data-download-done={download ? download.fileName : undefined}
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg">
        <div className="px-6 pt-6 pb-4">
          <h2
            ref={headingRef}
            tabIndex={-1}
            id="self-check-heading"
            className="text-lg font-bold text-slate-900 flex items-center gap-2 outline-none"
          >
            {ok
              ? <CheckCircle2 className="w-5 h-5 text-green-600 flex-shrink-0" />
              : <RefreshCw className="w-5 h-5 text-blue-600 flex-shrink-0" />}
            {/* A GradeLoop heading names the file, a long word with no spaces: it wraps inside the
                panel and stays readable on a 390-pixel phone (coordinator 1 Jan 2027, 09:20). */}
            {gradeLoop
              ? <span data-self-check-title style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{heading}</span>
              : heading}
          </h2>
          {result && !result.ok && (
            // Which part is missing is not shown: minimum wording (ruling, 11 Nov
            // 15:05). It stays in `result.problems` and on the element for anyone
            // inspecting the page.
            <p className="mt-2 text-sm text-gray-700" data-self-check-problems={result.problems.join(' | ')}>
              {W.incompleteAdvice}
            </p>
          )}
          {download && (
            <div className="mt-3 text-sm text-gray-700 space-y-1" data-download-words>
              {!download.heading && <p className="font-mono text-xs break-all">{download.fileName}</p>}
              {download.lines.map(l => <p key={l}>{l}</p>)}
              {more
                ? download.more.map(l => <p key={l} className="text-gray-600">{l}</p>)
                : (
                  <button type="button" onClick={() => setMore(true)} className="text-blue-700 underline text-sm">
                    More
                  </button>
                )}
            </div>
          )}
        </div>
        <div className="px-6 py-4 border-t border-gray-200 bg-slate-50 rounded-b-2xl flex">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg font-medium text-sm transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default SelfCheckPanel;
