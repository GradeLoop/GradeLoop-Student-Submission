import React, { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';

/**
 * One panel for the GradeLoop questions and refusals: an answer over its
 * limit, a load that would replace answers, a backup from another assignment.
 *
 * In the page, never a browser dialog: a suppressed dialog shows nothing and
 * answers for the student. The heading takes the focus, so no button is one
 * keystroke away, and Escape does what the safe button does.
 *
 * It holds no words of its own; the caller passes them.
 */
interface GradeLoopPanelProps {
  heading: string;
  /** Left out when the heading says it all ("Remove page 3?"). */
  body?: string;
  items?: string[];
  /** The way back. Changes nothing. */
  safe: { label: string; onClick: () => void };
  /** The other choice, when there is one. */
  other?: { label: string; onClick: () => void };
}

const GradeLoopPanel: React.FC<GradeLoopPanelProps> = ({ heading, body, items = [], safe, other }) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const onSafe = useRef(safe.onClick);
  onSafe.current = safe.onClick;
  useEffect(() => { headingRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onSafe.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gradeloop-panel-heading"
      data-gradeloop-panel
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-full flex flex-col">
        <div className="px-6 pt-6 pb-4 overflow-y-auto">
          <h2
            ref={headingRef}
            tabIndex={-1}
            id="gradeloop-panel-heading"
            className="text-lg font-bold text-slate-900 flex items-center gap-2 outline-none"
          >
            <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0" aria-hidden="true" />
            {heading}
          </h2>
          {body && <p className="mt-2 text-sm text-gray-700">{body}</p>}
          {items.length > 0 && (
            <ul className="mt-3 list-disc pl-5 text-sm text-gray-900 space-y-1">
              {items.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
          )}
        </div>
        <div className="px-6 py-4 border-t border-gray-200 bg-slate-50 rounded-b-2xl flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={safe.onClick}
            className="flex-1 px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-medium text-sm transition-colors"
          >
            {safe.label}
          </button>
          {other && (
            <button
              type="button"
              onClick={other.onClick}
              className="flex-1 px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg font-medium text-sm transition-colors"
              data-panel-other
            >
              {other.label}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default GradeLoopPanel;
