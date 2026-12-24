// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The loop every host of the engine runs: read the text, review it, show it, write what the person agreed to, and
 * review what came of it. The host says how its document is read and written; this keeps the turns in order, so a
 * slow answer never lands on newer text and an act never lands on text it was not about. History is in memory only.
 */

import {
  editsFor,
  review,
  type EngineCalls,
  type EngineDocument,
  type EngineSettings,
  type Review,
  type TextEdit,
  type WrittenEdit,
} from './engine.ts';
import { appendAct, canon, empty } from './state.ts';
import type { ActAppendRequest, AppendActResult, EngineState, State } from './types.ts';

export interface ReviewHost {
  calls: EngineCalls;
  document: Omit<EngineDocument, 'revision_id'>;
  settings?: EngineSettings;
  /** The document's text as it stands now. */
  read(): string | Promise<string>;
  /**
   * Put the edits into the document. `reviewed` is the text they were made for, read a moment ago. Give back what
   * went in: an edit left out is offered to the person again. `applyEdits` does this for a host whose document is text.
   */
  write(edits: TextEdit[], reviewed: Review): WrittenEdit[] | Promise<WrittenEdit[]>;
  /** Show the newest review, or that there is none and why. */
  show(engine: EngineState, reviewed: Review | null, error?: unknown): void;
}

/** The settings as they are sent. Two that send the same are the same. */
const sent = (settings: EngineSettings | undefined): string => canon(settings ?? {});

const same = (a: readonly TextEdit[] = [], b: readonly TextEdit[] = []): boolean =>
  a.length === b.length && a.every((e, i) => e.text === b[i]?.text);

export class ReviewSession {
  state: State = empty();
  review: Review | null = null;
  /**
   * What the engine is asked under. Change it at any time, then call `check()`: nothing is written or shown under
   * settings that have changed since the review it came from.
   */
  settings: EngineSettings | undefined;
  /** The settings the newest review was made under. */
  private under = '';
  private readonly host: ReviewHost;
  private revision = 0;
  /** Written, and not yet reviewed: kept while the engine is down. */
  private put: WrittenEdit[] = [];
  /** The ids of those the host wrote only in part. */
  private partly: string[] = [];
  private turn: Promise<void> = Promise.resolve();

  constructor(host: ReviewHost) {
    this.host = host;
    this.settings = host.settings;
  }

  /** Record one act: what `mount()`'s `onAppend` asks for. */
  append(request: ActAppendRequest): AppendActResult {
    const did = appendAct(this.state, request);
    this.state = did.state;
    return did;
  }

  /**
   * One turn: read the document, write what the person has agreed to since the last turn, and review the result. Call
   * it when the text changes and after each act. Every turn writes, so an act that lands in the middle of one is
   * written by the next, whichever call that is.
   */
  check(): Promise<void> {
    return this.next(async () => {
      const shown = this.review;
      const linted = shown?.linted ?? 0;
      let text = await this.host.read();
      let reviewed = shown;
      while (text !== reviewed?.text || sent(this.settings) !== this.under) {
        // The document or the settings moved on. Find the same cards again before anything is written, then look once
        // more: they may have moved on during that review too.
        reviewed = await this.ask(text, linted);
        text = await this.host.read();
      }
      const edits = editsFor(reviewed, this.state).filter(
        // Only what the person saw: a correction that now says something else is shown to them first.
        (e) => reviewed === shown || !reviewed.edits[e.id] || same(reviewed.edits[e.id], shown?.edits[e.id]),
      );
      // An act that lands while the host is writing is not in these edits: it is still to be written.
      const taken = this.state.log.length;
      if (edits.length) {
        const written = await this.host.write(edits, reviewed);
        const count = (all: readonly TextEdit[], id: string): number => all.filter((e) => e.id === id).length;
        this.put.push(...written);
        this.partly.push(...edits.map((e) => e.id).filter((id) => count(written, id) < count(edits, id)));
      }
      // Read again even when nothing went in: a host that tried may have left the document changed.
      if (edits.length) {
        // Written now, so not again, even if the next look fails. Until here a failure leaves them to be written.
        this.review = { ...this.review!, linted: taken };
        text = await this.host.read();
      }
      if (edits.length || reviewed === shown || taken !== linted) await this.ask(text, taken);
      // The person may have typed, or the settings changed, during that last look. An act that landed then is still to
      // be written.
      for (;;) {
        const now = await this.host.read();
        if (now === this.review!.text && sent(this.settings) === this.under) break;
        await this.ask(now, taken);
      }
    });
  }

  private next(turn: () => Promise<unknown>): Promise<void> {
    this.turn = this.turn.then(async () => {
      try {
        await turn();
        this.host.show('ok', this.review);
      } catch (error) {
        this.host.show('failed', null, error);
      }
    });
    return this.turn;
  }

  /** `linted`: how much of the log is written, or needs no writing. What came later is still to be written. */
  private async ask(text: string, linted: number): Promise<Review> {
    const { calls, document } = this.host;
    // As they are now: the engine is asked several times in one review, and the host may change them in between.
    const under = sent(this.settings);
    const settings = this.settings && (JSON.parse(under) as EngineSettings);
    // A new revision for new settings too, so an answer made under the old ones can't pass for one made under these.
    if (text !== this.review?.text || under !== this.under) this.revision++;
    this.review = await review(calls, {
      text,
      document: { ...document, revision_id: String(this.revision) },
      ...(settings ? { settings } : {}),
      state: this.state,
      previous: this.review,
      written: this.put,
      partly: this.partly,
      taken: linted,
    });
    this.under = under;
    this.put = [];
    this.partly = [];
    return this.review;
  }
}
