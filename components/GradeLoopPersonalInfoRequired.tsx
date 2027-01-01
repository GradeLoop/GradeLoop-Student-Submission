import React, { useEffect, useRef } from 'react';
import { ArrowDown, ShieldCheck } from 'lucide-react';

/**
 * The personal-information refusal on a GradeLoop file: pi-1's panel (`PersonalInfoRequired.tsx`)
 * with the one sentence that says where the box is, and the button, in the words André Knoesen
 * ruled on 1 January 2027, 07:42 (coordinator `0744`, E107). On a GradeLoop file the box is on
 * step 4, beside the Download button, not below the answers. The rest of pi-1's text is unchanged.
 * The Assignment Maker path keeps `PersonalInfoRequired.tsx`, byte for byte (freeze).
 *
 * Built the same way as pi-1's panel: in the page, never a browser dialog; it says why nothing was
 * downloaded; its main button takes the student to the checkbox and puts the focus on it. Nothing
 * is lost by closing it.
 */

/** The ruled words (E107). */
export const GRADELOOP_PERSONAL_INFO_REQUIRED_WORDING = {
  heading: 'One check before you download',
  body: 'Nothing was downloaded yet. Next to the Download button there is a checkbox. Tick it only if '
    + 'none of your answers shows your name, student ID or email. Tick it, then press Download again.',
  go: 'Take me to the checkbox',
  close: 'Close',
} as const;

const W = GRADELOOP_PERSONAL_INFO_REQUIRED_WORDING;

interface GradeLoopPersonalInfoRequiredProps {
  /** Close this, bring the checkbox into view and focus it. */
  onGoToConfirmation: () => void;
  /** Close this. Nothing is downloaded and nothing is discarded. */
  onClose: () => void;
}

const GradeLoopPersonalInfoRequired: React.FC<GradeLoopPersonalInfoRequiredProps> = ({ onGoToConfirmation, onClose }) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { headingRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="personal-info-required-heading"
      data-gradeloop-personal-info-required
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg">
        <div className="px-6 pt-6 pb-4">
          <h2
            ref={headingRef}
            tabIndex={-1}
            id="personal-info-required-heading"
            className="text-lg font-bold text-slate-900 flex items-center gap-2 outline-none"
          >
            <ShieldCheck className="w-5 h-5 text-blue-600 flex-shrink-0" />
            {W.heading}
          </h2>
          <p className="mt-2 text-sm text-gray-700">{W.body}</p>
        </div>
        <div className="px-6 py-4 border-t border-gray-200 bg-slate-50 rounded-b-2xl flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={onGoToConfirmation}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-medium text-sm transition-colors"
          >
            <ArrowDown className="w-4 h-4" />
            {W.go}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg font-medium text-sm transition-colors"
          >
            {W.close}
          </button>
        </div>
      </div>
    </div>
  );
};

export default GradeLoopPersonalInfoRequired;
