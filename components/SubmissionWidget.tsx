import React, { useEffect, useState, useRef } from 'react';
import { flushSync } from 'react-dom';
import { convertHeicIfNeeded, isHeic } from '../imageIngest';
import { SUBMISSION_TYPES, AI_GRADED_TYPES, AI_GRADED_WORD_RANGES } from '../constants';
import { SubmissionData } from '../types';
import { Image as ImageIcon, Trash2, X, Lightbulb, HelpCircle } from 'lucide-react';
import { LatexContent } from './KatexRenderer';
import { PDF_WORDING } from '../services/pdfIntake';
import { prepareAnswerImage } from '../services/answerImage';
import { countCharacters, countWords } from '../services/gradeloopPackage';
import { plural } from '../services/plural';
import { GRADELOOP_WORDING } from '../services/gradeloopWording';

type Answer = SubmissionData['key'];
/**
 * Changes one answer from what it is when the change is applied. An image can
 * take seconds to prepare, and the student may type meanwhile, so it must be
 * added to the answer as it is by then and not as it was when picked.
 */
export type AnswerUpdate = (id: string, change: (now: Answer) => Answer) => void;
/**
 * How a batch of picked images ended: null when every one is in the answer AND
 * on the page, otherwise what brings the line that says why not into view.
 */
export type ImagesAdded = null | (() => void);

/** From this share of the limit on, the count is shown. */
const NEAR_LIMIT = 0.9;

/** GradeLoop: words written where words are asked for, and the length near its limit. */
const AnswerLength: React.FC<{ answer: string; minWords?: number; maxCharacters: number }> = ({ answer, minWords, maxCharacters }) => {
  const characters = countCharacters(answer);
  const over = characters > maxCharacters;
  return (
    <>
      {minWords !== undefined && (
        <p className="text-xs text-gray-500">{GRADELOOP_WORDING.words(countWords(answer), minWords)}</p>
      )}
      {over ? (
        <p className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-md px-3 py-2" role="alert">
          {GRADELOOP_WORDING.overLimit(characters, maxCharacters)}
        </p>
      ) : characters >= maxCharacters * NEAR_LIMIT && (
        <p className="text-xs text-amber-800">{GRADELOOP_WORDING.nearLimit(characters, maxCharacters)}</p>
      )}
    </>
  );
};

/** An image this path can use: what the browser calls an image, or HEIC by name. */
const isImageFile = (f: File): boolean => f.type.startsWith('image/') || isHeic(f);

interface SubmissionWidgetProps {
  type: string;
  id: string;
  maxImages?: number;
  minWords?: number; // unused in UI — word range derived from type; kept for compat
  data: SubmissionData['key'];
  onChange: (id: string, data: SubmissionData['key']) => void;
  /** Set for a GradeLoop package only. Absent, this widget is what it was. */
  gradeLoop?: {
    maxCharacters: number;
    update?: AnswerUpdate;
    pending?: (work: Promise<ImagesAdded>) => void;
  };
}

const SubmissionWidget: React.FC<SubmissionWidgetProps> = ({ type, id, maxImages = 1, minWords, data, onChange, gradeLoop }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [converting, setConverting] = useState(false);
  /** Shown in the page, not in an alert: a suppressed alert would refuse in silence. */
  const [refusal, setRefusal] = useState<string | null>(null);
  const refusalLine = useRef<HTMLParagraphElement>(null);
  /** GradeLoop: images are being prepared. */
  const [preparing, setPreparing] = useState(false);
  /** GradeLoop: one batch of files at a time, in the order they were picked. */
  const queue = useRef<Promise<void>>(Promise.resolve());
  const waiting = useRef(0);
  const held = useRef(0);
  useEffect(() => { held.current = data?.imageAnswers?.length ?? 0; }, [data?.imageAnswers]);

  /**
   * GradeLoop: each file is shrunk to the JPEG that will be handed in as it is
   * added (`services/answerImage.ts`). One that cannot be read is refused here,
   * in the page and by name, and the others are kept.
   *
   * The work is not over until the page HOLDS what it changed, so both changes
   * are drawn at once (`flushSync`). Download waits for this work and then reads
   * the page's answers: when it was over a moment before the page was drawn, a
   * submission was built from the answers as they were before the photographs.
   */
  const addAnswerImages = (files: File[], update: AnswerUpdate): void => {
    setRefusal(null);
    waiting.current += 1;
    setPreparing(true);
    if (files.some(isHeic)) setConverting(true);
    const refuse = (why: string): ImagesAdded => {
      flushSync(() => setRefusal(why));
      return () => refusalLine.current?.scrollIntoView({ block: 'center' });
    };
    const work = queue.current.then(async (): Promise<ImagesAdded> => {
      if (held.current + files.length > maxImages) {
        return refuse(`Maximum ${plural(maxImages, 'image')} allowed for this problem.`);
      }
      const ready: string[] = [];
      const unreadable: string[] = [];
      for (const file of files) {
        try {
          ready.push(await prepareAnswerImage(file));
        } catch (err) {
          console.error('Image not added', err);
          unreadable.push(GRADELOOP_WORDING.unreadableImage(file.name));
        }
      }
      if (ready.length > 0) {
        held.current += ready.length;
        flushSync(() => update(id, now => ({ ...now, imageAnswers: [...(now?.imageAnswers ?? []), ...ready] })));
      }
      return unreadable.length > 0 ? refuse(unreadable.join('\n')) : null;
    }).finally(() => {
      waiting.current -= 1;
      if (waiting.current === 0) { setPreparing(false); setConverting(false); }
    });
    // One failed batch must not take the later ones with it.
    queue.current = work.then(() => undefined, () => undefined);
    gradeLoop?.pending?.(work);
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>, field: 'textAnswer' | 'aiAnswer') => {
    if (gradeLoop?.update) {
      const typed = e.target.value;
      gradeLoop.update(id, now => ({ ...now, [field]: typed }));
      return;
    }
    onChange(id, { ...data, [field]: e.target.value });
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const files = Array.from(e.target.files) as File[];
    processFiles(files);
    e.target.value = '';
  };

  const processFiles = async (files: File[]) => {
    const currentImages = data?.imageAnswers || [];

    // Ruling 2 (`WORKORDER_SS_PDF_INTAKE_2026-10-08`): refused by type, before
    // anything else, so a PDF can never become a `data:application/pdf` picture.
    const notImage = files.find(f => !isImageFile(f));
    if (notImage) {
      setRefusal(PDF_WORDING.electronicNotImage(notImage.name || 'That file'));
      return;
    }
    if (gradeLoop?.update) {
      addAnswerImages(files, gradeLoop.update);
      return;
    }
    setRefusal(null);

    if (currentImages.length + files.length > maxImages) {
      alert(`Maximum ${plural(maxImages, 'image')} allowed for this problem.`);
      return;
    }

    const oversized = files.filter(f => f.size > 4 * 1024 * 1024);
    if (oversized.length > 0) {
      alert(`File too large. Maximum image size is 3 MB. Please reduce the image size and try again.`);
      return;
    }

    const hasHeic = files.some(isHeic);
    if (hasHeic) setConverting(true);

    try {
      // Same conversion the handwritten page pool uses (imageIngest.ts).
      const processedBlobs: Blob[] = await Promise.all(files.map(convertHeicIfNeeded));

      const base64Images = await Promise.all(
        processedBlobs.map(blob =>
          new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target?.result as string);
            reader.readAsDataURL(blob);
          })
        )
      );

      onChange(id, { ...data, imageAnswers: [...currentImages, ...base64Images] });
    } catch {
      alert('Could not convert HEIC image. Please convert to JPEG or PNG and try again.');
    } finally {
      if (hasHeic) setConverting(false);
    }
  };

  const removeImage = (index: number) => {
    if (gradeLoop?.update) {
      gradeLoop.update(id, now => ({ ...now, imageAnswers: (now?.imageAnswers ?? []).filter((_, i) => i !== index) }));
      return;
    }
    const currentImages = data?.imageAnswers || [];
    const newImages = currentImages.filter((_, i) => i !== index);
    onChange(id, { ...data, imageAnswers: newImages });
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (type === SUBMISSION_TYPES.IMAGE || type === SUBMISSION_TYPES.TEXT_AND_IMAGE) {
      if (e.type === 'dragenter' || e.type === 'dragover') {
        setDragActive(true);
      } else if (e.type === 'dragleave') {
        setDragActive(false);
      }
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if ((type === SUBMISSION_TYPES.IMAGE || type === SUBMISSION_TYPES.TEXT_AND_IMAGE) && e.dataTransfer.files && e.dataTransfer.files[0]) {
      processFiles(Array.from(e.dataTransfer.files));
    }
  };

  // --- Text ---
  if (type === SUBMISSION_TYPES.TEXT) {
    const textVal = data?.textAnswer || '';
    return (
      <div className="space-y-2 w-full">
        <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
          <span>Your Answer (math equations supported):</span>
          <span className="group relative">
            <HelpCircle className="w-4 h-4 text-blue-500 cursor-help" />
            <span className="invisible group-hover:visible absolute left-0 bottom-full mb-1 w-48 p-2 bg-slate-800 text-white text-xs rounded shadow-lg z-10">
              Use $...$ for inline math. See "Math Equation Format Help" in sidebar for examples.
            </span>
          </span>
        </label>
        <textarea
          value={textVal}
          onChange={(e) => handleTextChange(e, 'textAnswer')}
          className="w-full p-3 border border-gray-300 bg-white text-gray-900 rounded-md shadow-sm focus:ring-blue-500 focus:border-blue-500 min-h-[150px] font-mono text-sm placeholder-gray-500"
          placeholder="Type your answer here... Use $...$ for inline math and $$...$$ for display math."
        />
        {gradeLoop && <AnswerLength answer={textVal} minWords={minWords} maxCharacters={gradeLoop.maxCharacters} />}
        {textVal && (textVal.includes('$') || textVal.includes('\\')) && (
          <div className="mt-2 p-3 bg-gray-50 border border-gray-200 rounded-md">
            <p className="text-xs text-gray-500 mb-1 font-bold uppercase">Preview:</p>
            <div className="prose prose-sm max-w-none">
              <LatexContent content={textVal} />
            </div>
          </div>
        )}
        {/* Not on GradeLoop files: they make no PDF the student sees (clarity review, finding 11). */}
        {!gradeLoop && <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1">
          <Lightbulb className="w-3 h-3" />
          <span>Focus on your answer - PDF formatting is handled automatically.</span>
        </div>}
      </div>
    );
  }

  // --- Image ---
  if (type === SUBMISSION_TYPES.IMAGE) {
    const images = data?.imageAnswers || [];

    return (
      <div className="space-y-3 w-full">
        <label className="block text-sm font-medium text-gray-700">
          Your Answer (Images - Max {maxImages}):
        </label>

        <div
          className={`border-2 border-dashed rounded-lg p-6 text-center transition-colors ${
            dragActive ? 'border-blue-500 bg-blue-50' : 'border-gray-300 hover:border-gray-400'
          }${preparing ? ' opacity-50' : ''}`}
          aria-busy={preparing || undefined}
          onDragEnter={handleDrag}
          onDragLeave={handleDrag}
          onDragOver={handleDrag}
          onDrop={handleDrop}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.heic,.heif"
            multiple
            onChange={handleImageUpload}
            className="hidden"
          />
          <div className="flex flex-col items-center justify-center space-y-2">
            <ImageIcon className="w-8 h-8 text-gray-400" />
            <div className="text-sm text-gray-600">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="font-medium text-blue-600 hover:text-blue-500"
              >
                Upload images
              </button>
              <span className="mx-1">or drag and drop</span>
            </div>
            <p className="text-xs text-gray-500">
              {converting ? 'Converting HEIC image...' : gradeLoop ? GRADELOOP_WORDING.imageKinds : 'PNG, JPG, HEIC up to 3 MB'}
            </p>
          </div>
        </div>
        {refusal && (
          <p ref={refusalLine} className={`text-sm text-red-800 bg-red-50 border border-red-200 rounded-md px-3 py-2${gradeLoop ? ' whitespace-pre-line' : ''}`} role="alert">
            {refusal}
          </p>
        )}

        {images.length > 0 && (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mt-4">
            {images.map((img, idx) => (
              <div key={idx} className="relative group aspect-w-4 aspect-h-3 bg-gray-100 rounded-lg overflow-hidden border border-gray-200">
                <img src={img} alt={`Uploaded ${idx + 1}`} className="object-cover w-full h-full" />
                <button
                  onClick={() => removeImage(idx)}
                  className="absolute top-1 right-1 bg-red-600 text-white p-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                  title="Remove image"
                >
                  <X className="w-4 h-4" />
                </button>
                <div className="absolute bottom-0 left-0 right-0 bg-black bg-opacity-50 text-white text-xs p-1 text-center">
                  Image {idx + 1}
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between text-xs text-gray-500">
          {!gradeLoop && <div className="flex items-center gap-1.5 text-slate-500">
            <Lightbulb className="w-3 h-3" />
            <span>Upload clear images - the PDF is laid out for grading.</span>
          </div>}
          <span>{images.length} / {plural(maxImages, 'image')} uploaded</span>
        </div>
      </div>
    );
  }

  // --- Text + Image ---
  if (type === SUBMISSION_TYPES.TEXT_AND_IMAGE) {
    const textVal = data?.textAnswer || '';
    const images = data?.imageAnswers || [];

    return (
      <div className="space-y-5 w-full">
        {/* Text part */}
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
            <span>Text Answer (math equations supported):</span>
            <span className="group relative">
              <HelpCircle className="w-4 h-4 text-blue-500 cursor-help" />
              <span className="invisible group-hover:visible absolute left-0 bottom-full mb-1 w-48 p-2 bg-slate-800 text-white text-xs rounded shadow-lg z-10">
                Use $...$ for inline math. See "Math Equation Format Help" in sidebar for examples.
              </span>
            </span>
          </label>
          <textarea
            value={textVal}
            onChange={(e) => handleTextChange(e, 'textAnswer')}
            className="w-full p-3 border border-gray-300 bg-white text-gray-900 rounded-md shadow-sm focus:ring-blue-500 focus:border-blue-500 min-h-[120px] font-mono text-sm placeholder-gray-500"
            placeholder="Type your answer here... Use $...$ for inline math and $$...$$ for display math."
          />
          {gradeLoop && <AnswerLength answer={textVal} minWords={minWords} maxCharacters={gradeLoop.maxCharacters} />}
          {textVal && (textVal.includes('$') || textVal.includes('\\')) && (
            <div className="mt-2 p-3 bg-gray-50 border border-gray-200 rounded-md">
              <p className="text-xs text-gray-500 mb-1 font-bold uppercase">Preview:</p>
              <div className="prose prose-sm max-w-none">
                <LatexContent content={textVal} />
              </div>
            </div>
          )}
        </div>

        {/* Image part */}
        <div className="space-y-3">
          <label className="block text-sm font-medium text-gray-700">
            Supporting Image(s) — Max {maxImages}:
          </label>
          <div
            className={`border-2 border-dashed rounded-lg p-6 text-center transition-colors ${
              dragActive ? 'border-blue-500 bg-blue-50' : 'border-gray-300 hover:border-gray-400'
            }${preparing ? ' opacity-50' : ''}`}
            aria-busy={preparing || undefined}
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.heic,.heif"
              multiple
              onChange={handleImageUpload}
              className="hidden"
            />
            <div className="flex flex-col items-center justify-center space-y-2">
              <ImageIcon className="w-8 h-8 text-gray-400" />
              <div className="text-sm text-gray-600">
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="font-medium text-blue-600 hover:text-blue-500"
                >
                  Upload images
                </button>
                <span className="mx-1">or drag and drop</span>
              </div>
              <p className="text-xs text-gray-500">
                {converting ? 'Converting HEIC image...' : gradeLoop ? GRADELOOP_WORDING.imageKinds : 'PNG, JPG, HEIC up to 3 MB'}
              </p>
            </div>
          </div>
          {refusal && (
            <p ref={refusalLine} className={`text-sm text-red-800 bg-red-50 border border-red-200 rounded-md px-3 py-2${gradeLoop ? ' whitespace-pre-line' : ''}`} role="alert">
              {refusal}
            </p>
          )}
          {images.length > 0 && (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mt-4">
              {images.map((img, idx) => (
                <div key={idx} className="relative group aspect-w-4 aspect-h-3 bg-gray-100 rounded-lg overflow-hidden border border-gray-200">
                  <img src={img} alt={`Uploaded ${idx + 1}`} className="object-cover w-full h-full" />
                  <button
                    onClick={() => removeImage(idx)}
                    className="absolute top-1 right-1 bg-red-600 text-white p-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Remove image"
                  >
                    <X className="w-4 h-4" />
                  </button>
                  <div className="absolute bottom-0 left-0 right-0 bg-black bg-opacity-50 text-white text-xs p-1 text-center">
                    Image {idx + 1}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between text-xs text-gray-500">
            {!gradeLoop && <div className="flex items-center gap-1.5 text-slate-500">
              <Lightbulb className="w-3 h-3" />
              <span>Upload clear images — the PDF is laid out for grading.</span>
            </div>}
            <span>{images.length} / {plural(maxImages, 'image')} uploaded</span>
          </div>
        </div>
      </div>
    );
  }

  // --- AI Graded (binary / short / medium / long) ---
  if (AI_GRADED_TYPES.has(type)) {
    const range = AI_GRADED_WORD_RANGES[type];
    const aiText = data?.aiAnswer || '';
    const wordCount = aiText.trim() === '' ? 0 : aiText.trim().split(/\s+/).length;

    const wordCountLabel = plural(wordCount, 'word');

    const isBinary = type === 'AI Graded: Binary';
    const placeholder = isBinary
      ? 'State your answer (yes/no/true/false) and give a brief justification...'
      : 'Write your response here... Use $...$ for inline math and $$...$$ for display math.';

    return (
      <div className="space-y-2 w-full">
        <label className="block text-sm font-medium text-purple-700 flex items-center gap-2">
          <span className="bg-purple-100 text-purple-800 text-xs px-2 py-0.5 rounded-full border border-purple-200">
            {`AI Graded · ${range.label}`}
          </span>
          <span className="text-gray-500 font-normal">Aim for {range.min}–{range.max} words</span>
        </label>
        <textarea
          value={aiText}
          onChange={(e) => handleTextChange(e, 'aiAnswer')}
          className="w-full p-3 border border-purple-200 bg-purple-50 text-gray-900 rounded-md shadow-sm focus:ring-purple-500 focus:border-purple-500 font-mono text-sm placeholder-purple-300"
          style={{ minHeight: isBinary ? '80px' : '120px' }}
          placeholder={placeholder}
        />
        <div className="text-xs font-medium text-gray-400">
          {wordCountLabel}
        </div>
        {aiText.length > 0 && (aiText.includes('$') || aiText.includes('\\')) && (
          <div className="mt-2 p-3 bg-white border border-purple-200 rounded-md">
            <p className="text-xs text-purple-400 mb-1 font-bold uppercase">Preview:</p>
            <div className="prose prose-sm max-w-none">
              <LatexContent content={aiText} />
            </div>
          </div>
        )}
        <div className="flex items-center gap-1.5 text-xs text-purple-400 mt-1">
          <Lightbulb className="w-3 h-3" />
          <span>
            {`Writing more than ${range.max} words is fine — focus on quality over length.`}
          </span>
        </div>
      </div>
    );
  }

  return null;
};

export default SubmissionWidget;
