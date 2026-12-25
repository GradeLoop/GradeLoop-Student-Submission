import { GRADELOOP_PACKAGE_FORMAT, type GradeLoopAssignment } from './services/gradeloopPackage';

/**
 * The demo: an invented GradeLoop assignment, so a student can try the app
 * without a file. It is what `readGradeLoopPackage` returns for a published
 * one, and `tests/gradeloop-tests.mjs` holds it to that. Its download is a
 * `.bsz` like any other; the fingerprint is invented and matches no published
 * assignment, so a demo handed in by mistake is not taken for real work.
 */
export const DEMO_ASSIGNMENT: GradeLoopAssignment = {
  format: GRADELOOP_PACKAGE_FORMAT,
  assignment_fingerprint: 'de30'.repeat(16),
  id: 'demo',
  courseCode: 'DEMO',
  title: 'Homework 1 (demo)',
  kind: 'homework',
  inputMode: 'electronic',
  preamble: 'An invented assignment for trying the app. Do not write a real name.',
  problems: [
    {
      id: '1',
      name: 'Problem 1: Text and photos',
      description: 'Ohm\'s law is $V = IR$.',
      subsections: [
        {
          id: 'q00',
          name: '1(a)',
          description: 'Type two lines, one with math.',
          points: 5,
          submissionType: 'Text',
          max_characters: 4000,
        },
        {
          id: 'q01',
          name: '1(b)',
          description: 'Add up to 2 photos.',
          points: 5,
          submissionType: 'Image',
          maxImages: 2,
        },
      ],
    },
    {
      id: '2',
      name: 'Problem 2: A short answer',
      description: 'This answer has a limit of 200 characters.',
      subsections: [
        {
          id: 'q02',
          name: '2',
          description: '',
          points: 1,
          submissionType: 'Text',
          max_characters: 200,
        },
      ],
    },
  ],
  createdAt: 0,
  updatedAt: 0,
};

/**
 * Message shown when demo assignment is loaded
 */
export const DEMO_LOADED_MESSAGE = 'Demo assignment loaded! Try all features - your work is automatically saved.';
