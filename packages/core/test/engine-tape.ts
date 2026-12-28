// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { applyEdits, type EngineCalls, type EnginePerson, type EngineSettings, type Review } from '../src/engine.ts';
import { ReviewSession } from '../src/session.ts';
import { docView, effectiveReady, snapshot } from '../src/state.ts';
import type { Act, ActValue, Doc, FindingView } from '../src/types.ts';

const repeated = (ask: string): string => `,"ask":${JSON.stringify(ask)}`;

const sameTime = (reply: string): string =>
  reply.replace(/(?<at>\\?"on\\?":\\?")[^"\\]+/g, '$<at>2026-12-27T00:00:00Z');

const packages: Record<'any' | 'secret', string | undefined> = {
  any: process.env.MARQUE_ENGINE,
  secret: process.env.MARQUE_ENGINE_SECRET,
};

function load(folder: string): EngineCalls {
  const engine = createRequire(import.meta.filename)(join(folder, 'marque_wasm.js'));
  engine.initSync({ module: readFileSync(`${folder}/marque_wasm_bg.wasm`) });
  return { check: engine.check, proposals: engine.proposals, vocabulary: engine.vocabulary };
}

export async function tape(name: string, build: keyof typeof packages = 'any'): Promise<EngineCalls> {
  const file = join(import.meta.dirname, 'fixtures', `engine-${name}.fixture`);
  const folder = packages[build];
  const lines = (): [string, string][] =>
    existsSync(file)
      ? readFileSync(file, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line): [string, string] => {
            const [call, text, request, answer] = JSON.parse(line);
            return [JSON.stringify([call, text, request]), JSON.stringify(answer)];
          })
      : [];
  const calls = new Map<string, string>(folder ? [] : lines());
  const live = folder ? load(folder) : null;
  const save = (): void => {
    const all = [...new Map([...lines(), ...calls])].map(([k, v]) => `[${k.slice(1, -1)},${v}]`);
    writeFileSync(file, `${all.join('\n')}\n`);
  };
  const answer =
    (call: 'check' | 'proposals') =>
    (text: string, request: string): string => {
      const { ask, ...rest } = JSON.parse(request) as { ask: string };
      const key = JSON.stringify([call, text, rest]);
      if (live && !calls.has(key)) {
        const said = sameTime(live[call](text, request) as string);
        if (said.split(repeated(ask)).length !== 2)
          throw new Error(`the engine's ${call} did not repeat the request's ask`);
        calls.set(key, said.replace(repeated(ask), ''));
        save();
      }
      const said = calls.get(key);
      if (said === undefined) throw new Error(`the tape "${name}" has no ${call} for ${key}`);
      return `${said.slice(0, -1)}${repeated(ask)}}`;
    };
  const looked = new Map<string, string>(
    [...calls].flatMap(([key, said]): [string, string][] => {
      const [call, , request] = JSON.parse(key);
      return call === 'vocabulary' ? [[JSON.stringify(request), said]] : [];
    }),
  );
  const vocabulary = (request: string): string => {
    const asked = JSON.stringify(JSON.parse(request));
    if (live?.vocabulary) {
      const said = live.vocabulary(request) as string;
      looked.set(asked, said);
      calls.set(`["vocabulary","",${asked}]`, said);
      save();
    }
    return looked.get(asked)!;
  };
  return {
    check: answer('check'),
    proposals: answer('proposals'),
    ...((live || looked.size) && { vocabulary }),
  };
}

export class Session {
  text: string;
  engine: unknown;
  private readonly turns: ReviewSession;
  private constructor(
    calls: EngineCalls,
    text: string,
    settings?: EngineSettings,
    decisions?: string | null,
    person?: EnginePerson,
  ) {
    this.text = text;
    this.turns = new ReviewSession({
      calls,
      document: { chain_id: 'review', source_id: 'memo', contribution_id: 'body', viewer_id: 'author' },
      ...(settings ? { settings } : {}),
      ...(decisions ? { decisions } : {}),
      ...(person ? { person } : {}),
      read: () => this.text,
      write: (edits, reviewed) => {
        const { text: next, written } = applyEdits(reviewed.text, edits);
        this.text = next;
        return written;
      },
      show: (engine, _, error) => {
        this.engine = engine === 'ok' ? engine : error;
      },
    });
  }
  static async open(
    calls: EngineCalls,
    text: string,
    settings?: EngineSettings,
    decisions?: string | null,
    person?: EnginePerson,
  ): Promise<Session> {
    const s = new Session(calls, text, settings, decisions, person);
    await s.turns.check();
    return s.settled();
  }
  private settled(): this {
    if (this.engine !== 'ok') throw this.engine;
    return this;
  }
  get review(): Review {
    return this.turns.review!;
  }
  get doc(): Doc {
    return docView(this.review.doc, { ...this.turns.state, linted: this.review.linted });
  }
  get ready(): boolean {
    const { currentBasis, confirmedWrites } = this.review;
    return effectiveReady(this.doc, { currentBasis: currentBasis ?? undefined, confirmedWrites });
  }
  find(rule: string): FindingView {
    const f = this.doc.findings.find((x) => x.rule.predicate === rule);
    if (!f) throw new Error(`no ${rule} among ${this.doc.findings.map((x) => x.rule.predicate).join(', ')}`);
    return f;
  }
  act(id: string, value: ActValue | null, act: Act = value ? 'answered' : 'changed'): void {
    const f = [...this.doc.findings, ...this.doc.document.artifacts].find((x) => x.id === id);
    const did = this.turns.append({ requestId: randomUUID(), id, act, value, ...(f && { about: snapshot(f) }) });
    if (did.status !== 'committed') throw new Error(did.reason);
  }
  pick(f: FindingView, index: number): void {
    const { options } = f.asks ?? {};
    const reading = Array.isArray(options) ? options[index] : undefined;
    if (!reading) throw new Error(`no answer ${index}`);
    this.act(f.id, { reading, index });
  }
  async write(): Promise<void> {
    await this.turns.check();
    this.settled();
  }
  async type(text: string): Promise<void> {
    this.text = text;
    await this.turns.check();
    this.settled();
  }
}
