import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import Sidebar from './components/Sidebar';
import ProblemRenderer from './components/ProblemRenderer';
import PageUploader from './components/PageUploader';
import CropReview from './components/CropReview';
import GenericPageReview from './components/GenericPageReview';
import PageLabeller from './components/PageLabeller';
import PrintView from './components/PrintView';
import { LatexContent } from './components/KatexRenderer';
import { PrivacyNotice } from './components/PrivacyNotice';
import {
  AppState, Assignment, CropRef, PageRef, StoredLayoutMap, StudentReview,
  SubmissionData, BackupData,
} from './types';
import { STORAGE_KEY, PRIVACY_KEY, VERSION } from './constants';
import { IngestedPage, blobToDataUri, dataUriToBlob, ingestPage, rotatePageBlob } from './imageIngest';
import { gradeLoopQualityFlags } from './services/qualityFlags';
import { downloadBlob } from './downloadFile';
import { clearPageBlobs, deletePageBlob, getPageBlob, putPageBlob, pruneExcept, storeBlob } from './pageStore';
import { DEMO_ASSIGNMENT, DEMO_LOADED_MESSAGE } from './demoAssignment';
import { AlertTriangle, Download, ChevronLeft, Info, X, Monitor, Smartphone, Save } from 'lucide-react';
import { isEncoded, decryptJson } from './cryptoService';
import { BundleError, chooseLayoutSource, loadAssignmentBundle } from './services/assignmentBundle';
import CompletenessGate from './components/CompletenessGate';
import UnfinishedAnswers from './components/UnfinishedAnswers';
import { unfinishedAnswers } from './services/unfinished';
import FitGate from './components/FitGate';
import PersonalInfoConfirmation, { PERSONAL_INFO_ANCHOR_ID } from './components/PersonalInfoConfirmation';
import PersonalInfoRequired from './components/PersonalInfoRequired';
import GradeLoopPersonalInfoRequired from './components/GradeLoopPersonalInfoRequired';
import {
  INITIAL_PERSONAL_INFO_CONFIRMATION, PERSONAL_INFO_UNCONFIRMED, PersonalInfoConfirmation as PersonalInfoConfirmationState,
  confirmPersonalInfo, isConfirmationCurrent, newCaptureId,
} from './services/personalInfo';
import {
  CompletenessNotice, completenessNotice, submissionCompleteness,
} from './services/completeness';
import { FitNotice, fitNoticeFromPayload } from './services/fitNotice';
import { LayoutMapError, parseLayoutCsv } from './services/layoutMap';
import { registerAndCropPage } from './services/pageCrops';
import { PHOTO_TEST_ASSIGNMENT_FILE, PHOTO_TEST_QUERY } from './services/photoTest';
import { STEPS_WORDING, onPaperStates } from './services/gradeloopSteps';
import { GBGEN1_MAP_CSV, GBGEN1_MAP_NAME, HAND_IN_STOP_WORDING, asGenericSheet, handInStops, isGradeLoopHandwritten, keptPageCrop } from './services/gradeloopHandwritten';
import {
  chooseGenericProblem, fieldsUrlKey, genericCompletenessNotice, genericCoverage, genericCropRecord, isGenericSheet, labelGenericPage,
  mergeRecutCrops, toggleGenericPart,
} from './services/genericSheet';
import { GENERIC_WORDING } from './services/genericWording';
import { assignmentLoadRefusal, gradeLoopLoadRefusal, type LoadRefusal } from './services/loadRefusal';
import {
  answersTooLong, asksBeforeReplacing, asksForImages, backupMatch, declaresFormat, fingerprintOf, imagesExpected, isGradeLoop, readGradeLoopPackage,
  type TooLongAnswer,
} from './services/gradeloopPackage';
import { GRADELOOP_WORDING } from './services/gradeloopWording';
import { redrawAnswerImage } from './services/answerImage';
import { forgetUnused, restoreImages, storeNewImages, withReferences, type StoredImages } from './services/answerStore';
import GradeLoopPanel from './components/GradeLoopPanel';
import type { AnswerUpdate, ImagesAdded } from './components/SubmissionWidget';
import LoadRefusalPanel from './components/LoadRefusalPanel';
import { initQrReader } from './services/qrDecode';
import {
  ANSWER_TOO_LONG, PACKAGE_INCOMPLETE, SUBMISSION_ZIP_OPTIONS, buildSubmissionPackage, cropBlobKey, cropList,
  packageIncompleteError,
  submissionArchive, submissionBaseName,
} from './services/submissionPackage';
import PackageIncomplete from './components/PackageIncomplete';
import SelfCheckPanel, { DOWNLOAD_DONE_WORDING, type DownloadDone } from './components/SelfCheckPanel';
import GradeLoopSteps from './components/GradeLoopSteps';
import StaleVersion from './components/StaleVersion';
import InAppBrowserNotice from './components/InAppBrowserNotice';
import { FRESHNESS_WORDING, type Freshness } from './services/freshness';
import { APP_VERSION } from './services/appVersion';
import { checkBuiltSuitcase, unitsShortOfImages, type SelfCheckResult } from './services/selfCheck';

function downsampleImage(dataUri: string, maxPx = 1920, quality = 0.82): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxPx || height > maxPx) {
        const scale = maxPx / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.src = dataUri;
  });
}

// Page order drives the filenames the pages are written under in the submission
// ZIP, so it is recomputed on every add, removal and reorder. Crops bind to
// PageRef.id and to the page's own `k` from its QR, never to the filename, so
// reordering never invalidates one.
//
// (This comment used to assert the pages ship. Until the fix below they did
// not: the ZIP builder never referenced state.pages, so a handwritten student
// submitted the blank question paper and a JSON of nulls. They ship now.)
const renumberPages = (pages: PageRef[]): PageRef[] =>
  pages.map((page, idx) => ({ ...page, file: `page_${idx + 1}.jpg` }));

const newPageId = (): string =>
  `pg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/**
 * IndexedDB key for a crop bitmap; page bitmaps use the bare PageRef.id.
 *
 * Both this and `cropList` now come from `services/submissionPackage`, because
 * the package is written from the same keys and the same order and the two must
 * not be able to drift. Re-exported here under the names the component already
 * used so the call sites read as they did.
 */
const cropKey = cropBlobKey;

/**
 * The generic page's fields-line strip (Phase 1.2): stored under its own key,
 * which nothing that builds the package reads, and shown through `cropUrls`
 * under `fieldsUrlKey`. The package is built from `cropKey` and page ids only.
 */
const fieldsKey = (regionId: string): string => `fields_${regionId}`;

const cropFileName = (regionId: string): string =>
  `crops/${regionId.replace(/[^a-z0-9_\-]/gi, '_')}.jpg`;

/**
 * What the student has answered on the way to a download.
 *
 * **An object rather than positional booleans, deliberately.** Three call sites
 * pass the download handler straight to an `onClick`, and a positional boolean
 * there would receive the click event, which is truthy, and would skip the gate
 * for everyone. A field read off an event object is `undefined`, which is
 * falsy, so the gate still fires. The same trap caught the single-flag version
 * of this in September; see `runSubmissionDownload`.
 */
interface DownloadAcks {
  /** Answers the list of empty and short answers on an electronic assignment. */
  unfinished: boolean;
  /** Answers the completeness gate: hand in what is there, missing parts and all. */
  shortfall: boolean;
  /** Answers the fit gate: accept pages made smaller to fit their allotment. */
  fit: boolean;
}

/** DRAFT wording (E107): a backup opened with no assignment open. */
/** The home screen's two controls (coordinator 31 Dec 18:46, E107). */
const HOME_WORDING = {
  open: 'Open assignment file',
  demo: 'Try a demo',
  // The three steps of "How to Submit" (coordinator 1 Jan 2027, 09:20, E107). The home page comes
  // before any file is open, so these are everyone's words; the numbers are drawn beside them.
  // Step 3 names no file type (coordinator 1 Jan 2027, 17:08, E107): a GradeLoop file is .bsz, a Fall one .zip.
  howTo: [
    'Open the assignment file.',
    'Answer the questions.',
    'Download, and hand in the file where your instructor asked.',
  ],
} as const;
const BACKUP_NEEDS_ASSIGNMENT = 'Open the assignment file first, then open this backup.';
const AUTOSAVE_FAILED =
  'Auto-save failed: this browser is out of storage. Use "Save Backup" to keep your work.';

const NO_ACKS: DownloadAcks = { unfinished: false, shortfall: false, fit: false };

const App: React.FC<{ liveBuild: Promise<Freshness> }> = ({ liveBuild }) => {
  const [state, setState] = useState<AppState>({
    assignment: null,
    submissionData: {},
    pages: [],
    layout: null,
    crops: {},
    viewMode: 'edit',
    lastSaved: null,
    privacyAcknowledged: false
  });
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [showMobileBanner, setShowMobileBanner] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{ active: boolean; phase: 'pdf' | 'packaging'; current: number; total: number }>({ active: false, phase: 'pdf', current: 0, total: 0 });

  // Object URLs for the stored page bitmaps. A page with no entry here has
  // metadata but no image — the uploader surfaces it as needing re-upload.
  const [pageUrls, setPageUrls] = useState<Record<string, string>>({});
  const pageUrlsRef = useRef<Record<string, string>>({});

  // The same, for crop bitmaps, keyed by region_id.
  const [cropUrls, setCropUrls] = useState<Record<string, string>>({});
  const cropUrlsRef = useRef<Record<string, string>>({});

  /**
   * The shortfall the student has been shown but not yet answered, or null.
   *
   * State rather than a `window.confirm` return value: a suppressed confirm
   * answers itself `false`, and this app must never mistake a browser's
   * silence for a student declining to submit. See `CompletenessGate`.
   */
  const [shortfallGate, setShortfallGate] = useState<CompletenessNotice | null>(null);
  /** Electronic: the empty and short answers, shown and not yet answered, or null. */
  const [unfinished, setUnfinished] = useState<string[] | null>(null);
  /**
   * The fitting the student has been shown but not yet answered, or null. The
   * same in-the-page reasoning as the shortfall above; see `FitGate`.
   */
  const [fitGate, setFitGate] = useState<FitNotice | null>(null);
  /**
   * What the student has already acknowledged in THIS attempt at a download.
   *
   * Needed because there are two gates and they can both have something to say:
   * a student may have left a part out and overrun another. Each gate's
   * "Download anyway" starts the run again with its own acknowledgement added to
   * whatever the student had already answered, so the second gate does not
   * forget the first one's answer and ask again forever.
   *
   * Cleared whenever a run finishes or the student goes back, so an
   * acknowledgement never outlives the attempt it was given for.
   */
  const [gateAcks, setGateAcks] = useState<DownloadAcks>(NO_ACKS);
  // Why the last assignment file was refused, shown at the top of the page
  // (`components/LoadRefusalPanel.tsx`). Cleared at the start of every load,
  // so it never sits over an accepted file or disagrees with a later failure.
  const [loadRefusal, setLoadRefusal] = useState<LoadRefusal | null>(null);
  const loadRefusalRef = useRef<HTMLDivElement>(null);
  // A student who had scrolled down has the top of the page off-screen, where a
  // panel is as invisible as a suppressed dialog. Bring it into view on appearing.
  useEffect(() => {
    if (loadRefusal) loadRefusalRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
  }, [loadRefusal]);

  /**
   * The personal-information confirmation (work order 2026-09-21 §6).
   *
   * Starts unticked, and lives here rather than in `AppState` so it is never
   * autosaved and never restored from a backup: it is a statement by the
   * student looking at the screen now. It is a fingerprint of what was on
   * screen, not a boolean, so it stops counting by itself the moment an answer
   * it covered changes — see `services/personalInfo.ts`.
   */
  const [personalInfo, setPersonalInfo] =
    useState<PersonalInfoConfirmationState>(INITIAL_PERSONAL_INFO_CONFIRMATION);
  /** Download was pressed without a current confirmation. */
  const [personalInfoPrompt, setPersonalInfoPrompt] = useState(false);
  // The submission file could not be made whole, so nothing was saved (Phase
  // 1.5). Holds the acknowledgements of the attempt, so Try again repeats it.
  const [packageIncomplete, setPackageIncomplete] = useState<DownloadAcks | null>(null);
  // The app's own reading of the file it just built (Phase 1.6). Informs only.
  const [selfCheck, setSelfCheck] = useState<SelfCheckResult | null>(null);
  /** T6: the step the GradeLoop screens show, 1 to 4. Back to 1 for each assignment loaded. */
  const [glStep, setGlStep] = useState(1);
  const homeFileRef = useRef<HTMLInputElement>(null);
  /** T3: the words the download alert used to show, now in the page with the self-check. */
  const [downloadDone, setDownloadDone] = useState<DownloadDone | null>(null);
  /** T3: an unexpected error while building, said in the page. */
  const [downloadError, setDownloadError] = useState<string | null>(null);
  // Phase 1.10: a newer build is live than the one in this tab. The banner is
  // set on load; the gate is set when Download is pressed, and nothing is built.
  const [staleOnLoad, setStaleOnLoad] = useState(false);
  const [staleGate, setStaleGate] = useState(false);

  /** GradeLoop: typed answers over their limit when Download was pressed. */
  const [tooLong, setTooLong] = useState<TooLongAnswer[] | null>(null);
  /** GradeLoop handwritten: the reasons the download stopped (H1, H5), or null. */
  const [handInStop, setHandInStop] = useState<string[] | null>(null);
  /** GradeLoop: a load that would replace answers, waiting for the student. */
  /** GradeLoop: a page the student asked to remove, waiting for "Remove" or "Cancel" (fault C). */
  const [removeAsk, setRemoveAsk] = useState<{ id: string; n: number } | null>(null);
  const [replaceAsk, setReplaceAsk] = useState<{ kind: 'replace' | 'other-backup'; go: () => void } | null>(null);
  /**
   * Counts loads. An image still being prepared when another assignment or a
   * backup is loaded belongs to the work that was replaced, and is dropped.
   */
  const [loadSerial, setLoadSerial] = useState(0);
  const loadSerialRef = useRef(0);
  const nextLoad = (): void => {
    loadSerialRef.current += 1;
    setLoadSerial(loadSerialRef.current);
    storedImages.current = new Map();
  };
  /** GradeLoop: image answers already in the browser's larger store (`services/answerStore.ts`). */
  const storedImages = useRef<StoredImages>(new Map());
  const draftQueue = useRef<Promise<void>>(Promise.resolve());
  /** GradeLoop: images being prepared. Download waits for them. */
  const pendingImages = useRef(new Set<Promise<ImagesAdded>>());
  const trackPendingImage = (work: Promise<ImagesAdded>): void => {
    pendingImages.current.add(work);
    const over = (): void => { pendingImages.current.delete(work); };
    work.then(over, over);
  };

  /** region_id currently being re-cut, so the review row can say so. */
  const [cropBusy, setCropBusy] = useState<string | null>(null);

  const isHandwritten = state.assignment?.inputMode === 'handwritten';
  // The generic answer page: handwritten AND `sheet: "generic"`. Every branch
  // below that reads this is additive; with it false, the app is unchanged.
  const isGeneric = isGenericSheet(state.assignment);
  // An assignment published by GradeLoop. The same rule: null, and nothing changes.
  const gradeLoop = isGradeLoop(state.assignment) ? state.assignment : null;
  // An Assignment Maker (Fall) file is open: what is shown only then keeps its words (freeze). The
  // home page and side panel words of 1 Jan 2027, 09:20 (E107) are everyone's otherwise.
  const fallOpen = !!state.assignment && !gradeLoop;
  // E107 (coordinator 1 Jan 2027, 21:08): the note under each handwritten part follows its page,
  // worked out from the pages and crops step 3 (Check) lists, so the two never disagree.
  const glOnPaper = useMemo(() => (gradeLoop && gradeLoop.inputMode === 'handwritten'
    ? onPaperStates(gradeLoop, state.crops, state.pages) : {}), [gradeLoop, state.crops, state.pages]);

  // Whether the tick still covers what is on screen. Recomputed only when an
  // answer, a page or a crop actually changes (reference identity), which is
  // exactly when it could stop being true.
  const personalInfoCurrent = useMemo(() => !!state.assignment && isConfirmationCurrent(personalInfo, {
    assignment: state.assignment,
    submissionData: state.submissionData,
    pages: state.pages,
    crops: state.crops,
  }), [personalInfo, state.assignment, state.submissionData, state.pages, state.crops]);

  // A different assignment, or restored work, is not what the student ticked
  // for. Cleared outright rather than left to read as "an answer changed".
  useEffect(() => { setPersonalInfo(null); }, [state.assignment]);
  useEffect(() => { setGlStep(1); }, [loadSerial]);

  const handlePersonalInfoChange = (checked: boolean): void => {
    if (!state.assignment || !checked) { setPersonalInfo(null); return; }
    setPersonalInfo(confirmPersonalInfo({
      assignment: state.assignment,
      submissionData: state.submissionData,
      pages: state.pages,
      crops: state.crops,
    }));
  };

  const goToPersonalInfoConfirmation = (): void => {
    setPersonalInfoPrompt(false);
    if (isGradeLoop(latestState.current.assignment)) setGlStep(4);
    setState(s => (s.viewMode === 'edit' ? s : { ...s, viewMode: 'edit' }));
    // After the edit view has rendered, if it was not already showing.
    setTimeout(() => {
      document.getElementById(PERSONAL_INFO_ANCHOR_ID)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      // A GradeLoop file: "Take me to the checkbox" puts the focus on the checkbox too (0744).
      if (isGradeLoop(latestState.current.assignment)) {
        document.querySelector<HTMLInputElement>(`#${PERSONAL_INFO_ANCHOR_ID} input[type="checkbox"]`)?.focus({ preventScroll: true });
      }
    }, 50);
  };

  const setPageUrl = useCallback((id: string, blob: Blob) => {
    const previous = pageUrlsRef.current[id];
    if (previous) URL.revokeObjectURL(previous);
    pageUrlsRef.current = { ...pageUrlsRef.current, [id]: URL.createObjectURL(blob) };
    setPageUrls(pageUrlsRef.current);
  }, []);

  const dropPageUrl = useCallback((id: string) => {
    const previous = pageUrlsRef.current[id];
    if (!previous) return;
    URL.revokeObjectURL(previous);
    const { [id]: _removed, ...rest } = pageUrlsRef.current;
    pageUrlsRef.current = rest;
    setPageUrls(rest);
  }, []);

  const dropAllPageUrls = useCallback(() => {
    Object.values(pageUrlsRef.current).forEach(URL.revokeObjectURL);
    pageUrlsRef.current = {};
    setPageUrls({});
  }, []);

  const setCropUrl = useCallback((regionId: string, blob: Blob) => {
    const previous = cropUrlsRef.current[regionId];
    if (previous) URL.revokeObjectURL(previous);
    cropUrlsRef.current = { ...cropUrlsRef.current, [regionId]: URL.createObjectURL(blob) };
    setCropUrls(cropUrlsRef.current);
  }, []);

  const dropAllCropUrls = useCallback(() => {
    Object.values(cropUrlsRef.current).forEach(URL.revokeObjectURL);
    cropUrlsRef.current = {};
    setCropUrls({});
  }, []);

  // Revoke on unmount so a long session does not leak page or crop bitmaps.
  useEffect(() => () => {
    Object.values(pageUrlsRef.current).forEach(URL.revokeObjectURL);
    Object.values(cropUrlsRef.current).forEach(URL.revokeObjectURL);
  }, []);

  /**
   * Pulls stored bitmaps for the pages and crops; anything missing stays
   * missing. The prune has to see BOTH lists — page and crop bitmaps share one
   * object store, so pruning against the pages alone deletes every crop.
   */
  const hydrateStoredImages = useCallback(async (
    pages: PageRef[], crops: Record<string, CropRef>, alsoKeep: string[] = [],
  ) => {
    for (const page of pages) {
      const blob = await getPageBlob(page.id);
      if (blob) setPageUrl(page.id, blob);
    }
    for (const regionId of Object.keys(crops)) {
      const blob = await getPageBlob(cropKey(regionId));
      if (blob) setCropUrl(regionId, blob);
      if (crops[regionId].partSource === 'student') {
        const strip = await getPageBlob(fieldsKey(regionId));
        if (strip) setCropUrl(fieldsUrlKey(regionId), strip);
      }
    }
    await pruneExcept([
      ...pages.map((p) => p.id),
      ...Object.keys(crops).map(cropKey),
      ...Object.keys(crops).map(fieldsKey),
      // A GradeLoop draft's image answers live in the same store (answerStore.ts).
      ...alsoKeep,
    ]);
  }, [setPageUrl, setCropUrl]);

  // Build the QR decoder as soon as the app mounts.
  //
  // Nothing is fetched — the wasm is bytes already in this bundle — so this
  // cannot fail on a bad connection and there is no window in which the app is
  // up and the decoder is not. It is started here only so the compile is paid
  // while the student is still reading the page rather than after their first
  // photograph. `registerAndCropPage` awaits it regardless, so a mount that
  // never runs this costs a few tens of milliseconds and nothing else; the
  // rejection is swallowed for the same reason.
  useEffect(() => {
    initQrReader().catch(() => {});
  }, []);

  // Phase 1.10: is this tab the live build? Asked in `index.tsx` as the page
  // loads. Fails open: only a clear answer naming another build shows the banner.
  useEffect(() => {
    void liveBuild.then(f => { if (f.state === 'stale') setStaleOnLoad(true); });
  }, [liveBuild]);

  // Mobile detection
  useEffect(() => {
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || window.innerWidth < 768;
    if (isMobile) {
      setShowMobileBanner(true);
    }
  }, []);

  // Initial Load
  useEffect(() => {
    // Privacy Check
    const privacy = localStorage.getItem(PRIVACY_KEY);
    if (privacy !== 'true') {
      setShowPrivacyModal(true);
    } else {
      setState(s => ({ ...s, privacyAcknowledged: true }));
    }

    // Data Restore
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // Only restore if version matches or simple check passes
        if (isGradeLoop(parsed.assignment) && (parsed.submissionData || Array.isArray(parsed.pages))) {
          // The images come out of the larger store first, so what is shown is
          // whole and nothing can be saved over it half restored.
          const serial = loadSerialRef.current;
          void restoreImages(parsed.submissionData ?? {}, storedImages.current, getPageBlob).then(({ data, missing }) => {
            if (serial !== loadSerialRef.current) return;
            // Handwritten pages, their questions, checks and any kept page (E236) come back with
            // the answers (coordinator 31 Dec 17:20, item 1). Their bitmaps are in the larger store.
            const pages: PageRef[] = Array.isArray(parsed.pages) ? parsed.pages : [];
            const crops: Record<string, CropRef> =
              parsed.crops && typeof parsed.crops === 'object' ? parsed.crops : {};
            setState(prev => ({
              ...prev, assignment: parsed.assignment, submissionData: data, pages, layout: parsed.layout ?? null, crops,
              lastSaved: parsed.lastSaved || null, privacyAcknowledged: true,
            }));
            if (pages.length > 0 || Object.keys(crops).length > 0) {
              void hydrateStoredImages(pages, crops, [...storedImages.current.values()]);
            }
            if (missing > 0) setLoadRefusal({ kind: 'gradeloop', message: GRADELOOP_WORDING.imagesMissing(missing) });
          }).catch(err => console.error('Failed to restore session', err));
        } else if (parsed.submissionData) {
           const pages: PageRef[] = Array.isArray(parsed.pages) ? parsed.pages : [];
           const crops: Record<string, CropRef> =
             parsed.crops && typeof parsed.crops === 'object' ? parsed.crops : {};
           setState(prev => ({
             ...prev,
             assignment: parsed.assignment || null,
             submissionData: parsed.submissionData || {},
             pages,
             layout: parsed.layout ?? null,
             crops,
             lastSaved: parsed.lastSaved || null,
             privacyAcknowledged: true // If they have data, they likely ack'd privacy
           }));
           // Page and crop bitmaps live in IndexedDB, so they restore separately
           // and may be gone (cleared cache, different browser). The metadata is
           // kept either way — re-photographing the page re-cuts its crops.
           if (pages.length > 0 || Object.keys(crops).length > 0) {
             void hydrateStoredImages(pages, crops);
           }
        }
      } catch (e) {
        console.error("Failed to restore session", e);
      }
    }
  }, []);

  // Auto Save Debounced
  // Only the small data goes here. Page bitmaps are written to IndexedDB as
  // they are ingested; localStorage keeps their metadata, which is a few
  // hundred bytes a page instead of a few hundred kilobytes.
  // The latest state, for a save that cannot wait for the debounce: the
  // Reload of Phase 1.10 writes it first, so a reload loses nothing.
  const latestState = useRef(state);
  latestState.current = state;
  /**
   * Fault B (CERTIFIER 31 Dec 18:26): true when a GradeLoop draft for this same assignment is in
   * the browser. An empty GradeLoop state is then saved over it, so a page the student removed does
   * not come back on a reload. With no such draft, an empty state is not saved, as before.
   */
  const emptiedGradeLoopDraft = (assignment: Assignment | null): boolean => {
    if (!isGradeLoop(assignment)) return false;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return false;
      const parsed = JSON.parse(saved);
      return isGradeLoop(parsed.assignment) && JSON.stringify(parsed.assignment) === JSON.stringify(assignment);
    } catch {
      return false;
    }
  };
  const saveNow = useCallback((): void => {
    const s = latestState.current;
    // Nothing to save, unless it is a GradeLoop draft the student emptied (fault B, below).
    if (Object.keys(s.submissionData).length === 0 && s.pages.length === 0 && !emptiedGradeLoopDraft(s.assignment)) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        assignment: s.assignment,
        submissionData: isGradeLoop(s.assignment) ? withReferences(s.submissionData, storedImages.current) : s.submissionData,
        pages: s.pages,
        layout: s.layout, crops: s.crops, lastSaved: new Date().toISOString(),
      }));
    } catch (err) {
      console.error('Save before reload failed', err);
    }
  }, []);
  // A phone may drop a page it has hidden (the camera, another app) without warning: save the
  // moment the page is hidden, not only a second after the last change (coordinator 31 Dec 17:20).
  useEffect(() => {
    const onHide = (): void => { if (document.visibilityState === 'hidden') saveNow(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', saveNow);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', saveNow);
    };
  }, [saveNow]);
  /** Phase 1.10: keep the work, then load the live build. Bitmaps are already in IndexedDB. */
  const reloadKeepingWork = useCallback((): void => {
    saveNow();
    window.location.reload();
  }, [saveNow]);

  /**
   * GradeLoop's autosave: the images to the larger store, then the draft with a
   * reference to each. One at a time, and abandoned if another assignment was
   * loaded meanwhile. An image is deleted only after a draft without it is saved.
   */
  const saveGradeLoopDraft = useCallback((): void => {
    draftQueue.current = draftQueue.current.then(async () => {
      const s = latestState.current;
      const serial = loadSerialRef.current;
      const stored = storedImages.current;
      if (!isGradeLoop(s.assignment)) return;
      // Nothing to save, unless the student emptied a draft already saved for this assignment:
      // the only page removed must stay removed after a reload (CERTIFIER 31 Dec 18:26, fault B),
      // so the empty draft is saved over the old one.
      if (Object.keys(s.submissionData).length === 0 && s.pages.length === 0 && !emptiedGradeLoopDraft(s.assignment)) return;
      await storeNewImages(s.submissionData, stored, storeBlob);
      if (serial !== loadSerialRef.current) return;
      const lastSaved = new Date().toISOString();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          assignment: s.assignment, submissionData: withReferences(s.submissionData, stored),
          // The handwritten pages' records; their bitmaps are already in the larger store.
          pages: s.pages, layout: s.layout, crops: s.crops, lastSaved,
        }));
        setState(now => ({ ...now, lastSaved }));
      } catch (err) {
        console.error('Autosave failed', err);
        setStatusMessage(AUTOSAVE_FAILED);
        return;
      }
      for (const key of forgetUnused(s.submissionData, stored)) await deletePageBlob(key);
    }).catch(err => console.error('Autosave failed', err));
  }, []);

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      if (isGradeLoop(state.assignment)) { saveGradeLoopDraft(); return; }
      if (Object.keys(state.submissionData).length > 0 || state.pages.length > 0) {
        const toSave = {
          assignment: state.assignment,
          submissionData: state.submissionData,
          pages: state.pages,
          layout: state.layout,
          crops: state.crops,
          lastSaved: new Date().toISOString()
        };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
          setState(s => ({ ...s, lastSaved: toSave.lastSaved }));
        } catch (err) {
          // A silent autosave failure is how drafts disappear. Say so, and
          // point at the backup file, which does not use this quota.
          console.error('Autosave failed', err);
          setStatusMessage(AUTOSAVE_FAILED);
        }
      }
    }, 1000);

    return () => clearTimeout(timeoutId);
  }, [state.submissionData, state.assignment, state.pages, state.layout, state.crops]);

  // Handlers
  const handleSubmissionChange = (id: string, data: SubmissionData['key']) => {
    setState(prev => ({
      ...prev,
      submissionData: {
        ...prev.submissionData,
        [id]: data
      }
    }));
  };

  /** GradeLoop: changes an answer from what it is now, unless another load came first. */
  const updateAnswer: AnswerUpdate = (id, change) => {
    if (loadSerial !== loadSerialRef.current) return;
    setState(prev => ({
      ...prev,
      submissionData: { ...prev.submissionData, [id]: change(prev.submissionData[id] ?? {}) },
    }));
  };

  // --- Handwritten page pool ---

  /**
   * Registers one photographed page and stores every crop the map declares for
   * it. Runs on upload, on replace and on rotate, because all three change what
   * the camera actually delivered and none of them can be corrected for by
   * moving a rectangle: the transform is fitted to the marks on THIS bitmap.
   *
   * A page whose QR names a layout other than the one in the loaded file is
   * refused here and nothing is cropped. That is the single check standing
   * between a student who printed this week's sheet and loaded last week's zip
   * and a submission full of perfectly cut rectangles under the wrong labels.
   */
  const runRegistration = useCallback(async (
    pageId: string, blob: Blob, layout: StoredLayoutMap | null, pageWarnings: string[],
    generic = false,
  ): Promise<void> => {
    const acceptGbgen2 = generic && isGradeLoopHandwritten(latestState.current.assignment);
    const result = await registerAndCropPage(blob, layout, { generic, acceptGbgen2 });
    const reg = result.registration;
    // A GBGEN2 page has no QR: its page number and count are 1 and 1, its layout id the page's own.
    const fields = reg.qr?.fields ?? (result.template === 'GBGEN2'
      ? { k: 1, n: 1, layoutId: result.layoutId } : undefined);
    const template = result.template ? { template: result.template } : {};

    const info: PageRef['registration'] = result.layoutMismatch
      ? {
          status: 'layout_mismatch',
          k: fields?.k, n: fields?.n, layoutId: result.layoutMismatch.onPage,
          marksFound: reg.marksFound, marksDetected: reg.marksDetected,
          marksDeclined: reg.marksDeclined,
          message: generic
            ? GENERIC_WORDING.notTheAnswerPage
            : 'This page belongs to a different version of the assignment than the file you loaded, ' +
              'so nothing was cut from it. Load the assignment zip you printed these pages from.',
        }
      : !reg.usable
        ? {
            status: 'failed',
            k: fields?.k, n: fields?.n, layoutId: fields?.layoutId,
            marksFound: reg.marksFound, marksDetected: reg.marksDetected,
            marksDeclined: reg.marksDeclined, message: reg.message, ...template,
          }
        : {
            status: reg.status === 'degraded' ? 'degraded' : 'ok',
            k: fields?.k, n: fields?.n, layoutId: fields?.layoutId,
            marksFound: reg.marksFound,
            marksDetected: reg.marksDetected,
            marksDeclined: reg.marksDeclined,
            residualMm: reg.residualMm ?? undefined,
            heldOutMm: reg.heldOutMm ?? undefined,
            message: reg.message,
            ...template,
          };

    const cut: Record<string, CropRef> = {};
    for (const c of result.crops) {
      // The generic sheet: one crop per PAGE, all from the map's one region,
      // so the record is keyed by page. The part is the student's to say; a
      // retake keeps what they said (below), and a new page starts unlabelled.
      if (generic) {
        const record = genericCropRecord({
          ...c, bytes: c.blob.size, inkBox: c.inkBox ?? null, inkVerdict: c.inkVerdict ?? 'uncertain',
        },
          pageId, pageWarnings, newCaptureId());
        await putPageBlob(cropKey(record.regionId), c.blob);
        setCropUrl(record.regionId, c.blob);
        if (result.fieldsStrip) {
          await putPageBlob(fieldsKey(record.regionId), result.fieldsStrip);
          setCropUrl(fieldsUrlKey(record.regionId), result.fieldsStrip);
        }
        cut[record.regionId] = record;
        continue;
      }
      await putPageBlob(cropKey(c.row.regionId), c.blob);
      setCropUrl(c.row.regionId, c.blob);
      cut[c.row.regionId] = {
        regionId: c.row.regionId,
        partId: c.row.partId,
        pageK: c.row.pageK,
        isDrawing: c.row.isDrawing,
        maxPoints: c.row.maxPoints,
        cropSource: 'registration',
        // Re-cutting a page resets its sign-off: the picture the student
        // approved is not the picture that would now be submitted.
        review: 'not_reviewed',
        qualityFlags: [...c.flags, ...pageWarnings],
        file: cropFileName(c.row.regionId),
        width: c.width,
        height: c.height,
        bytes: c.blob.size,
        fromPage: pageId,
        captureId: newCaptureId(),
      };
    }

    // A kept page's whole-photo crop (E236) goes with the photo it was made from.
    if (generic) {
      setState(prev => ({ ...prev, crops: Object.fromEntries(Object.entries(prev.crops).filter(([, c]) =>
        !(c.fromPage === pageId && c.cropSource === 'direct_capture'))) }));
    }
    setState(prev => ({
      ...prev,
      pages: prev.pages.map(page => page.id === pageId ? { ...page, registration: info } : page),
      // A retaken generic page keeps the part the student chose for it.
      crops: mergeRecutCrops(prev.crops, cut),
    }));
  }, [setCropUrl]);

  // GradeLoop files: the two quality flags with a colon, on screen and in the file (coordinator
  // 31 Dec 2026, 20:55, point 2). The Assignment Maker path keeps them as they are (freeze).
  const pageFlags = (warnings: string[]): string[] => gradeLoop ? gradeLoopQualityFlags(warnings) : warnings;

  const handleAddPage = async (page: IngestedPage) => {
    const ingested = gradeLoop ? { ...page, warnings: pageFlags(page.warnings) } : page;
    const id = newPageId();
    await putPageBlob(id, ingested.blob);
    setPageUrl(id, ingested.blob);
    setState(prev => ({
      ...prev,
      pages: renumberPages([
        ...prev.pages,
        {
          id,
          file: '',
          width: ingested.width,
          height: ingested.height,
          bytes: ingested.bytes,
          sourceName: ingested.sourceName,
          warnings: ingested.warnings,
          registration: { status: 'pending' },
          captureId: newCaptureId(),
        }
      ])
    }));
    if (isHandwritten) await runRegistration(id, ingested.blob, state.layout, ingested.warnings, isGeneric);
  };

  // Keeps the id, so the page keeps its place in the pool and its crops are
  // re-cut into the same region slots.
  const handleReplacePage = async (id: string, page: IngestedPage) => {
    const ingested = gradeLoop ? { ...page, warnings: pageFlags(page.warnings) } : page;
    await putPageBlob(id, ingested.blob);
    setPageUrl(id, ingested.blob);
    setState(prev => ({
      ...prev,
      pages: prev.pages.map(page => page.id === id
        ? {
            ...page,
            width: ingested.width,
            height: ingested.height,
            bytes: ingested.bytes,
            sourceName: ingested.sourceName,
            warnings: ingested.warnings,
            registration: { status: 'pending' },
            captureId: newCaptureId(),
          }
        : page)
    }));
    if (isHandwritten) await runRegistration(id, ingested.blob, state.layout, ingested.warnings, isGeneric);
  };

  // Rotation rewrites the stored bitmap, so width/height swap with it and the
  // autosave picks the new metadata up on the next tick. The blob itself is
  // already in IndexedDB by the time this returns.
  const handleRotatePage = async (id: string) => {
    const blob = await getPageBlob(id);
    if (!blob) {
      setStatusMessage('That page image is no longer stored in this browser: upload it again to rotate it.');
      return;
    }
    try {
      const rotated = await rotatePageBlob(blob);
      await putPageBlob(id, rotated.blob);
      setPageUrl(id, rotated.blob);
      const warnings = state.pages.find(p => p.id === id)?.warnings ?? [];
      setState(prev => ({
        ...prev,
        pages: prev.pages.map(page => page.id === id
          ? {
              ...page, width: rotated.width, height: rotated.height, bytes: rotated.bytes,
              registration: { status: 'pending' }, captureId: newCaptureId(),
            }
          : page)
      }));
      // Rotation rewrites the stored bitmap, so the transform fitted to the old
      // one is void. Re-register rather than trying to turn the map: the marks
      // are on the paper and the paper just moved.
      if (isHandwritten) await runRegistration(id, rotated.blob, state.layout, warnings, isGeneric);
    } catch (err) {
      console.error('Rotate failed', err);
      setStatusMessage('This page could not be rotated. Try retaking it.');
    }
  };

  const handleRemovePage = (id: string) => {
    // GradeLoop files (CERTIFIER 31 Dec 18:26, fault C): asked in the page, "Remove page 3?", never
    // by the browser's own box, which an in-app browser may suppress. The Assignment Maker path
    // keeps its confirm, unchanged.
    if (isGradeLoop(latestState.current.assignment)) {
      const n = latestState.current.pages.findIndex(page => page.id === id) + 1;
      if (n > 0) setRemoveAsk({ id, n });
      return;
    }
    // GUARD DIRECTION (standing rule, `CLAUDE.md`): **destructive**, fails
    // CLOSED, correct. A suppressed confirm returns false and the page is not
    // removed — the student taps Remove and nothing happens, which is annoying
    // and loses no work. Audit: `AUDIT_SS_CONFIRM_DIRECTION_2026-09-09.md`.
    if (!window.confirm("Remove this page? You can upload it again afterwards, but the answers cut from it will go with it.")) {
      return;
    }
    removePage(id);
  };

  const removePage = (id: string) => {
    void deletePageBlob(id);
    dropPageUrl(id);
    setState(prev => {
      // Crops the student photographed directly are theirs, not this page's,
      // and survive the page going away: they carry no `fromPage`. Every crop
      // that does carry this page goes with it, the registered ones and a kept
      // page's whole photo (E236) alike (CERTIFIER 31 Dec 18:26, fault A: a kept
      // page removed was left in the count, in Check as "Page 0", and in the file).
      const crops: Record<string, CropRef> = {};
      for (const crop of cropList(prev.crops)) {
        if (crop.fromPage === id && (crop.cropSource === 'registration' || crop.cropSource === 'direct_capture')) {
          void deletePageBlob(cropKey(crop.regionId));
          void deletePageBlob(fieldsKey(crop.regionId));
          continue;
        }
        crops[crop.regionId] = crop;
      }
      return { ...prev, crops, pages: renumberPages(prev.pages.filter(page => page.id !== id)) };
    });
  };

  const handleMovePage = (id: string, delta: number) => {
    setState(prev => {
      const from = prev.pages.findIndex(page => page.id === id);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= prev.pages.length) return prev;
      const pages = [...prev.pages];
      const [moved] = pages.splice(from, 1);
      pages.splice(to, 0, moved);
      return { ...prev, pages: renumberPages(pages) };
    });
  };

  // --- Review and the two recovery routes (work order section 5) ---

  const handleReviewCrop = (regionId: string, review: StudentReview) => {
    setState(prev => {
      const crop = prev.crops[regionId];
      if (!crop) return prev;
      return { ...prev, crops: { ...prev.crops, [regionId]: { ...crop, review } } };
    });
  };

  /** Generic sheet: the student chose, or changed, the problem a page is. Its parts start ticked. */
  const handleChooseProblem = (key: string, problemNumber: number) => {
    setState(prev => {
      const crops = chooseGenericProblem(prev.crops, key, problemNumber, prev.assignment?.parts ?? []);
      return crops === prev.crops ? prev : { ...prev, crops };
    });
  };

  /** Generic sheet: the student ticked or unticked one part of a page's problem. */
  const handleTogglePart = (key: string, partId: string) => {
    setState(prev => {
      const crops = toggleGenericPart(prev.crops, key, partId, prev.assignment?.parts ?? []);
      return crops === prev.crops ? prev : { ...prev, crops };
    });
  };

  /**
   * E236 (André Knoesen, 31 Dec 2026 15:31 to 15:34): the student keeps a page the app could not
   * read. Its whole photograph becomes the page's one crop, with no question yet; the student
   * names it like any other page. The page is recorded as kept (`kept_by_student`).
   */
  const handleKeepPage = async (pageId: string) => {
    const page = latestState.current.pages.find(p => p.id === pageId);
    if (!page || page.registration?.status !== 'failed') return;
    const blob = await getPageBlob(pageId);
    if (!blob) return;
    const record = keptPageCrop({ ...page, bytes: blob.size }, newCaptureId());
    await putPageBlob(cropKey(record.regionId), blob);
    setCropUrl(record.regionId, blob);
    setState(prev => ({
      ...prev,
      pages: prev.pages.map(p => p.id === pageId && p.registration
        ? { ...p, registration: { ...p.registration, keptByStudent: true } } : p),
      crops: { ...prev.crops, [record.regionId]: record },
    }));
  };

  /** Generic sheet: one tap said which single part a page is. */
  const handleLabelPage = (key: string, partId: string) => {
    setState(prev => ({ ...prev, crops: labelGenericPage(prev.crops, key, partId, prev.assignment?.parts ?? []) }));
  };

  /** Generic sheet: retake one page from its review row. Keeps its place and its label. */
  const handleRetakeGenericPage = async (pageId: string, file: File) => {
    setCropBusy(`page-${pageId}`);
    try {
      // A GradeLoop file's step 3 retake says the GradeLoop words for a photo too small (E107, order 2140).
      const result = await ingestPage(file, gradeLoop ? { tooSmall: STEPS_WORDING.tooSmall } : {});
      if (!result.page) {
        setStatusMessage(result.reason ?? 'That photo could not be used. Try taking it again.');
        return;
      }
      await handleReplacePage(pageId, result.page);
      setStatusMessage('');
    } finally {
      setCropBusy(null);
    }
  };

  /**
   * Recovery route two: the student frames just that answer and the photograph
   * **is** the crop. No registration, no rectangle, no map lookup for geometry —
   * only the map row's labels, which are what the grader needs to file it.
   *
   * This is also the route for a student with no printer, who writes on blank
   * paper and photographs each answer in turn. `crop_source` says so, because a
   * grader must not assume a direct capture came from a known rectangle on a
   * registered page.
   */
  const handleDirectCapture = async (regionId: string, file: File) => {
    const row = state.layout?.rows.find(r => r.regionId === regionId);
    if (!row) return;
    setCropBusy(regionId);
    try {
      const result = await ingestPage(file);
      if (!result.page) {
        setStatusMessage(result.reason ?? 'That photo could not be used. Try taking it again.');
        return;
      }
      await putPageBlob(cropKey(regionId), result.page.blob);
      setCropUrl(regionId, result.page.blob);
      setState(prev => ({
        ...prev,
        crops: {
          ...prev.crops,
          [regionId]: {
            regionId,
            partId: row.partId,
            pageK: row.pageK,
            isDrawing: row.isDrawing,
            maxPoints: row.maxPoints,
            cropSource: 'direct_capture',
            review: 'not_reviewed',
            qualityFlags: result.page.warnings,
            file: cropFileName(regionId),
            width: result.page.width,
            height: result.page.height,
            bytes: result.page.bytes,
            captureId: newCaptureId(),
          },
        },
      }));
      setStatusMessage('');
    } finally {
      setCropBusy(null);
    }
  };

  /**
   * Recovery route one: replace the whole page and re-cut every part on it.
   * A page the student has not photographed yet is added rather than replaced,
   * so "retake page 4" works before page 4 exists.
   */
  const handleRephotographPage = async (pageK: number, file: File) => {
    setCropBusy(`page-${pageK}`);
    try {
      const result = await ingestPage(file);
      if (!result.page) {
        setStatusMessage(result.reason ?? 'That photo could not be used. Try taking it again.');
        return;
      }
      const existing = state.pages.find(p => p.registration?.k === pageK);
      if (existing) await handleReplacePage(existing.id, result.page);
      else await handleAddPage(result.page);
      setStatusMessage('');
    } finally {
      setCropBusy(null);
    }
  };

  /** Starts a fresh submission on an assignment that has been accepted. */
  const applyAssignment = (assignment: Assignment, layout: StoredLayoutMap | null): void => {
    // The images of a GradeLoop draft are cleared with the store just below, so
    // the draft goes too: a reload must not bring it back without them.
    if (isGradeLoop(latestState.current.assignment)) localStorage.removeItem(STORAGE_KEY);
    void clearPageBlobs();
    dropAllPageUrls();
    dropAllCropUrls();
    nextLoad();
    setState(prev => ({
      ...prev, assignment, submissionData: {}, pages: [], layout, crops: {},
    }));
  };

  /**
   * GradeLoop: asks before a load replaces answers. True when it asked, and the
   * load is then the student's to allow.
   *
   * GUARD DIRECTION: **destructive**, fails CLOSED. Asked in the page, so
   * nothing but the student can answer it.
   */
  const askedToReplace = (incoming: Assignment | null, go: () => void): boolean => {
    const now = latestState.current;
    if (!asksBeforeReplacing(now.assignment, incoming, now)) return false;
    setReplaceAsk({ kind: 'replace', go });
    return true;
  };

  /**
   * The student loads ONE file: the `student/` folder of the instructor's
   * export, zipped — the same file they printed the PDF from. The zip carries
   * the spec and the geometry map together, which is what makes the stale-map
   * check possible at all.
   *
   * A bare `assignment_spec.json` still loads. Electronic assignments have no
   * map and never needed one, and every file already in circulation is a bare
   * spec, so refusing one would break them all to buy nothing.
   *
   * Since 2026-09-06 a bare spec can also BE the whole handwritten assignment:
   * the map travels inside it, gb1-encoded with everything else, so there is
   * no second file to open, choose wrongly, read, or edit. A separate
   * `layout_*.csv` still wins wherever one is present.
   */
  const handleLoadAssignment = async (file: File) => {
      // Every attempt starts clean: an accepted file must not sit under an
      // earlier refusal, and a later failure of another kind must not appear to
      // be explained by it.
      setLoadRefusal(null);
      try {
        const loaded = await loadAssignmentBundle(file);
        const raw = loaded.specText;
        // Decode if encoded by Assignment Maker (gb1:…), otherwise parse plain JSON
        const decoded = (isEncoded(raw)
          ? await decryptJson(raw)
          : JSON.parse(raw)) as unknown;

        // Path-3 wrong-app detection: if this looks like an MQ assignment
        // (has questionPool[]), redirect the student to the MQ app instead
        // of failing with a confusing parse error.
        const obj = decoded as { questionPool?: unknown; problems?: unknown };
        if (Array.isArray(obj?.questionPool) && !Array.isArray(obj?.problems)) {
          // GUARD DIRECTION: **navigational**, fails CLOSED, correct. A
          // suppressed confirm leaves the student here with the refusal
          // message rather than opening the MQ app for them.
          if (window.confirm(
            "Wrong app for this file.\n\n" +
            "The file you loaded is an MQ (multiple-choice quiz) assignment, " +
            "not a lab/homework assignment. This app handles lab and homework " +
            "submissions.\n\n" +
            "Click OK to open the MQ Student Submission app in a new tab.\n" +
            "Click Cancel to stay here and try a different file."
          )) {
            window.open(
              'https://bridgesuite.github.io/GradeBridge-MQ-Student-Submission/',
              '_blank',
              'noopener'
            );
          }
          return;
        }

        // A file that says its own format is GradeLoop's. Read by its own rules,
        // and refused in the page alone: the panel cannot be suppressed.
        if (declaresFormat(decoded)) {
          const read = readGradeLoopPackage(decoded);
          if (read.ok === false) {
            console.warn('GradeLoop package refused:', read.detail);
            setLoadRefusal(gradeLoopLoadRefusal(read));
            return;
          }
          // A handwritten file goes through the generic-page path, on the generic page's own map
          // (an Assignment File carries none); GBGEN2 pages are cut by their own row.
          const handwritten = isGradeLoopHandwritten(read.assignment);
          const accepted = handwritten ? asGenericSheet(read.assignment) : read.assignment;
          const map = handwritten ? await parseLayoutCsv(GBGEN1_MAP_CSV, GBGEN1_MAP_NAME) : null;
          const go = (): void => applyAssignment(accepted, map);
          if (!askedToReplace(accepted, go)) go();
          return;
        }

        const json = decoded as Assignment;
        // Basic validation
        if (!json.problems || !json.title || !json.courseCode) {
          throw new Error("Invalid assignment file format");
        }
        // The map: beside the spec if the bundle carried one, otherwise inside
        // it. A separate `layout_*.csv` wins, so every packet already in
        // circulation loads exactly as it does today.
        const source = chooseLayoutSource(loaded.layout, json);
        let layout: StoredLayoutMap | null = null;
        if (source) {
          layout = await parseLayoutCsv(source.text, source.name);
          if (layout.declaredLayoutId && layout.declaredLayoutId !== layout.computedLayoutId) {
            throw new LayoutMapError(
              `${source.name} says its layout id is ${layout.declaredLayoutId}, but its own ` +
              `rows come to ${layout.computedLayoutId}. The file has been edited or was not ` +
              "downloaded completely: get the assignment file again."
            );
          }
        }

        // A file that decoded cleanly can still be one this app must refuse:
        // a generic-page file whose map or parts list is wrong, or a
        // printed-sheet file with no map, which could be photographed but never
        // cropped. **Refused before anything is dropped and before any state
        // moves.** The decision, and the order the two checks run in, is in
        // `services/loadRefusal.ts`, where a test can reach it.
        //
        // The refusal goes into the page FIRST and the dialog second. Loading
        // is a constructive action and a suppressed `alert` shows nothing, so a
        // dialog alone is a refusal the student may never see: they tap a file,
        // nothing loads, and nothing says why (standing rule, `CLAUDE.md`). The
        // panel is at the top of the page and scrolls itself into view; it is
        // the one place the text is shown in the page, so the two can never
        // disagree. (The status line was tried first and could not be read.)
        const refusal = assignmentLoadRefusal(json, layout);
        if (refusal) {
          if (refusal.detail) console.warn('Generic-sheet assignment refused:', refusal.detail);
          setLoadRefusal(refusal);
          alert(refusal.message);
          return;
        }

        if (askedToReplace(json, () => applyAssignment(json, layout))) return;

        // Loading an assignment starts a fresh submission. Answers have always
        // been cleared here; pages are photographs, so ask before dropping them.
        // Asked last, once the file is known to be one this app will accept:
        // nobody should be asked to discard their pages for a load that is
        // about to be refused.
        // GUARD DIRECTION: **destructive** (it discards photographs), fails
        // CLOSED, correct. A suppressed confirm refuses the load and keeps the
        // pages. The student is stuck rather than robbed, and the status line
        // above says the load did not happen.
        if (state.pages.length > 0 && !window.confirm(
          "Loading an assignment clears your current work, including the " +
          `${state.pages.length} page image${state.pages.length === 1 ? '' : 's'} you uploaded.\n\n` +
          "Continue?"
        )) {
          return;
        }

        applyAssignment(json, layout);
      } catch (err) {
        // A bundle or map problem already says exactly what is wrong and what
        // to do about it; do not bury it under the generic advice.
        if (err instanceof BundleError || err instanceof LayoutMapError) {
          alert(err.message);
          return;
        }
        alert(
          "Invalid Assignment File\n\n" +
          "This file is not an assignment. Open the assignment file your instructor gave you.\n\n" +
          (fallOpen
            ? "If you're trying to restore your previous work, use \"Load Work\" instead."
            : "If you're trying to restore your previous work, use \"Open backup\" instead.")
        );
      }
  };

  const handleLoadDemo = () => {
    setLoadRefusal(null);
    // Load the demo assignment directly without file upload
    const go = (): void => {
      applyAssignment(DEMO_ASSIGNMENT, null);
      setStatusMessage(DEMO_LOADED_MESSAGE);
      // Clear the message after 5 seconds
      setTimeout(() => setStatusMessage(''), 5000);
    };
    if (!askedToReplace(DEMO_ASSIGNMENT, go)) go();
  };

  // The GBGEN2 phone test (coordinator 1117): the address `?test=gbgen2-photo` opens the photo-test
  // assignment, read by the same reader as any file, with nothing for the tester to pick. Once per
  // page load, and only when no assignment is open, so a reload never clears the tester's pages.
  const photoTestDone = useRef(false);
  useEffect(() => {
    if (photoTestDone.current) return;
    photoTestDone.current = true;
    const q = new URLSearchParams(window.location.search);
    if (q.get(PHOTO_TEST_QUERY.key) !== PHOTO_TEST_QUERY.value || latestState.current.assignment) return;
    const read = readGradeLoopPackage(PHOTO_TEST_ASSIGNMENT_FILE);
    if (!read.ok || !isGradeLoopHandwritten(read.assignment)) return;
    const assignment = asGenericSheet(read.assignment);
    void parseLayoutCsv(GBGEN1_MAP_CSV, GBGEN1_MAP_NAME).then(map => applyAssignment(assignment, map));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleExportWork = async (): Promise<void> => {
    if (!state.assignment) return;
    // GradeLoop: a photograph picked a moment ago belongs in the backup too.
    if (pendingImages.current.size > 0) {
      await Promise.allSettled([...pendingImages.current]);
      return latestExport.current();
    }
    const backup: BackupData = {
      submission_data: state.submissionData,
      assignment_title: state.assignment.title,
      course_code: state.assignment.courseCode,
      exported_at: new Date().toISOString(),
      version: VERSION
    };
    const fingerprint = fingerprintOf(state.assignment);
    if (fingerprint) backup.assignment_fingerprint = fingerprint;

    // A backup that omitted the pages would send a student who restores it
    // back out to re-photograph everything, so carry the bitmaps too — and the
    // crops with their sign-off state, so a restore does not send them back
    // through the review either.
    if (state.pages.length > 0 || Object.keys(state.crops).length > 0) {
      setStatusMessage('Packing your pages into the backup...');
      const images: Record<string, string> = {};
      for (const page of state.pages) {
        const pageBlob = await getPageBlob(page.id);
        if (pageBlob) images[page.id] = await blobToDataUri(pageBlob);
      }
      const cropImages: Record<string, string> = {};
      for (const regionId of Object.keys(state.crops)) {
        const cropBlob = await getPageBlob(cropKey(regionId));
        if (cropBlob) cropImages[regionId] = await blobToDataUri(cropBlob);
      }
      backup.pages = state.pages;
      backup.page_images = images;
      backup.layout = state.layout;
      backup.crops = state.crops;
      backup.crop_images = cropImages;
      setStatusMessage('');
    }

    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const fileName = `${submissionBaseName(
      `${state.assignment.courseCode}_${state.assignment.title.replace(/\s+/g, '_')}`,
      backup.exported_at,
    )}_backup.json`;
    downloadBlob(blob, fileName);
    // Nothing here knows whether the file was written — on iOS the download is
    // still behind a confirmation the student has not seen yet. Tell them what
    // to do next instead of claiming it is done.
    alert(
      "Backup file created.\n\n" +
      `File: ${fileName}\n\n` +
      "If your browser asks whether to download it, confirm. It saves wherever your " +
      "browser puts downloads: the Files app on a phone, the Downloads folder on a computer.\n\n" +
      "Keep this file somewhere safe: it is a backup of your work, not your submission."
    );
  };

  /** Puts a backup's work on screen. Every question about it has been answered. */
  const applyBackup = async (backupData: BackupData): Promise<void> => {
    // Pages, when the backup carries them. Written back into IndexedDB so
    // they behave exactly like freshly uploaded pages from here on.
    const restoredPages = Array.isArray(backupData.pages) ? backupData.pages : [];
    const restoredCrops = backupData.crops ?? {};
    if (restoredPages.length > 0 || Object.keys(restoredCrops).length > 0) {
      setStatusMessage('Restoring your pages...');
      await clearPageBlobs();
      // The store is empty now, image answers included: forget what it held, so the next
      // autosave stores them again rather than pointing at keys that are gone.
      storedImages.current.clear();
      dropAllPageUrls();
      dropAllCropUrls();
      for (const page of restoredPages) {
        const dataUri = backupData.page_images?.[page.id];
        if (!dataUri) continue;
        try {
          const pageBlob = dataUriToBlob(dataUri);
          await putPageBlob(page.id, pageBlob);
          setPageUrl(page.id, pageBlob);
        } catch (err) {
          console.error(`Could not restore page ${page.id}`, err);
        }
      }
      for (const regionId of Object.keys(restoredCrops)) {
        const dataUri = backupData.crop_images?.[regionId];
        if (!dataUri) continue;
        try {
          const cropBlob = dataUriToBlob(dataUri);
          await putPageBlob(cropKey(regionId), cropBlob);
          setCropUrl(regionId, cropBlob);
        } catch (err) {
          console.error(`Could not restore crop ${regionId}`, err);
        }
      }
      setStatusMessage('');
    }

    nextLoad();
    setState(prev => ({
      ...prev,
      submissionData: backupData.submission_data,
      pages: restoredPages.length > 0 ? renumberPages(restoredPages) : prev.pages,
      layout: backupData.layout ?? prev.layout,
      crops: Object.keys(restoredCrops).length > 0 ? restoredCrops : prev.crops,
      lastSaved: new Date().toISOString()
    }));
    alert("Work restored successfully!");
  };

  const handleLoadWork = (file: File) => {
    setLoadRefusal(null);
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const json = JSON.parse(e.target?.result as string);

        // Check if user accidentally loaded an assignment file instead of a backup
        if (json.problems && json.courseCode && !json.submission_data) {
          alert(
            "Wrong file type!\n\n" +
            "You selected an ASSIGNMENT file (used to define problems).\n\n" +
            "To restore your work, use a BACKUP file instead.\n" +
            "Backup files are named like: CourseCode_Title_backup.json\n\n" +
            (fallOpen
              ? "To load an assignment, use 'Upload assignment' in the Assignment section above."
              : "To load an assignment, use 'Open assignment file' in the Assignment section above.")
          );
          return;
        }

        // Validate backup format
        if (!json.submission_data || !json.course_code) {
          alert(
            "Invalid backup file format.\n\n" +
            (fallOpen
              ? "Make sure you're loading a backup file created by 'Save Backup'.\n"
              : "Make sure you're loading a backup file created by 'Save backup'.\n") +
            "Backup files contain your answers and are named: CourseCode_Title_backup.json"
          );
          return;
        }

        const backupData = json as BackupData;

        // GradeLoop: the fingerprint says which assignment the work answers.
        // GUARD DIRECTION: **constructive**, and it asks rather than refuses:
        // an assignment published again has a new fingerprint, and the student
        // must still be able to load their own work into it.
        const match = backupMatch(latestState.current.assignment, backupData.assignment_fingerprint);
        if (match !== 'not-gradeloop') {
          const go = (): void => { void applyBackup(backupData); };
          if (match === 'other') setReplaceAsk({ kind: 'other-backup', go });
          else if (!askedToReplace(latestState.current.assignment, go)) go();
          return;
        }

        // Coordinator 31 Dec 17:20, item 2: with no assignment open, a backup has nothing to show
        // its work on, so it is not applied and the student is told what to open first. (This was
        // a window.confirm, audit item 4: a suppressed confirm declined in silence, and an
        // accepted one said "restored" over an empty screen.)
        if (!latestState.current.assignment) {
          setLoadRefusal({ kind: 'gradeloop', message: BACKUP_NEEDS_ASSIGNMENT });
          return;
        }

        // Logic to verify course code match if assignment exists
        if (state.assignment && state.assignment.courseCode !== backupData.course_code) {
          // GUARD DIRECTION: **constructive** (same restore), fails CLOSED.
          // **Wrong side of the rule**, same as above. Audit item 5.
          if (!window.confirm(
            `Course code mismatch!\n\n` +
            `Backup is for: ${backupData.course_code}\n` +
            `Loaded assignment is: ${state.assignment.courseCode}\n\n` +
            `This backup may not match the current assignment. Continue anyway?`
          )) {
            return;
          }
        }

        await applyBackup(backupData);
      } catch (err) {
        alert(
          "Could not read file.\n\n" +
          "Make sure the file is a valid JSON backup created by this app.\n" +
          "Backup files are named: CourseCode_Title_backup.json"
        );
      }
    };
    reader.readAsText(file);
  };

  const handleClearWork = () => {
    // GUARD DIRECTION: **destructive**, fails CLOSED, correct — and this is the
    // one place two confirms fire back to back with no user action between
    // them, which is the most suppression-provoking sequence in the app. Its
    // failure mode is that nothing is deleted, which is the safe end.
    if (window.confirm("Are you sure you want to clear all work? This cannot be undone.")) {
      if (window.confirm("Really delete everything? Type 'YES' to confirm if you are unsure, or just click OK.")) {
         localStorage.removeItem(STORAGE_KEY);
         nextLoad();
         void clearPageBlobs();
         dropAllPageUrls();
         dropAllCropUrls();
         setState({
            assignment: null,
            submissionData: {},
            pages: [],
            layout: null,
            crops: {},
            viewMode: 'edit',
            lastSaved: null,
            privacyAcknowledged: true
         });
      }
    }
  };

  // Returns the raw PDF bytes, or null on error (caller handles overlay/cleanup).
  const buildPdfBytes = async (
    onPageProgress: (current: number, total: number) => void
  ): Promise<Uint8Array | null> => {
    const html2canvasLib = html2canvas;
    const jsPDFLib = jsPDF;

    const pdfContent = document.getElementById('pdf-content');
    if (!pdfContent) {
      alert("PDF content element not found. Please refresh and try again.");
      return null;
    }

    const captureWrapper = document.createElement('div');
    captureWrapper.style.cssText = 'position:fixed;left:-99999px;top:0;pointer-events:none;z-index:-9999;';
    const clone = pdfContent.cloneNode(true) as HTMLElement;
    captureWrapper.appendChild(clone);
    document.body.appendChild(captureWrapper);

    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

    try {
      const clonePages = Array.from(clone.querySelectorAll('.pdf-page')) as HTMLElement[];
      if (clonePages.length === 0) throw new Error('No pages found in PDF content');

      onPageProgress(0, clonePages.length);
      const containerRect = clone.getBoundingClientRect();
      let pdf: any = null;

      for (let i = 0; i < clonePages.length; i++) {
        onPageProgress(i + 1, clonePages.length);
        const pageEl = clonePages[i];
        const pageRect = pageEl.getBoundingClientRect();
        const cropX = pageRect.left - containerRect.left;
        const cropY = pageRect.top - containerRect.top;
        const cropW = pageRect.width;
        const cropH = pageRect.height;

        if (cropW === 0 || cropH === 0) {
          throw new Error(`Page ${i + 1} has zero dimensions (${cropW}×${cropH})`);
        }

        const canvas = await html2canvasLib(clone, {
          scale: 2,
          useCORS: true,
          scrollX: 0,
          scrollY: 0,
          x: cropX,
          y: cropY,
          width: cropW,
          height: cropH,
        });

        const pdfPageWidth = 210;
        const pdfPageHeight = canvas.width > 0
          ? (canvas.height / canvas.width) * pdfPageWidth
          : 297;

        if (!isFinite(pdfPageHeight) || pdfPageHeight <= 0) {
          throw new Error(`Page ${i + 1}: invalid canvas size ${canvas.width}×${canvas.height}`);
        }

        if (i === 0) {
          pdf = new jsPDFLib({ unit: 'mm', format: [pdfPageWidth, pdfPageHeight], orientation: 'portrait' });
        } else {
          pdf.addPage([pdfPageWidth, pdfPageHeight]);
        }

        const imgData = canvas.toDataURL('image/jpeg', 0.98);
        pdf.addImage(imgData, 'JPEG', 0, 0, pdfPageWidth, pdfPageHeight);
      }

      // **`output('arraybuffer')` returns an ArrayBuffer, not a Uint8Array**, and
      // this line used to say `as Uint8Array`, which is a cast that lies. It was
      // harmless while JSZip was the only consumer, because JSZip accepts both.
      // On 20 October 2026 `files` began hashing every entry, the hasher called
      // `.arrayBuffer()` on this value, and every electronic submission died with
      // "A.arrayBuffer is not a function". The wrapper is the fix; `entryBytes`
      // was also made total over the shapes it can receive, but a type assertion
      // that is false about the value is the defect, and it is corrected here.
      return new Uint8Array(pdf.output('arraybuffer') as ArrayBuffer);
    } finally {
      document.body.removeChild(captureWrapper);
    }
  };

  /**
   * `ack` is a parameter of the INNER function, never of the handler bound to a
   * button. Three call sites pass `handleDownloadForGradescope` directly as an
   * `onClick`, and a positional argument there would receive the click event.
   * See `DownloadAcks` for why that argument is an object.
   */
  const runSubmissionDownload = async (ack: DownloadAcks): Promise<void> => {
    if (!state.assignment) return;

    // GradeLoop: an image picked a moment ago is part of the answer. Wait for
    // it, then start again. That work ends only once the page holds the image,
    // so `latestDownload` is the download of a page that has it: there is no
    // time to guess. (It was 50 ms until 24 December 2026, and a slower page
    // handed in a submission without its photographs.)
    //
    // An image that could not be added stops here, at the line that names it: a
    // file made now would lack a photograph the student believes is in it.
    // GUARD DIRECTION: constructive, may fail CLOSED: the line is brought into
    // view, says what to do, and pressing Download again goes on without it.
    if (pendingImages.current.size > 0) {
      const ended = await Promise.allSettled([...pendingImages.current]);
      if (ended.some(e => e.status === 'rejected')) { setPackageIncomplete(ack); return; }
      const refused = ended.map(e => (e.status === 'fulfilled' ? e.value : null)).find(show => show !== null);
      if (refused) { refused(); return; }
      return latestDownload.current(ack);
    }

    // GradeLoop: an answer over its limit would be held on arrival. Named here,
    // before anything is built, and never shortened. In the page, so the
    // refusal is always seen and says what to do about it.
    const over = answersTooLong(state.assignment, state.submissionData);
    if (over.length > 0) {
      setTooLong(over);
      return;
    }

    // GradeLoop handwritten (H1, H5): a page with no part, or a part over its page maximum, would
    // be held on arrival. Stopped here, before anything is built, in the page, naming each.
    if (isGradeLoopHandwritten(state.assignment)) {
      const stops = handInStops(state.assignment, state.crops, state.pages);
      if (stops.length > 0) { setHandInStop(stops); return; }
    }

    // Phase 0: the personal-information confirmation (work order 2026-09-21
    // §6). **The one step that blocks a download**, and first, so a student who
    // has not ticked it does not wait through a PDF render to be told.
    //
    // Refused in the page, never through a dialog: a suppressed dialog would be
    // a silent refusal, and a silent refusal of a download is a zero. The panel
    // says nothing was downloaded, says why, and takes the student to the box.
    // `buildSubmissionPackage` refuses too, so this cannot be skipped by a
    // caller that forgets it.
    if (!personalInfoCurrent) {
      setPersonalInfoPrompt(true);
      return;
    }

    // Phase 1.10: refuse to build on old code. By the answer of the page's load;
    // nothing is asked here (ruling E151), so a tab left open across a deploy is
    // not caught until it is loaded again. Fails open: no answer builds.
    const fresh = await liveBuild;
    if (fresh.state === 'stale') {
      setStaleGate(true);
      return;
    }

    // Every empty or short answer, once, before the student waits for a build.
    // GUARD DIRECTION: constructive, informs and never refuses.
    const lines = unfinishedAnswers(state.assignment, state.submissionData);
    if (lines.length > 0 && !ack.unfinished) {
      setGateAcks(ack);
      setUnfinished(lines);
      return;
    }

    setPdfProgress({ active: true, phase: 'pdf', current: 0, total: 0 });
    setStatusMessage("Generating submission package...");

    try {
      // Phase 1: build the PDF — an ELECTRONIC submission only.
      //
      // A handwritten submission carries no PDF (see `submissionPackage`), so it
      // does not build one. That is not only bytes saved: rasterising the print
      // view is by far the slowest thing this handler does, and it is the step a
      // student waits through on a phone. A handwritten submission now goes
      // straight to packaging.
      let pdfBytes: Uint8Array | undefined;
      if (!isHandwritten) {
        const rendered = await buildPdfBytes((current, total) => {
          setPdfProgress({ active: true, phase: 'pdf', current, total });
          setStatusMessage(`Generating PDF... Page ${current} of ${total}`);
        });
        // No PDF means no file: say so in the page and offer to try again,
        // rather than stopping with nothing on screen (Phase 1.5).
        if (!rendered) {
          setStatusMessage('');
          setPackageIncomplete(ack);
          return;
        }
        pdfBytes = rendered;
      }

      // Phase 2 and 3: the payload and the archive.
      //
      // Both live in `services/submissionPackage` now rather than here. What
      // this handler owns is the browser: the progress overlay, the blob store
      // the bitmaps come out of, the download, and the messages. The package
      // itself is built by a function that can also be called by a test, which
      // is the only way the artefact this app exists to produce can be opened
      // and checked without a person clicking a button.
      setPdfProgress({ active: true, phase: 'packaging', current: 0, total: 0 });
      setStatusMessage("Packaging submission...");

      const built = await buildSubmissionPackage(
        {
          assignment: state.assignment,
          submissionData: state.submissionData,
          isHandwritten,
          layoutId: state.layout?.computedLayoutId ?? null,
          pages: state.pages,
          crops: state.crops,
          personalInfoConfirmation: personalInfo,
        },
        { pdfBytes, readBlob: getPageBlob, downsampleImage: gradeLoop ? redrawAnswerImage : downsampleImage },
      );
      const archive = submissionArchive(state.assignment, built.baseName);

      // Phase 2a: say what is missing, BEFORE the file is written.
      //
      // The only statement the student used to get was the `alert` below, which
      // fires after `downloadBlob` has already saved the file — by which point
      // they may have closed the tab. A completeness statement there is too late
      // to act on, so this one is here.
      //
      // Counted from the layout map, which has been in hand since the assignment
      // loaded, and against `built.entries`, which is what the archive actually
      // holds rather than what the crop record claims. See
      // `services/completeness.ts` for why neither of those is the QR.
      //
      // **It informs and never blocks.** Going back downloads nothing and leaves
      // every photograph, crop and sign-off exactly where it was; continuing
      // builds the same bytes it would have built with no gate at all.
      //
      // **This is NOT a `window.confirm`, and that is the whole design.** A
      // suppressed `confirm()` shows nothing, waits for nothing and returns
      // `false`, which the previous version read as "the student cancelled" —
      // so a student whose browser had begun ignoring dialogs tapped Download
      // and got nothing at all, permanently. Downloading is a CONSTRUCTIVE
      // action, so its guard must FAIL OPEN (standing rule, `CLAUDE.md`).
      // Rendering the choice in the page is how it fails open: nothing outside
      // the page can answer it, so there is no answer to mistake for consent.
      // On the generic sheet the parts come from the file, not the map, and a
      // part counts once the student has labelled a page with it.
      // GradeLoop's crops are named by unit, not by choice: count the choices themselves.
      const coverageEntries = isGradeLoopHandwritten(state.assignment) ? undefined : built.entries;
      const notice = isGeneric
        ? genericCompletenessNotice(
            genericCoverage(state.assignment.parts ?? [], state.crops, state.pages, coverageEntries),
            (state.assignment.parts ?? []).length, state.assignment.problems)
        : completenessNotice(
            submissionCompleteness(state.layout, state.crops, built.entries));
      if (notice && !ack.shortfall) {
        setPdfProgress({ active: false, phase: 'pdf', current: 0, total: 0 });
        setStatusMessage('');
        setGateAcks(ack);
        setShortfallGate(notice);
        return;
      }

      // Phase 2b: say which parts will be made smaller to fit, BEFORE the file
      // is written. Work item W3 task 2.
      //
      // **Read off the plan the PDF was drawn from**, not recomputed from the
      // crop record: the sentence the student reads has to describe the document
      // that is about to be downloaded, and the payload's `fixed_layout.parts`
      // is that document's own account of itself. A second computation here
      // could disagree with the PDF, and the student would be warned about a
      // part that fitted or not warned about one that did not.
      //
      // Informs and never blocks, for the same reason as the gate above: every
      // page the student photographed is in the document either way. What they
      // are being told is that two of them share a sheet, which is a legibility
      // cost they may prefer to avoid by rewriting. Generic sheet only, because
      // nothing else carries a fixed layout.
      const fit = fitNoticeFromPayload(built.submissionJson);
      if (fit && !ack.fit) {
        setPdfProgress({ active: false, phase: 'pdf', current: 0, total: 0 });
        setStatusMessage('');
        setGateAcks(ack);
        setFitGate(fit);
        return;
      }

      const zipBlob = await built.zip.generateAsync({
        type: 'blob', ...SUBMISSION_ZIP_OPTIONS, mimeType: archive.mimeType,
      });

      // Phase 1.6: read back the archive about to be saved, before the student
      // is told to upload it. It informs and never blocks, so a check that
      // cannot run is no reason to withhold the file.
      const checked = await checkBuiltSuitcase(zipBlob, isGeneric).catch(() => null);

      if (gradeLoop) {
        // Every photograph counted in the archive itself. One that is missing
        // means no file, and the page says to try again. So does a count that
        // could not be made: a file nobody could count is not called complete.
        // GUARD DIRECTION: constructive, may fail CLOSED: the panel is in the
        // page and offers to try again, and the work is saved.
        const short = await unitsShortOfImages(zipBlob, imagesExpected(gradeLoop, state.submissionData))
          .catch((err: unknown) => { throw packageIncompleteError(`the images in it could not be counted (${String(err)}).`); });
        if (short.length > 0) throw packageIncompleteError(`images are missing from ${short.join(', ')}.`);

        // The last look, with nothing awaited between it and the file: if the
        // student added or changed an answer while this was built, what was
        // built is old. Start again; the changed answers are confirmed again.
        const now = latestState.current;
        if (pendingImages.current.size > 0 || now.submissionData !== state.submissionData || now.assignment !== state.assignment) {
          setStatusMessage('');
          return latestDownload.current(ack);
        }
      }

      downloadBlob(zipBlob, archive.fileName);
      if (checked) setSelfCheck(checked);
      // The attempt is over, so the acknowledgements it carried expire with it.
      setGateAcks(NO_ACKS);

      // One done panel and nothing else (clarity review, finding 4): no status line repeating it.
      setStatusMessage('');
      // T3 (work order of 31 December 2026): in the page, never a browser `alert`, which some
      // browsers suppress and which an in-app browser may never show. The same words as the alert
      // had; the first two lines in view, the rest behind "More" (bare bones, 31 Dec 13:50).
      setDownloadDone(gradeLoop ? {
        // GradeLoop files: the coordinator's E107 words (31 Dec 18:46). The heading names the file;
        // a handwritten file says how many pages it holds, as the app read them back from it.
        fileName: archive.fileName,
        heading: DOWNLOAD_DONE_WORDING.saved(archive.fileName),
        lines: [
          ...(typeof checked?.handedIn === 'number' ? [DOWNLOAD_DONE_WORDING.hasPages(checked.handedIn)] : []),
          DOWNLOAD_DONE_WORDING.handIn,
        ],
        more: [DOWNLOAD_DONE_WORDING.where],
      } : {
        fileName: archive.fileName,
        lines: [
          gradeLoop ? GRADELOOP_WORDING.downloadSubmit
            : 'Submit this ZIP file as your instructor has told you to, for example by uploading it to your course\'s assignment page.',
          'Check you have the file before you close this page.',
        ],
        more: [
          'If your browser asks whether to download it, confirm. It saves wherever your browser puts downloads: the Files app on a phone, the Downloads folder on a computer.',
          // **A handwritten submission contains no PDF of typed answers**: see the note this line
          // carried in the alert, and `submissionPackage`.
          isHandwritten
            ? 'This ZIP contains your page photographs, the answers cut from them, and your submission data.'
            : gradeLoop ? GRADELOOP_WORDING.downloadContents
            : 'This ZIP contains your PDF and submission data.',
        ],
      });
      setTimeout(() => setStatusMessage(''), 6000);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("Submission package error:", error);
      // The builder's own refusal of an unconfirmed package. The check above
      // should have caught it first; if it did not, the student still gets the
      // in-page panel and its way through, not an error to retry.
      if (error instanceof Error && error.name === PERSONAL_INFO_UNCONFIRMED) {
        setStatusMessage('');
        setPersonalInfoPrompt(true);
      } else if (error instanceof Error && error.name === ANSWER_TOO_LONG) {
        setStatusMessage('');
        setTooLong(answersTooLong(state.assignment, state.submissionData));
      } else if (error instanceof Error && error.name === PACKAGE_INCOMPLETE) {
        // The answers PDF or `fixed_layout` (or the electronic PDF) did not
        // build, and the builder handed back no archive: nothing was saved.
        // Said in the page, with a way to try again (Phase 1.5).
        setStatusMessage('');
        setPackageIncomplete(ack);
      } else {
        setStatusMessage("Error generating submission.");
        // T3: in the page, never a browser `alert`; the same words.
        setDownloadError(msg);
      }
    } finally {
      setPdfProgress({ active: false, phase: 'pdf', current: 0, total: 0 });
    }
  };

  /** The download and the backup as the latest render has them, for one that had to wait. */
  const latestDownload = useRef(runSubmissionDownload);
  latestDownload.current = runSubmissionDownload;
  const latestExport = useRef(handleExportWork);
  latestExport.current = handleExportWork;

  // GradeLoop: "Your submission file is complete" is about the answers as they
  // were. Once one changes, it no longer is, so it does not stay up.
  useEffect(() => {
    if (isGradeLoop(latestState.current.assignment)) { setSelfCheck(null); setDownloadDone(null); }
  }, [state.submissionData]);

  /** What the buttons call. Zero-arg, so an event can never become the flag. */
  const handleDownloadForGradescope = (): void => { void runSubmissionDownload(NO_ACKS); };

  /**
   * The student chose to hand in what they have.
   *
   * **The package is rebuilt rather than held.** Keeping the first build in a
   * ref would be faster and would be wrong: the archive is what the check was
   * computed against, and anything that changed while the gate was up would
   * download stale. Rebuilding re-reads every crop, so what is written is what
   * exists at the moment of the download. The acknowledgement is passed for
   * this one run and never stored, so a shortfall that appears between the two
   * builds still gates.
   */
  const handleDownloadAnyway = (): void => {
    const next = { ...gateAcks, shortfall: true };
    setShortfallGate(null);
    setGateAcks(next);
    void runSubmissionDownload(next);
  };

  const handleGoBackToAnswers = (): void => {
    setShortfallGate(null);
    if (isGradeLoop(latestState.current.assignment)) setGlStep(isGradeLoopHandwritten(latestState.current.assignment) ? 2 : 3);
    setGateAcks(NO_ACKS);
    setStatusMessage('Nothing was downloaded. Your work is all still here.');
    setTimeout(() => setStatusMessage(''), 8000);
  };

  const handleDownloadUnfinished = (): void => {
    const next = { ...gateAcks, unfinished: true };
    setUnfinished(null);
    setGateAcks(next);
    void runSubmissionDownload(next);
  };

  /** To the answers, also from the preview, where nothing can be typed. */
  const handleGoBackToFinish = (): void => {
    setUnfinished(null);
    setState(s => (s.viewMode === 'edit' ? s : { ...s, viewMode: 'edit' }));
    handleGoBackToAnswers();
    // The answers to finish are on the Answer step.
    setGlStep(2);
  };

  /**
   * The student accepted the fitting. Rebuilt rather than held, for the reason
   * above: the plan the warning was computed from is the plan of a document that
   * no longer exists once anything changes, and what is downloaded has to be
   * what exists now.
   */
  const handleAcceptFit = (): void => {
    const next = { ...gateAcks, fit: true };
    setFitGate(null);
    setGateAcks(next);
    void runSubmissionDownload(next);
  };

  const handleGoBackToRewrite = (): void => {
    setFitGate(null);
    setGateAcks(NO_ACKS);
    setStatusMessage('Nothing was downloaded. Your work is all still here.');
    setTimeout(() => setStatusMessage(''), 8000);
  };

  const acceptPrivacy = () => {
    localStorage.setItem(PRIVACY_KEY, 'true');
    setState(s => ({ ...s, privacyAcknowledged: true }));
    setShowPrivacyModal(false);
  };

  // Below lg the shell is one long document scroll: the sidebar stacks on top
  // and the content follows it. Pinning the shell to the viewport height at
  // every width (as `h-screen overflow-hidden` used to) let the sidebar's
  // `h-full` claim the whole screen, squeezing the content pane — and with it
  // the page uploader — to zero height on phones.
  return (
    // The outer shell is a column at every width so the refusal panel can sit
    // ABOVE both columns on a wide screen, not inside one of them. The inner
    // shell below is what the outer one used to be: the sidebar stacked on the
    // content on a phone, side by side and pinned to the viewport from lg up.
    <div className="flex min-h-screen flex-col bg-gray-50 font-sans lg:h-screen lg:overflow-hidden">

      {/* Phase 1.10: this tab is older than the live build. */}
      {staleOnLoad && (
        <div className="bg-blue-50 border-b border-blue-200 px-4 py-3 text-sm text-slate-800 flex flex-wrap items-center gap-3" role="status" data-stale-banner>
          <span className="flex-1 min-w-0">{FRESHNESS_WORDING.message}</span>
          <button
            type="button"
            onClick={reloadKeepingWork}
            className="min-h-[44px] px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium"
          >
            {FRESHNESS_WORDING.reload}
          </button>
        </div>
      )}

      {/* The completeness gate. In the page, never a dialog — see the component. */}
      {shortfallGate && (
        <CompletenessGate
          notice={shortfallGate}
          onDownloadAnyway={handleDownloadAnyway}
          onGoBack={handleGoBackToAnswers}
        />
      )}

      {/* Electronic: answers empty, or short of the words asked for. */}
      {unfinished && (
        <UnfinishedAnswers lines={unfinished} onGoBack={handleGoBackToFinish} onDownloadAnyway={handleDownloadUnfinished} />
      )}

      {/* The fitting gate. In the page, never a dialog — see the component. */}
      {fitGate && (
        <FitGate
          notice={fitGate}
          onDownloadAnyway={handleAcceptFit}
          onGoBack={handleGoBackToRewrite}
        />
      )}

      {/* A newer build is live: nothing was built; Reload keeps the work. */}
      {staleGate && (
        <StaleVersion onReload={reloadKeepingWork} onClose={() => setStaleGate(false)} />
      )}

      {/* The app's reading of the file it just saved: complete, or what is wrong. */}
      {(selfCheck || downloadDone) && (
        <SelfCheckPanel
          result={selfCheck}
          download={downloadDone}
          gradeLoop={!!gradeLoop}
          onClose={() => { setSelfCheck(null); setDownloadDone(null); }}
        />
      )}

      {/* T3: an unexpected error while building; nothing was saved. */}
      {downloadError !== null && (
        <GradeLoopPanel
          heading="There was an error generating your submission"
          body={downloadError}
          items={['Please refresh the page and try again.']}
          safe={{ label: 'Close', onClick: () => setDownloadError(null) }}
        />
      )}

      {/* The submission file could not be made whole; nothing was saved. */}
      {packageIncomplete && (
        <PackageIncomplete
          onTryAgain={() => { const again = packageIncomplete; setPackageIncomplete(null); void runSubmissionDownload(again); }}
          onClose={() => setPackageIncomplete(null)}
        />
      )}

      {/* Download pressed before the personal-information box was ticked. */}
      {personalInfoPrompt && !gradeLoop && (
        <PersonalInfoRequired
          onGoToConfirmation={goToPersonalInfoConfirmation}
          onClose={() => setPersonalInfoPrompt(false)}
        />
      )}
      {/* A GradeLoop file: the box is beside Download on step 4; the words ruled 1 Jan 07:42 (0744). */}
      {personalInfoPrompt && gradeLoop && (
        <GradeLoopPersonalInfoRequired
          onGoToConfirmation={goToPersonalInfoConfirmation}
          onClose={() => setPersonalInfoPrompt(false)}
        />
      )}

      {/* GradeLoop: a typed answer is over its limit; nothing was built. */}
      {tooLong && (
        <GradeLoopPanel
          heading={GRADELOOP_WORDING.tooLongHeading}
          body={GRADELOOP_WORDING.tooLongBody}
          items={tooLong.map(u => GRADELOOP_WORDING.tooLongUnit(u.name, u.characters, u.limit))}
          safe={{ label: GRADELOOP_WORDING.tooLongClose, onClick: () => { setTooLong(null); setGlStep(2); } }}
        />
      )}

      {/* GradeLoop handwritten: a page with no part, or a part over its maximum; nothing was built. */}
      {handInStop && (
        <GradeLoopPanel
          heading={HAND_IN_STOP_WORDING.heading}
          body={HAND_IN_STOP_WORDING.body}
          items={handInStop}
          safe={{ label: HAND_IN_STOP_WORDING.close, onClick: () => { setHandInStop(null); setGlStep(2); } }}
        />
      )}

      {/* GradeLoop: "Remove page 3?", in the page (fault C). Cancel is the safe way back. */}
      {removeAsk && (
        <GradeLoopPanel
          heading={STEPS_WORDING.removeAsk(removeAsk.n)}
          safe={{ label: STEPS_WORDING.cancel, onClick: () => setRemoveAsk(null) }}
          other={{ label: STEPS_WORDING.remove, onClick: () => { const { id } = removeAsk; setRemoveAsk(null); removePage(id); } }}
        />
      )}

      {/* GradeLoop: this load would replace the student's answers. */}
      {replaceAsk && (
        <GradeLoopPanel
          heading={replaceAsk.kind === 'replace' ? GRADELOOP_WORDING.replaceHeading : GRADELOOP_WORDING.otherBackupHeading}
          body={replaceAsk.kind === 'replace' ? GRADELOOP_WORDING.replaceBody : GRADELOOP_WORDING.otherBackupBody}
          safe={{
            label: replaceAsk.kind === 'replace' ? GRADELOOP_WORDING.replaceNo : GRADELOOP_WORDING.otherBackupNo,
            onClick: () => setReplaceAsk(null),
          }}
          other={{
            label: replaceAsk.kind === 'replace' ? GRADELOOP_WORDING.replaceYes : GRADELOOP_WORDING.otherBackupYes,
            onClick: () => { const { go } = replaceAsk; setReplaceAsk(null); go(); },
          }}
        />
      )}

      {/* Submission Generation Overlay */}
      {pdfProgress.active && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/75 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl p-8 flex flex-col items-center gap-5 w-80 text-center">
            {/* Spinner */}
            <svg className="animate-spin w-12 h-12 text-blue-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 00-8 8h4z" />
            </svg>
            <div>
              <p className="text-gray-900 font-semibold text-lg">
                {pdfProgress.phase === 'packaging' ? 'Packaging Submission' : 'Generating PDF'}
              </p>
              <p className="text-gray-500 text-sm mt-1">Please wait: do not close this tab</p>
            </div>
            {/* Step indicators */}
            <div className="w-full flex items-center gap-2 text-xs">
              <div className={`flex-1 flex items-center gap-1.5 px-2 py-1.5 rounded ${pdfProgress.phase === 'pdf' ? 'bg-blue-50 text-blue-700 font-semibold' : 'bg-green-50 text-green-700'}`}>
                <span>{pdfProgress.phase === 'pdf' ? '⏳' : '✓'}</span>
                <span>Rendering PDF</span>
              </div>
              <div className="text-gray-300">→</div>
              <div className={`flex-1 flex items-center gap-1.5 px-2 py-1.5 rounded ${pdfProgress.phase === 'packaging' ? 'bg-blue-50 text-blue-700 font-semibold' : 'bg-gray-50 text-gray-400'}`}>
                <span>{pdfProgress.phase === 'packaging' ? '⏳' : '○'}</span>
                <span>{gradeLoop ? GRADELOOP_WORDING.building : 'Building ZIP'}</span>
              </div>
            </div>
            {pdfProgress.phase === 'pdf' && pdfProgress.total > 0 && (
              <>
                <div className="w-full bg-gray-200 rounded-full h-2.5">
                  <div
                    className="bg-blue-600 h-2.5 rounded-full transition-all duration-300"
                    style={{ width: `${Math.round((pdfProgress.current / pdfProgress.total) * 100)}%` }}
                  />
                </div>
                <p className="text-gray-600 text-sm font-medium">
                  Page {pdfProgress.current} of {pdfProgress.total}
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {/* Why the last assignment file was refused: the top of the page at
          every width, scrolled into view when it appears. */}
      {loadRefusal && <LoadRefusalPanel ref={loadRefusalRef} message={loadRefusal.message} />}

      <div className="flex flex-1 flex-col lg:min-h-0 lg:flex-row lg:overflow-hidden">

      {/* Mobile Warning Banner — in flow on a phone, where a fixed banner
          would sit on top of the sidebar header and hide the version line.
          Fixed from lg up, where it is one line and the header clears it.
          A handwritten assignment is photographed on the phone, so the
          desktop advice is wrong there; anything else — including no
          assignment loaded yet — keeps it. */}
      {showMobileBanner && (
        <div className="w-full lg:fixed lg:top-0 lg:left-0 lg:right-0 bg-amber-500 text-amber-950 p-3 z-50 shadow-lg">
          <div className="flex items-center justify-between gap-3 max-w-4xl mx-auto">
            <div className="flex items-center gap-3">
              {isHandwritten
                ? <Smartphone className="w-5 h-5 flex-shrink-0" />
                : <Monitor className="w-5 h-5 flex-shrink-0" />}
              <p className="text-sm font-medium">
                {isHandwritten
                  ? 'Your phone is the right device for this. Photograph your handwritten pages right here. One note: files you save or download land in your Downloads or Files app, so that is where to look for them.'
                  : 'For the best experience, use a desktop or laptop. Files you download can be hard to find on mobile.'}
              </p>
            </div>
            <button
              onClick={() => setShowMobileBanner(false)}
              className="p-1 hover:bg-amber-600 rounded transition-colors flex-shrink-0"
              aria-label="Dismiss"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Sidebar */}
      <Sidebar
        state={state}
        afterContentOnPhone={!!state.assignment}
        onLoadAssignment={handleLoadAssignment}
        onLoadDemo={handleLoadDemo}
        onLoadWork={handleLoadWork}
        onClearWork={handleClearWork}
        onToggleView={() => setState(s => ({ ...s, viewMode: s.viewMode === 'edit' ? 'print' : 'edit' }))}
        onDownloadForGradescope={handleDownloadForGradescope}
        statusMessage={statusMessage}
      />

      {/* Main Content */}
      <div className="flex-1 lg:overflow-y-auto relative scroll-smooth" id="main-scroll">
        
        {/* Edit Mode View */}
        {state.viewMode === 'edit' && (
          <div className="max-w-4xl mx-auto p-6 lg:p-12 pb-action-bar">
            {!state.assignment ? (
              <div className="flex flex-col items-center justify-center min-h-[60vh] text-center text-gray-400 py-8">
                <h2 className="text-xl font-semibold text-gray-600 mb-6">
                  Welcome: let's get started
                </h2>

                {/* How-To Guide */}
                <div className="max-w-lg mb-8 text-left bg-blue-50 border border-blue-200 rounded-lg p-5 shadow-sm">
                  <h3 className="font-bold text-blue-800 mb-3 text-center">How to Submit Your Assignment</h3>
                  <ol className="space-y-3 text-sm text-blue-900">
                    <li className={`flex items-start gap-3 p-2 rounded ${state.assignment ? 'bg-green-50' : 'bg-blue-100'}`}>
                      <span className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center flex-shrink-0 ${state.assignment ? 'bg-green-500 text-white' : 'bg-blue-600 text-white animate-pulse'}`}>1</span>
                      <span>{HOME_WORDING.howTo[0]}</span>
                    </li>
                    <li className="flex items-start gap-3 p-2 rounded bg-gray-50">
                      <span className="w-6 h-6 rounded-full bg-gray-400 text-white text-xs font-bold flex items-center justify-center flex-shrink-0">2</span>
                      <span>{HOME_WORDING.howTo[1]}</span>
                    </li>
                    <li className="flex items-start gap-3 p-2 rounded bg-gray-50">
                      <span className="w-6 h-6 rounded-full bg-gray-400 text-white text-xs font-bold flex items-center justify-center flex-shrink-0">3</span>
                      <span>{HOME_WORDING.howTo[2]}</span>
                    </li>
                  </ol>
                  <div className="mt-4 p-2 bg-amber-50 border border-amber-200 rounded text-xs text-amber-800">
                    <strong>Tip:</strong> Your work auto-saves in this browser. Use "Save backup" to keep a copy you can restore later.
                  </div>
                </div>

                <div className="flex flex-col items-center gap-3">
                    {/* The main button opens the assignment file; the demo sits below it, in a
                        plain style, so it is not opened by mistake (clarity review, finding 12;
                        coordinator 31 Dec). DRAFT button words (E107). */}
                    <input
                      ref={homeFileRef} type="file" className="hidden" data-home-open
                      onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void handleLoadAssignment(f); }}
                    />
                    <button
                      type="button"
                      onClick={() => homeFileRef.current?.click()}
                      className="flex items-center gap-2 px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-lg shadow-lg font-bold"
                    >
                      {HOME_WORDING.open}
                    </button>
                    {/* The demo as a text link (coordinator 31 Dec 18:46, E107). */}
                    <button
                      type="button"
                      onClick={handleLoadDemo}
                      className="px-2 py-2 text-blue-700 underline font-medium"
                      data-home-demo
                    >
                      {HOME_WORDING.demo}
                    </button>
                    <p className="text-xs text-gray-400 max-w-xs">
                      Try a sample homework with typed answers, math and photos.
                    </p>
                  </div>
              </div>
            ) : gradeLoop ? (
              // Every GradeLoop file, typed and handwritten: the step-by-step screens (work order
              // of 31 December 2026, T6; the coordinator's scope change of 13:48). The same
              // handlers as the screens below; the Assignment Maker path never comes here.
              <GradeLoopSteps
                assignment={gradeLoop}
                step={glStep}
                onStep={setGlStep}
                submissionData={state.submissionData}
                answerNotice={asksForImages(gradeLoop) ? <InAppBrowserNotice gradeLoop /> : null}
                questions={<>
                  {state.assignment.problems.map((problem, idx) => (
                    <ProblemRenderer
                      key={`${loadSerial}-${idx}`}
                      genericSheet={isGeneric}
                      problem={problem}
                      problemIndex={idx}
                      submissionData={state.submissionData}
                      onSubmissionChange={handleSubmissionChange}
                      gradeLoop
                      onAnswerUpdate={updateAnswer}
                      onImagePending={trackPendingImage}
                      onPaper={glOnPaper}
                    />
                  ))}
                  {gradeLoop.reference && (
                    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 mb-8">
                      <h2 className="text-lg font-bold text-slate-800 mb-3">{GRADELOOP_WORDING.referenceHeading}</h2>
                      <div className="prose max-w-none text-gray-800">
                        <LatexContent content={gradeLoop.reference} />
                      </div>
                    </div>
                  )}
                </>}
                pages={state.pages}
                pageUrls={pageUrls}
                crops={state.crops}
                cropUrls={cropUrls}
                onAddPage={handleAddPage}
                onReplacePage={handleReplacePage}
                onRemovePage={handleRemovePage}
                onMovePage={handleMovePage}
                onRotatePage={handleRotatePage}
                onKeepPage={handleKeepPage}
                onLabel={handleLabelPage}
                onReview={handleReviewCrop}
                onRetakePage={handleRetakeGenericPage}
                busy={cropBusy}
                personalInfo={{
                  confirmed: personalInfoCurrent,
                  stale: personalInfo !== null && !personalInfoCurrent,
                  onChange: handlePersonalInfoChange,
                }}
                onDownload={handleDownloadForGradescope}
                onSaveBackup={handleExportWork}
              />
            ) : (
              <>
                 <div className="mb-8 border-b border-gray-200 pb-6">
                    <div className="text-sm font-bold text-blue-800 uppercase tracking-wide mb-1">{state.assignment.courseCode}</div>
                    <h1 className="text-3xl font-serif font-bold text-gray-900 mb-4">{state.assignment.title}</h1>
                    {state.assignment.preamble && (
                        <div className="bg-blue-50 p-4 rounded-lg border border-blue-100 text-blue-900 text-sm leading-relaxed">
                            <strong>Instructions:</strong> {gradeLoop ? <LatexContent content={state.assignment.preamble} /> : state.assignment.preamble}
                        </div>
                    )}
                 </div>

                 {/* Handwritten assignments answer on paper: the pages are the
                     submission, so the page pool leads. Electronic assignments
                     never reach this branch and are untouched. */}
                 {isHandwritten && (
                   <PageUploader
                     pages={state.pages}
                     pageUrls={pageUrls}
                     onAddPage={handleAddPage}
                     onReplacePage={handleReplacePage}
                     onRemovePage={handleRemovePage}
                     onMovePage={handleMovePage}
                     onRotatePage={handleRotatePage}
                     genericSheet={isGeneric}
                     acceptGbgen2={isGradeLoopHandwritten(state.assignment)}
                   />
                 )}

                 {/* The review step. Every crop, every time, before submission —
                     not optional and not collapsible. It appears as soon as the
                     map is loaded, so a student sees the empty list of parts
                     they have to fill before they start photographing. */}
                 {/* The generic answer page: the same review, and it is also
                     where the student says which part each page is. It lists
                     pages, not map regions, so it appears once there are any. */}
                 {isHandwritten && isGeneric && (
                   <PageLabeller
                     parts={state.assignment.parts ?? []}
                     problems={state.assignment.problems}
                     crops={state.crops}
                     cropUrls={cropUrls}
                     pages={state.pages}
                     onLabel={handleLabelPage}
                     oneChoice={isGradeLoopHandwritten(state.assignment)}
                   />
                 )}
                 {isHandwritten && isGeneric && state.pages.length > 0 && (
                   <GenericPageReview
                     parts={state.assignment.parts ?? []}
                     problems={state.assignment.problems}
                     crops={state.crops}
                     cropUrls={cropUrls}
                     pages={state.pages}
                     onChooseProblem={handleChooseProblem}
                     onTogglePart={handleTogglePart}
                     onReview={handleReviewCrop}
                     onRetakePage={handleRetakeGenericPage}
                     busy={cropBusy}
                     oneChoice={isGradeLoopHandwritten(state.assignment)}
                     onLabel={handleLabelPage}
                   />
                 )}
                 {isHandwritten && !isGeneric && state.layout && (
                   <CropReview
                     layout={state.layout}
                     crops={state.crops}
                     cropUrls={cropUrls}
                     pages={state.pages}
                     onReview={handleReviewCrop}
                     onDirectCapture={handleDirectCapture}
                     onRephotographPage={handleRephotographPage}
                     busy={cropBusy}
                   />
                 )}

                 {/* The personal-information confirmation, once, where the
                     student has just looked at every answer: after the crops on
                     the handwritten path, after the problems on the electronic
                     one. Work order 2026-09-21 §6. */}
                 {isHandwritten && (
                   <PersonalInfoConfirmation
                     confirmed={personalInfoCurrent}
                     stale={personalInfo !== null && !personalInfoCurrent}
                     onChange={handlePersonalInfoChange}
                   />
                 )}


                 <div>
                   {state.assignment.problems.map((problem, idx) => (
                     <ProblemRenderer
                       key={gradeLoop ? `${loadSerial}-${idx}` : idx}
                       genericSheet={isGeneric}
                       problem={problem}
                       problemIndex={idx}
                       submissionData={state.submissionData}
                       onSubmissionChange={handleSubmissionChange}
                       gradeLoop={gradeLoop !== null}
                       onAnswerUpdate={gradeLoop ? updateAnswer : undefined}
                       onImagePending={gradeLoop ? trackPendingImage : undefined}
                       onPaper={gradeLoop ? glOnPaper : undefined}
                     />
                   ))}
                 </div>

                 {/* GradeLoop: reference material, after the last question. */}
                 {gradeLoop?.reference && (
                   <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 mb-8">
                     <h2 className="text-lg font-bold text-slate-800 mb-3">{GRADELOOP_WORDING.referenceHeading}</h2>
                     <div className="prose max-w-none text-gray-800">
                       <LatexContent content={gradeLoop.reference} />
                     </div>
                   </div>
                 )}

                 {!isHandwritten && (
                   <PersonalInfoConfirmation
                     confirmed={personalInfoCurrent}
                     stale={personalInfo !== null && !personalInfoCurrent}
                     onChange={handlePersonalInfoChange}
                   />
                 )}

                 {/* Floating Bottom Bar — wraps to two rows on a phone rather
                     than letting the buttons spill outside the bar. */}
                 <div className="fixed bottom-0 left-0 right-0 lg:left-[320px] bg-gradient-to-t from-slate-900 to-slate-800 border-t border-slate-700 shadow-2xl z-40 min-h-[5rem] flex items-center pb-safe">
                   <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 max-w-3xl mx-auto w-full px-4 py-3">
                     <button
                       onClick={handleExportWork}
                       className="py-2 px-3 bg-slate-700 hover:bg-slate-600 text-white rounded-lg font-medium flex items-center justify-center gap-2 transition-all text-sm"
                     >
                       <Save className="w-4 h-4" />
                       Save Backup
                     </button>
                     <p className="hidden sm:block text-amber-300 text-xs font-medium px-1 text-center">
                       Ready to submit?
                     </p>
                     <button
                       onClick={handleDownloadForGradescope}
                       className="py-3 px-5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold flex items-center justify-center gap-2 transition-all shadow-xl"
                     >
                       <Download className="w-5 h-5" />
                       Download submission
                     </button>
                     <button
                       onClick={() => setState(s => ({ ...s, viewMode: 'print' }))}
                       className="py-2 px-3 bg-slate-700 hover:bg-slate-600 text-white rounded-lg font-medium flex items-center justify-center gap-2 transition-all text-sm"
                     >
                       <ChevronLeft className="w-4 h-4 rotate-180" />
                       Preview
                     </button>
                   </div>
                 </div>
              </>
            )}
          </div>
        )}

        {/* Print Preview Mode — always rendered so html2canvas can capture #pdf-content
            from edit mode. When not in print mode, fixed off-screen so it is invisible
            and non-interactive but still laid out by the browser. */}
        <div
          className="flex flex-col bg-gray-500 min-h-full"
          style={state.viewMode !== 'print' ? { position: 'fixed', left: '-99999px', top: 0, width: '210mm', pointerEvents: 'none', zIndex: -1 } : {}}
        >
           {state.assignment && (
               <>
                   {/* Scrollable Preview Area */}
                   <div className="flex-1 overflow-y-auto p-8 pb-action-bar flex justify-center">
                       <div className="shadow-2xl">
                           <PrintView
                             assignment={state.assignment}
                             submissionData={state.submissionData}
                             handwrittenPageCount={isHandwritten ? state.pages.length : undefined}
                           />
                       </div>
                   </div>

                   {/* Fixed Download Bar - Always visible at bottom */}
                   <div className="fixed bottom-0 left-0 right-0 lg:left-[320px] bg-gradient-to-t from-slate-900 to-slate-800 border-t border-slate-700 shadow-2xl z-40 min-h-[5rem] flex items-center pb-safe">
                     <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 max-w-3xl mx-auto w-full px-4 py-3">
                       <button
                         onClick={() => setState(s => ({ ...s, viewMode: 'edit' }))}
                         className="py-2 px-3 bg-slate-700 hover:bg-slate-600 text-white rounded-lg font-medium flex items-center justify-center gap-2 transition-all text-sm"
                       >
                         <ChevronLeft className="w-4 h-4" />
                         Back
                       </button>
                       <button
                         onClick={handleDownloadForGradescope}
                         className="py-3 px-5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold flex items-center justify-center gap-2 transition-all shadow-xl"
                       >
                         <Download className="w-5 h-5" />
                         Download submission
                       </button>
                     </div>
                   </div>
               </>
           )}
        </div>

      </div>

      </div>

      {/* Privacy Modal */}
      {showPrivacyModal && <PrivacyNotice onAccept={acceptPrivacy} />}
    </div>
  );
};

export default App;