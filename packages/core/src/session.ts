// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import {
  editsFor,
  shareEdits,
  review,
  type EngineCalls,
  type EngineDocument,
  type EnginePerson,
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
  person?: EnginePerson;
  decisions?: string | null;
  read(): string | Promise<string>;
  write(edits: TextEdit[], reviewed: Review): WrittenEdit[] | Promise<WrittenEdit[]>;
  show(engine: EngineState, reviewed: Review | null, error?: unknown): void;
}

const sent = (settings: EngineSettings | undefined, person: EnginePerson | undefined): string =>
  canon({ settings: settings ?? {}, person: person ?? {} });

const same = (a: readonly TextEdit[] = [], b: readonly TextEdit[] = []): boolean =>
  a.length === b.length && a.every((e, i) => e.text === b[i]?.text);

export class ReviewSession {
  state: State = empty();
  review: Review | null = null;
  settings: EngineSettings | undefined;
  person: EnginePerson | undefined;
  decisions: string | null;
  private under = '';
  private readonly host: ReviewHost;
  private revision = 0;
  private put: WrittenEdit[] = [];
  private partly: string[] = [];
  private turn: Promise<void> = Promise.resolve();

  constructor(host: ReviewHost) {
    this.host = host;
    this.settings = host.settings;
    this.person = host.person;
    this.decisions = host.decisions ?? null;
  }

  append(request: ActAppendRequest): AppendActResult {
    const did = appendAct(this.state, request);
    this.state = did.state;
    return did;
  }

  check(): Promise<void> {
    return this.next(async () => {
      const shown = this.review;
      const linted = shown?.linted ?? 0;
      let text = await this.host.read();
      let reviewed = shown;
      while (!this.isAbout(reviewed, text)) {
        reviewed = await this.ask(text, linted);
        text = await this.host.read();
      }
      const edits = editsFor(reviewed, this.state).filter(
        (e) => reviewed === shown || !reviewed.edits[e.id] || same(reviewed.edits[e.id], shown?.edits[e.id]),
      );
      const taken = this.state.log.length;
      if (edits.length) {
        const { once, record } = shareEdits(edits);
        const written = record(await this.host.write(once, reviewed));
        const count = (all: readonly TextEdit[], id: string): number => all.filter((e) => e.id === id).length;
        this.put.push(...written);
        this.partly.push(...edits.map((e) => e.id).filter((id) => count(written, id) < count(edits, id)));
      }
      if (edits.length) {
        this.review = { ...this.review!, linted: taken };
        text = await this.host.read();
      }
      if (edits.length || reviewed === shown || taken !== linted) await this.ask(text, taken);
      for (;;) {
        const now = await this.host.read();
        if (this.isAbout(this.review, now)) break;
        await this.ask(now, taken);
      }
    });
  }

  private isAbout(reviewed: Review | null, text: string): reviewed is Review {
    return (
      text === reviewed?.text &&
      sent(this.settings, this.person) === this.under &&
      this.decisions === reviewed.decisions
    );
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

  private async ask(text: string, linted: number): Promise<Review> {
    const { calls, document } = this.host;
    const under = sent(this.settings, this.person);
    const asked = JSON.parse(under) as { settings: EngineSettings; person: EnginePerson };
    const settings = this.settings && asked.settings;
    const person = this.person && asked.person;
    if (text !== this.review?.text || under !== this.under) this.revision++;
    const { decisions } = this;
    this.review = await review(calls, {
      text,
      document: { ...document, revision_id: String(this.revision) },
      ...(settings ? { settings } : {}),
      ...(person ? { person } : {}),
      state: this.state,
      previous: this.review,
      written: this.put,
      partly: this.partly,
      taken: linted,
      decisions,
    });
    if (this.decisions === decisions) this.decisions = this.review.decisions;
    this.under = under;
    this.put = [];
    this.partly = [];
    return this.review;
  }
}
