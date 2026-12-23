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

  /** Read the document and review it as it stands. */
  check(): Promise<void> {
    return this.next(async () => this.ask(await this.host.read()));
  }

  /** Write what the person has agreed to since the last review, then review what came of it. */
  write(): Promise<void> {
    return this.next(async () => {
      const shown = this.review;
      const text = await this.host.read();
      let reviewed = shown;
      if (!shown || text !== shown.text) {
        // The document moved on by itself. Find the same cards in it before anything is written.
        const linted = shown?.linted ?? 0;
        reviewed = { ...(await this.ask(text)), linted };
      }
      const edits = editsFor(reviewed!, this.state).filter(
        // Only what the person saw: a correction that now says something else is shown to them first.
        (e) => reviewed === shown || !reviewed!.edits[e.id] || same(reviewed!.edits[e.id], shown?.edits[e.id]),
      );
      const written = edits.length ? await this.host.write(edits, reviewed!) : [];
      this.put.push(...written);
      if (written.length) await this.ask(await this.host.read());
      else if (reviewed === shown) await this.ask(text);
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

  private async ask(text: string): Promise<Review> {
    const { calls, document } = this.host;
    if (text !== this.review?.text) this.revision++;
    this.review = await review(calls, {
      text,
      document: { ...document, revision_id: String(this.revision) },
      ...(this.settings ? { settings: this.settings } : {}),
      state: this.state,
      previous: this.review,
      written: this.put,
    });
    this.put = [];
    return this.review;
  }
}
