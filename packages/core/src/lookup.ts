// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type { EngineCalls } from './engine.ts';
import type { Citation, Manual } from './types.ts';

export interface HelpRow {
  name: string;
  title: string;
  says: string;
  watch_for?: string;
  example?: string;
  citation?: Citation;
}

export interface FoundHelp {
  rows: HelpRow[];
  more: number;
}

type Fields = Record<string, unknown>;
const fields = (x: unknown): Fields => (x !== null && typeof x === 'object' ? (x as Fields) : {});
const rows = (x: unknown): Fields[] => (Array.isArray(x) ? x.map(fields) : []);
const words = (x: unknown): string => (typeof x === 'string' ? x : '');
const codes = (x: unknown): string[] => rows(x).map((r) => words(r.code));

async function asked(calls: EngineCalls, request: object, type: string): Promise<Fields> {
  if (!calls.vocabulary) throw new Error('This Marque build cannot look anything up.');
  const answer = fields(JSON.parse(await calls.vocabulary(JSON.stringify(request))));
  if (answer.type !== type) throw new Error('This Marque build cannot look this up.');
  return answer;
}

function helpRow(row: Fields): HelpRow | null {
  if (row.type === 'control') {
    const [portion, banner] = [words(row.portion), words(row.banner)];
    const section = /§(\S+)/.exec(words(row.source))?.[1];
    return {
      name: portion === banner || !portion ? banner : `${portion} (${banner})`,
      title: words(row.title),
      says: words(row.meaning),
      ...(row.watch_for ? { watch_for: words(row.watch_for) } : {}),
      ...(row.example ? { example: words(row.example) } : {}),
      ...(section && typeof row.page === 'number' && row.in_capco_manual === true
        ? { citation: { source: 'capco_2016', section, page: row.page, short: words(row.quote) } }
        : {}),
    };
  }
  if (row.type === 'country') return { name: words(row.code), title: words(row.name), says: 'A country code.' };
  if (row.type !== 'group') return null;
  const members = codes(row.members);
  return {
    name: words(row.code),
    title: words(row.name),
    says: members.length ? `A group: ${members.join(', ')}.` : 'A group. Marque has no published list of its members.',
  };
}

const known = (answer: Fields): HelpRow[] => rows(answer.matches).flatMap((r) => helpRow(r) ?? []);

export async function lookUpTerm(calls: EngineCalls, term: string): Promise<HelpRow | null> {
  return known(await asked(calls, { term }, 'lookup'))[0] ?? null;
}

export async function searchHelp(calls: EngineCalls, search: string): Promise<FoundHelp> {
  const answer = await asked(calls, { search }, 'search');
  return { rows: known(answer), more: typeof answer.more === 'number' ? answer.more : 0 };
}

export async function manualFor(calls: EngineCalls, { section, page, short }: Citation): Promise<Manual> {
  if (page === undefined) return { sections: [] };
  const answer = await asked(calls, { policy: { page, ...(short ? { quote: short } : {}) } }, 'policy');
  return { sections: [{ section, title: '', pages: [page, page], text: words(answer.text) }] };
}
