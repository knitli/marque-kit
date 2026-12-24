// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyEdits } from '../src/engine.ts';
import { ReviewSession } from '../src/session.ts';
import { docView, effectiveReady, newActRequestId, writeToken } from '../src/state.ts';
import { tape } from './engine-tape.ts';

const CAB = 'Classified By: J. Doe, Analyst\nDerived From: Example Guide, dated 20200101\nDeclassify On: 20450101';
const PAGE = `SECRET//NOFORN\n\n(S//NF) One.\n\n(S//NF/REL TO USA, GBR) Two.\n\n${CAB}\n\nSECRET//NOFORN\n`;

/** A document a person goes on typing in: `during` runs while the engine is working. */
async function open(name: string, text = PAGE) {
  const said = await tape(name);
  const h = {
    text,
    writes: 0,
    asked: 0,
    during: null as ((ask: number) => void) | null,
    writing: null as (() => void) | null,
    failed: undefined as string | undefined,
  };
  const session = new ReviewSession({
    calls: {
      check(text, request) {
        h.during?.(++h.asked);
        return said.check(text, request);
      },
      proposals: said.proposals,
    },
    document: { chain_id: 'review', source_id: 'memo', contribution_id: 'body', viewer_id: 'author' },
    read: () => h.text,
    async write(edits, reviewed) {
      h.writes++;
      h.writing?.();
      h.writing = null;
      const did = applyEdits(reviewed.text, edits);
      h.text = did.text;
      return did.written;
    },
    show: (_, __, error) => assert.equal((error as Error | undefined)?.message, h.failed),
  });
  await session.check();
  const apply = (): void => {
    session.append({
      requestId: newActRequestId(),
      id: session.review!.sure[0]!,
      act: 'answered',
      value: { apply: true },
    });
  };
  const view = () => docView(session.review!.doc, { ...session.state, linted: session.review!.linted });
  const ready = () => {
    const { currentBasis, confirmedWrites } = session.review!;
    return effectiveReady(view(), { currentBasis: currentBasis ?? undefined, confirmedWrites });
  };
  return { h, session, apply, view, ready };
}

void test('what is typed while Marque is looking is never lost', async () => {
  const { h, session, apply } = await open('typed-during');
  apply();
  h.text = h.text.replace('One.', 'One, and more.');
  h.during = (ask) => {
    if (ask === 1) h.text = h.text.replace('and more.', 'and more still.');
  };
  await session.check();
  assert.match(h.text, /\(S\/\/NF\) One, and more still\.\n\n\(S\/\/NF\) Two\./);
  assert.equal(session.review?.text, h.text);
});

void test('an act that lands while a check is running, with another waiting, is still written', async () => {
  const { h, session, apply } = await open('act-during');
  h.during = (ask) => {
    if (ask === 1) apply();
  };
  await Promise.all([session.check(), session.check()]);
  assert.equal(h.writes, 1);
  assert.match(h.text, /\(S\/\/NF\) Two\./);
});

void test('what is typed during the last look is looked at too, and an act beside it is still written', async () => {
  const { h, session, apply } = await open('typed-last');
  const read = h.text;
  h.during = (ask) => {
    if (ask !== 1) return;
    h.text = read.replace('One.', 'One.\n\nNo portion mark here.');
    apply();
  };
  await session.check();
  assert.notEqual(h.text, read);
  assert.equal(session.review?.text, h.text);
  await session.check();
  assert.match(h.text, /No portion mark here\.\n\n\(S\/\/NF\) Two\./);
});

void test('an act taken back while the host is still writing it is written next', async () => {
  const { h, session, apply, view, ready } = await open('back-during');
  const id = session.review!.sure[0]!;
  apply();
  h.writing = () => session.append({ requestId: newActRequestId(), id, act: 'changed', value: null });
  await session.check();
  assert.match(h.text, /\(S\/\/NF\) Two\./);
  // The correction is in, and taking it back is not: nothing says it is written, and the document waits for it.
  assert.deepEqual(view().document.pending, [id]);
  assert.equal(ready(), false);
  const [applied, back] = session.state.log.map(writeToken);
  assert.ok(session.review!.done.some((d) => d.token === applied));
  assert.ok(!session.review!.done.some((d) => d.token === back));
  await session.check();
  assert.equal(h.text, PAGE);
});

void test('a write that fails is tried again, on a document that moved on too', async () => {
  const { h, session, apply } = await open('write-fails');
  h.failed = 'the write failed';
  apply();
  h.text = h.text.replace('One.', 'One, and more.');
  h.writing = () => {
    throw new Error('the write failed');
  };
  await session.check();
  assert.equal(session.review?.linted, 0);
  h.failed = undefined;
  h.writing = null;
  await session.check();
  assert.match(h.text, /One, and more\.\n\n\(S\/\/NF\) Two\./);
});

void test('an authority block line changed while the block is being written replaces it, never adds a second', async () => {
  const { h, session, view, ready } = await open('block-during', PAGE.replace(`${CAB}\n\n`, ''));
  const fill = (classified_by: string): void => {
    session.append({
      requestId: newActRequestId(),
      id: 'authority-block',
      act: 'answered',
      value: {
        fields: { classified_by, derived_from: 'Example Guide, dated 20200101', declassify_on: '20450101' },
      },
    });
  };
  fill('J. Doe, Analyst');
  h.writing = () => fill('R. Roe, Analyst');
  await session.check();
  assert.ok(h.text.includes(CAB));
  assert.deepEqual(view().document.pending, ['authority-block']);
  assert.equal(ready(), false);
  await session.check();
  assert.equal(h.text.match(/Classified By:/g)?.length, 1);
  assert.ok(h.text.includes(CAB.replace('J. Doe', 'R. Roe')));

  h.text = h.text.replace('R. Roe', 'Someone else');
  fill('J. Doe, Analyst');
  await session.check();
  assert.equal(h.text.match(/Classified By:/g)?.length, 1);
  assert.ok(h.text.includes('Someone else'));
});
