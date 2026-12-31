import React from 'react';
import { ShieldCheck } from 'lucide-react';

/** DRAFTS (E107): the welcome notice's words, for the coordinator to replace (T5). */
export const WELCOME_WORDING = {
  heading: 'GradeLoop Student Submission',
  sentences: [
    'Your work stays on this device until you hand in the file.',
    'If you stop part way, save a backup.',
    'Do not clear your browser while you work.',
  ],
  more: 'More',
  button: 'Start',
} as const;

interface PrivacyNoticeProps {
  onAccept: () => void;
}

export const PrivacyNotice: React.FC<PrivacyNoticeProps> = ({ onAccept }) => {
  // T5 (work order of 31 December 2026; bare bones, André Knoesen 13:50): three short sentences
  // and one button; everything else behind "More". The three sentences, the heading and the button
  // are DRAFTS for the coordinator (E107). What was on the notice before is under "More",
  // unchanged in substance.
  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-2xl max-w-lg w-full max-h-[95vh] overflow-y-auto" data-welcome-notice>
        <div className="p-6 space-y-3">
          <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-academic-800 flex-shrink-0" />
            {WELCOME_WORDING.heading}
          </h2>
          <ul className="text-gray-800 space-y-2" data-welcome-sentences>
            {WELCOME_WORDING.sentences.map(line => <li key={line}>{line}</li>)}
          </ul>
          <details className="text-sm text-gray-600">
            <summary className="cursor-pointer text-blue-700 underline">{WELCOME_WORDING.more}</summary>
            <div className="mt-3 space-y-3">
              <div>
                <h3 className="font-bold text-gray-900 mb-1">Your data stays with you</h3>
                <p>
                  This application runs entirely in your browser. No student data, answers, images, or files are ever sent to a server.
                  Your work never leaves your device until you download your submission package and hand it in as your
                  instructor has told you to.
                </p>
                <p className="mt-2">
                  Your work is automatically saved to your browser's "Local Storage". Please do not clear your
                  browser cache while working on an assignment. Use "Save Backup" often to export your work.
                </p>
              </div>
              <ul className="space-y-1 list-disc list-inside">
                <li>Use the same browser and device for consistent access to your data</li>
                <li>Avoid using private/incognito mode as it may clear your data when closed</li>
                <li>Download your submission package and submit it as your instructor has told you to, before the deadline</li>
              </ul>
              <div>
                <h3 className="font-bold text-gray-900 mb-1">Disclaimer</h3>
                <p>
                  This software is provided "as is", without warranty of any kind, express or implied,
                  including but not limited to the warranties of merchantability, fitness for a particular
                  purpose and noninfringement. Copyright © 2026 The Regents of the University of
                  California. This application is made available under the MIT License.
                </p>
              </div>
              <p className="text-xs">Provided free of charge by UC Davis</p>
            </div>
          </details>
        </div>
        <div className="p-4 bg-gray-50 border-t border-gray-200 rounded-b-lg">
          <button
            onClick={onAccept}
            className="w-full bg-academic-800 text-white py-3 px-6 rounded-md font-medium hover:bg-academic-900 transition-colors shadow-sm"
          >
            {WELCOME_WORDING.button}
          </button>
        </div>
      </div>
    </div>
  );
};
