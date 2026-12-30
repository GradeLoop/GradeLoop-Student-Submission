/**
 * photoTest.ts: the GBGEN2 photo-test assignment (coordinator 1117), for the phone run of
 * 30 to 31 December 2026, opened by the address `?test=gbgen2-photo` with nothing for the tester
 * to pick. Invented; from no course. **Identical to `tests/fixtures/gbgen2_photo_test.json`**, which
 * `tests/assignment-file-tests.mjs` holds to its SHA-256, and a test holds this copy to that file.
 * The address does nothing unless asked for; nothing else loads this.
 */

/** The query that opens it: `?test=gbgen2-photo`. */
export const PHOTO_TEST_QUERY = { key: 'test', value: 'gbgen2-photo' } as const;

export const PHOTO_TEST_ASSIGNMENT_FILE: unknown = {
  "format": "gradeloop-student-package-1.0",
  "assignment_fingerprint": "675c83a5b95145f91f7d99312f17414bd55277598a63e5767ada5619262e9d32",
  "id": "demo-gbgen2-photo-test",
  "courseCode": "DEMO 201",
  "title": "GBGEN2 photo test",
  "term": "Winter 2027",
  "kind": "homework",
  "inputMode": "handwritten",
  "preamble": "A test assignment for photographing GBGEN2 answer pages. Invented; not from any course. Write no name on any page.",
  "problems": [
    {
      "id": "p1",
      "name": "Problem 1",
      "description": "Answer on GBGEN2 answer pages: one page for part (a), and one page shared by parts (b) and (c).",
      "subsections": [
        {
          "id": "q00",
          "name": "1(a)",
          "description": "Part (a), on its own page.",
          "points": 3,
          "submissionType": "Handwritten",
          "max_pages": 1
        },
        {
          "id": "q01",
          "name": "1(b)",
          "description": "Part (b), on the page it shares with part (c).",
          "points": 2,
          "submissionType": "Handwritten",
          "max_pages": 1,
          "page_group": "g1"
        },
        {
          "id": "q02",
          "name": "1(c)",
          "description": "Part (c), on the page it shares with part (b).",
          "points": 2,
          "submissionType": "Handwritten",
          "max_pages": 1,
          "page_group": "g1"
        }
      ]
    }
  ]
};
