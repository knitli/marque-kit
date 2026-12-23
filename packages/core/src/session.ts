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
import { appendAct, empty } from './state.ts';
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

const same = (a: readonly TextEdit[] = [], b: readonly TextEdit[] = []): boolean =>
  a.length === b.length && a.every((e, i) => e.text === b[i]?.text);

export class ReviewSession {
  state: State = empty();
  review: Review | null = null;
  settings: EngineSettings | undefined;
  private readonly host: ReviewHost;
  private revision = 0;
  /** Written, and not yet reviewed: kept while the engine is down. */
  private put: WrittenEdit[] = [];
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
      while (text !== reviewed?.text) {
        // The document moved on by itself. Find the same cards in it before anything is written, and read it again:
        // it may have moved on during that review too.
        reviewed = await this.ask(text, linted);
        text = await this.host.read();
      }
      const edits = editsFor(reviewed, this.state).filter(
        // Only what the person saw: a correction that now says something else is shown to them first.
        (e) => reviewed === shown || !reviewed.edits[e.id] || same(reviewed.edits[e.id], shown?.edits[e.id]),
      );
      // An act that lands while the host is writing is not in these edits: it is still to be written.
      const taken = this.state.log.length;
      if (edits.length) this.put.push(...(await this.host.write(edits, reviewed)));
      // Read again even when nothing went in: a host that tried may have left the document changed.
      if (edits.length) {
        // Written now, so not again, even if the next look fails. Until here a failure leaves them to be written.
        this.review = { ...this.review!, linted: taken };
        text = await this.host.read();
      }
      if (edits.length || reviewed === shown || taken !== linted) await this.ask(text, taken);
      // The person may have typed during that last look. An act that landed then is still to be written.
      for (let now = await this.host.read(); now !== this.review!.text; now = await this.host.read())
        await this.ask(now, taken);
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
    if (text !== this.review?.text) this.revision++;
    const said = await review(calls, {
      text,
      document: { ...document, revision_id: String(this.revision) },
      ...(this.settings ? { settings: this.settings } : {}),
      state: this.state,
      previous: this.review,
      written: this.put,
    });
    this.review = { ...said, linted };
    this.put = [];
    return this.review;
  }
}
