/**
 * answerStore.ts: where a GradeLoop assignment's image answers are kept
 * between visits.
 *
 * The autosaved draft goes into the browser's small store, about five million
 * characters for everything. Eight photographs and the largest package are
 * more than that, and then NOTHING is saved, the typed answers included. So the
 * images go to the larger store (`pageStore.ts`), and the draft holds a short
 * reference in the place of each.
 *
 * In memory an answer is unchanged: it holds the images themselves. Only the
 * saved draft has references, so nothing else in the app knows of them.
 *
 * An image the larger store did not take stays in the draft as it is. That is
 * no worse than before, and it is never dropped in silence.
 */

import type { SubmissionData } from '../types';
import { blobToDataUri, dataUriToBlob } from '../imageIngest';

const REFERENCE = 'stored-image:';
/** Its own prefix, because photographed pages share the store. */
const KEY_PREFIX = 'answer_';

/** Each image known to be in the larger store, and its key there. */
export type StoredImages = Map<string, string>;

const newKey = (): string =>
  `${KEY_PREFIX}${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

const mapImages = (data: SubmissionData, change: (image: string) => string): SubmissionData =>
  Object.fromEntries(Object.entries(data).map(([id, answer]) => [
    id, answer?.imageAnswers ? { ...answer, imageAnswers: answer.imageAnswers.map(change) } : answer,
  ]));

const imagesIn = (data: SubmissionData): string[] =>
  Object.values(data).flatMap(answer => answer?.imageAnswers ?? []);

/** Puts every image not yet stored into the larger store. `put` says whether it is really there. */
export const storeNewImages = async (
  data: SubmissionData, stored: StoredImages, put: (key: string, blob: Blob) => Promise<boolean>,
): Promise<void> => {
  for (const image of new Set(imagesIn(data))) {
    if (stored.has(image)) continue;
    const key = newKey();
    try {
      if (await put(key, dataUriToBlob(image))) stored.set(image, key);
    } catch (err) {
      console.error('An image was not moved to the larger store', err);
    }
  }
};

/** The answers as the draft keeps them. */
export const withReferences = (data: SubmissionData, stored: StoredImages): SubmissionData =>
  mapImages(data, image => {
    const key = stored.get(image);
    return key ? `${REFERENCE}${key}` : image;
  });

/** Forgets the stored images no answer holds any more, and returns their keys, to delete. */
export const forgetUnused = (data: SubmissionData, stored: StoredImages): string[] => {
  const used = new Set(imagesIn(data));
  const unused = [...stored].filter(([image]) => !used.has(image));
  for (const [image] of unused) stored.delete(image);
  return unused.map(([, key]) => key);
};

/** The answers from a draft, images back in place. `missing` counts those the store no longer has. */
export const restoreImages = async (
  data: SubmissionData, stored: StoredImages, get: (key: string) => Promise<Blob | null>,
): Promise<{ data: SubmissionData; missing: number }> => {
  const found = new Map<string, string>();
  let missing = 0;
  for (const reference of imagesIn(data)) {
    if (!reference.startsWith(REFERENCE) || found.has(reference)) continue;
    const key = reference.slice(REFERENCE.length);
    const blob = await get(key);
    if (!blob) { missing += 1; continue; }
    const image = await blobToDataUri(blob);
    found.set(reference, image);
    stored.set(image, key);
  }
  const restored = mapImages(data, image => found.get(image) ?? image);
  for (const answer of Object.values(restored)) {
    if (answer?.imageAnswers) answer.imageAnswers = answer.imageAnswers.filter(i => !i.startsWith(REFERENCE));
  }
  return { data: restored, missing };
};
