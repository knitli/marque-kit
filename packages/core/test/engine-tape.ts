// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { applyEdits, type EngineCalls, type EngineSettings, type Review } from '../src/engine.ts';
import { ReviewSession } from '../src/session.ts';
import { docView, effectiveReady, snapshot } from '../src/state.ts';
import type { Act, ActValue, Doc, FindingView } from '../src/types.ts';

/**
 * Marque's browser build isn't in this repo, so the tests replay what it answered. To record again, build it, delete the
 * `engine-*.fixture` files whose answers changed, and run
 * `MARQUE_ENGINE=/path/to/wasm-pkg pnpm --filter @knitli/marque-kit-core test`; `MARQUE_ENGINE_SECRET` names a build
 * for a system whose highest level is SECRET. A call that was never recorded fails the test.
 *
 * Every request carries a new `ask`, so the tape leaves it out and puts it back on the reply, last, as the engine does.
 */
const repeated = (ask: string): string => `,"ask":${JSON.stringify(ask)}}`;

const packages: Record<'any' | 'secret', string | undefined> = {
  any: process.env.MARQUE_ENGINE,
  secret: process.env.MARQUE_ENGINE_SECRET,
};

function load(folder: string): EngineCalls {
  // Not import(): under the kit's test runner that finds nothing outside this repo.
  const engine = createRequire(import.meta.filename)(join(folder, 'marque_wasm.js'));
  engine.initSync({ module: readFileSync(`${folder}/marque_wasm_bg.wasm`) });
  return { check: engine.check, proposals: engine.proposals };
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
  const answer =
    (call: 'check' | 'proposals') =>
    (text: string, request: string): string => {
      const { ask, ...rest } = JSON.parse(request) as { ask: string };
      const key = JSON.stringify([call, text, rest]);
      if (live && !calls.has(key)) {
        const said = live[call](text, request) as string;
        if (!said.endsWith(repeated(ask))) throw new Error(`the engine's ${call} did not repeat the request's ask`);
        calls.set(key, `${said.slice(0, -repeated(ask).length)}}`);
        // Tests share tapes, so one adds to what another recorded.
        const all = [...new Map([...lines(), ...calls])].map(([k, v]) => `[${k.slice(1, -1)},${v}]`);
        writeFileSync(file, `${all.join('\n')}\n`);
      }
      const said = calls.get(key);
      if (said === undefined) throw new Error(`the tape "${name}" has no ${call} for ${key}`);
      return said.slice(0, -1) + repeated(ask);
    };
  return { check: answer('check'), proposals: answer('proposals') };
}

/** A host as small as one can be: its document is a string. */
export class Session {
  text: string;
  engine: unknown;
  private readonly turns: ReviewSession;
  private constructor(calls: EngineCalls, text: string, settings?: EngineSettings) {
    this.text = text;
    this.turns = new ReviewSession({
      calls,
      document: { chain_id: 'review', source_id: 'memo', contribution_id: 'body', viewer_id: 'author' },
      ...(settings ? { settings } : {}),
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
  static async open(calls: EngineCalls, text: string, settings?: EngineSettings): Promise<Session> {
    const s = new Session(calls, text, settings);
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
  /** Write what was agreed to, and check the result. */
  async write(): Promise<void> {
    await this.turns.check();
    this.settled();
  }
  /** The person edits the document by hand. */
  async type(text: string): Promise<void> {
    this.text = text;
    await this.turns.check();
    this.settled();
  }
}
