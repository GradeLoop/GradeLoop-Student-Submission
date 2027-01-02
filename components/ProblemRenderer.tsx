import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Problem, Subsection, SubmissionData, SubmissionType } from '../types';
import SubmissionWidget, { type AnswerUpdate, type ImagesAdded } from './SubmissionWidget';
import { maxCharactersOf } from '../services/gradeloopPackage';
import { plural } from '../services/plural';
import { LatexContent } from './KatexRenderer';
import { STEPS_WORDING, type OnPaperState } from '../services/gradeloopSteps';

interface ProblemRendererProps {
  problem: Problem;
  problemIndex: number;
  submissionData: SubmissionData;
  onSubmissionChange: (id: string, data: SubmissionData['key']) => void;
  /** The generic answer page, where the student says which part each page is. */
  genericSheet?: boolean;
  /** A GradeLoop package: its own names are shown as they are, and its limits apply. */
  gradeLoop?: boolean;
  /** GradeLoop only: changes one answer from what it is at that moment. */
  onAnswerUpdate?: AnswerUpdate;
  /** GradeLoop only: told of every image still being prepared. */
  onImagePending?: (work: Promise<ImagesAdded>) => void;
  /**
   * GradeLoop only: each handwritten unit's page state, by unit id (`onPaperStates`, the list
   * step 3 shows). A unit not in it has no page yet. E107, coordinator 1 Jan 2027, 21:08.
   */
  onPaper?: Record<string, OnPaperState>;
}

const AI_GRADED_STRINGS = new Set([
  'AI Graded: Binary',
  'AI Graded: Short',
  'AI Graded: Medium',
  'AI Graded: Long',
  SubmissionType.AI_GRADED_BINARY,
  SubmissionType.AI_GRADED_SHORT,
  SubmissionType.AI_GRADED_MEDIUM,
  SubmissionType.AI_GRADED_LONG,
]);

// Handwritten parts are answered on paper — the page pool holds the answer, so
// no per-part input widget is rendered for them.
const isHandwritten = (submissionType: SubmissionType | string): boolean =>
  submissionType === SubmissionType.HANDWRITTEN || submissionType === 'Handwritten';

// Convert submissionType to widget type string
const getWidgetType = (submissionType: SubmissionType | string): string => {
  switch (submissionType) {
    case SubmissionType.TEXT:
    case 'Text':
      return 'Answer as text';
    case SubmissionType.IMAGE:
    case 'Image':
      return 'Answer as image';
    case SubmissionType.TEXT_AND_IMAGE:
    case 'Text and Image':
      return 'Text and Image';
    default:
      if (AI_GRADED_STRINGS.has(submissionType)) return submissionType as string;
      return 'Answer as text';
  }
};

// Combine name and description for display
const getStatement = (name: string, description: string): string => {
  if (name && description) {
    return `${name}\n\n${description}`;
  }
  return name || description || '';
};

// Calculate total points for a problem from its subsections
const calculateProblemPoints = (subsections: Subsection[]): number => {
  return subsections.reduce((sum, sub) => sum + sub.points, 0);
};

const ProblemRenderer: React.FC<ProblemRendererProps> = ({ problem, problemIndex, submissionData, onSubmissionChange, genericSheet = false, gradeLoop = false, onAnswerUpdate, onImagePending, onPaper }) => {
  const problemId = `p${problemIndex}`;
  const problemPoints = calculateProblemPoints(problem.subsections);
  const problemStatement = getStatement(problem.name, problem.description);

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden mb-8 transition-all hover:shadow-md">
      {/* Problem Header */}
      <div className="bg-slate-50 px-6 py-4 border-b border-gray-200 flex justify-between items-center">
        <h2 className="text-lg font-bold text-slate-800">
          {gradeLoop ? problem.name : <>Problem {problemIndex + 1}{problem.name ? `: ${problem.name}` : ''}</>}
        </h2>
        <span className="bg-blue-100 text-blue-800 text-xs font-medium px-2.5 py-0.5 rounded-full border border-blue-200">
          {plural(problemPoints, 'Point')}
        </span>
      </div>

      <div className="p-6 space-y-6">
        {/* Problem Description */}
        {problem.description && (
          <div className="prose max-w-none text-gray-800">
            <LatexContent content={problem.description} />
          </div>
        )}

        {/* Subsections */}
        {problem.subsections && problem.subsections.length > 0 && (
          <div className="space-y-8 mt-6 pl-4 border-l-2 border-gray-100">
            {problem.subsections.map((sub: Subsection, sIdx: number) => {
              const subId = `${problemId}_s${sIdx}`;
              const subStatement = sub.name || sub.description;
              const widgetType = getWidgetType(sub.submissionType);
              // GradeLoop, a handwritten part: the state of its page, as step 3 sees it (E107, 21:08).
              const paper: OnPaperState = onPaper?.[sub.id] ?? 'none';

              return (
                <div key={sub.id || sIdx} className="space-y-4">
                  <div className="font-serif font-medium text-gray-900">
                    {!gradeLoop && <span className="mr-2 text-gray-500 font-sans text-sm uppercase tracking-wide">Part {String.fromCharCode(97 + sIdx)}</span>}
                    {sub.name && <span className="font-bold">{sub.name}</span>}
                    <span className="ml-2 text-gray-400 text-sm font-sans">({plural(sub.points, 'pt')})</span>
                  </div>

                  {sub.description && (
                    <div className="prose max-w-none text-gray-700 text-sm">
                      <LatexContent content={sub.description} />
                    </div>
                  )}

                  <div className="pl-2 space-y-4">
                    {isHandwritten(sub.submissionType) ? (
                      // A handwritten part has no input of its own: the answer lives
                      // on the uploaded pages. Approved 2026-09-25 (Supplement 5),
                      // replacing a sentence that promised page marking "in the
                      // next update" after it had shipped. On the generic page the
                      // student then says which part each page is; on the printed
                      // sheet the QR does that, so the last clause is generic-only.
                      // A GradeLoop file: the coordinator's words of 1 January 2027, 13:28 (E107, R6),
                      // which drop "then say which part it is" (no step asks it of a file with one
                      // handwritten choice; with more, step 2's labeller asks it itself).
                      // Once a page is added the note says so (E107, 21:08): read and filed, with
                      // the green tick of the app's other done items (the labeller's "Every page has
                      // a question."); or kept unread (E236).
                      gradeLoop ? (
                        <div
                          className={paper === 'added'
                            ? 'rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-800 flex items-center gap-2'
                            : 'rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-600'}
                          data-on-paper={paper}
                        >
                          {paper === 'added' && <CheckCircle2 className="w-5 h-5 flex-shrink-0" aria-hidden="true" />}
                          <span>
                            <span className={paper === 'added' ? 'font-medium' : 'font-medium text-slate-700'}>{STEPS_WORDING.onPaperLead}</span>{' '}
                            {paper === 'added' ? STEPS_WORDING.onPaperAdded
                              : paper === 'kept' ? STEPS_WORDING.onPaperKept
                              : STEPS_WORDING.onPaperRest}
                          </span>
                        </div>
                      ) : (
                      <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                        <span className="font-medium text-slate-700">Answer on paper.</span>{' '}
                        Write this part in your handwritten work and upload the page in
                        <span className="font-medium"> Your Pages</span> above
                        {genericSheet ? ', then say which part it is.' : '.'}
                      </div>
                      )
                    ) : (
                      <SubmissionWidget
                        type={widgetType}
                        id={subId}
                        maxImages={sub.maxImages}
                        minWords={sub.minWords}
                        data={submissionData[subId] || {}}
                        onChange={onSubmissionChange}
                        gradeLoop={gradeLoop ? {
                          maxCharacters: maxCharactersOf(sub),
                          update: onAnswerUpdate,
                          pending: onImagePending,
                        } : undefined}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default ProblemRenderer;