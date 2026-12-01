// The resume's two calls: both send the Flight School key; the export reads its file
// name from the answer, and a "locked" answer forgets the key. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ApiError,
  exportResume,
  getResume,
  hasCareerKey,
  onCareerLocked,
  unlockCareer,
} from "../src/api.ts";

const unlocked = () => Response.json({ key: "k1" });

test("both calls send the key, and the export keeps the engine's file name", async () => {
  const sent: [string, string | null][] = [];
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    if (path === "/api/career/unlock") return unlocked();
    sent.push([path, new Headers(init?.headers).get("X-Career-Key")]);
    if (path === "/api/career/resume") return Response.json({ imported: false });
    return new Response("made-up bytes", {
      headers: { "Content-Disposition": 'attachment; filename="resume-v2-Nov-2026.docx"' },
    });
  }) as typeof fetch;

  await unlockCareer();
  assert.deepEqual(await getResume(), { imported: false });
  const file = await exportResume();
  assert.equal(file.filename, "resume-v2-Nov-2026.docx");
  assert.equal(await file.blob.text(), "made-up bytes");
  assert.deepEqual(sent, [
    ["/api/career/resume", "k1"],
    ["/api/career/resume/export", "k1"],
  ]);
});

test("a locked export forgets the key and says why", async () => {
  globalThis.fetch = (async (path: string) =>
    path === "/api/career/unlock"
      ? unlocked()
      : Response.json({ detail: "Flight School is locked." }, { status: 403 })) as typeof fetch;
  let told = 0;
  const stop = onCareerLocked(() => told++);
  await unlockCareer();
  await assert.rejects(
    exportResume(),
    (e: unknown) =>
      e instanceof ApiError && e.status === 403 && e.message === "Flight School is locked.",
  );
  assert.equal(hasCareerKey(), false);
  assert.equal(told, 1);
  stop();
});

test("a download cut off part way is an ApiError, like any other failed call", async () => {
  globalThis.fetch = (async () =>
    new Response(
      new ReadableStream({
        start: (stream) => stream.error(new TypeError("made-up dropped connection")),
      }),
    )) as typeof fetch;
  await assert.rejects(
    exportResume(),
    (e: unknown) =>
      e instanceof ApiError && e.status === 0 && e.message === "The download didn't finish.",
  );
});

test("the export's request can be called off", async () => {
  let sent: AbortSignal | null | undefined;
  globalThis.fetch = (async (_path: string, init?: RequestInit) => {
    sent = init?.signal;
    return new Response("made-up bytes");
  }) as typeof fetch;
  const stopper = new AbortController();
  await exportResume(stopper.signal);
  assert.equal(sent, stopper.signal);
});
