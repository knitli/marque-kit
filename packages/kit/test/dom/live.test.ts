// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, expect, test, vi } from 'vite-plus/test';
import { textIndex, type DrawnLine, type MarkSurface, type SurfaceEvents } from '@knitli/marque-kit-core/cursor';
import { applyEdits, type EngineCalls, type Span } from '@knitli/marque-kit-core/engine';
import { mountLive, type LiveOptions, type MountedLive } from '../../src/live.ts';
import { tape } from '../../../core/test/engine-tape.ts';

const CAB = 'Classified By: J. Doe, Analyst\nDerived From: Example Guide, dated 20200101\nDeclassify On: 20450101';
const page = (banner: string, ...paragraphs: string[]): string =>
  [banner, ...paragraphs, CAB, banner].join('\n\n') + '\n';
const TIMES = { check: 10, mark: 5, paragraph: 5, rest: 40, leave: 5 };
const ROW = 20;

let up: MountedLive | null = null;
afterEach(() => {
  up?.destroy();
  up = null;
  document.body.replaceChildren();
});

class Paper implements MarkSurface {
  readonly root = document.body.appendChild(document.createElement('div'));
  readonly drawn: [string, string][] = [];
  text: string;
  at: number | null = null;
  events!: SurfaceEvents;
  constructor(text: string) {
    this.text = text;
  }
  read = (): string => this.text;
  write: MarkSurface['write'] = (edits, reviewed) => {
    const { text, written } = applyEdits(reviewed.text, edits);
    if (this.at !== null)
      for (const w of written) if (textIndex(reviewed.text)(w.end) <= this.at) this.at += w.text.length - w.was.length;
    this.text = text;
    return written;
  };
  cursor = (): number | null => this.at;
  focus = (at?: Span): void => {
    if (at) this.at = at.end;
  };
  draw = (lines: readonly DrawnLine[]): void => {
    this.drawn.splice(0, Infinity, ...lines.map((l): [string, string] => [l.line, this.text.slice(l.start, l.end)]));
  };
  rects = ({ start, end }: Span): DOMRect[] => {
    const row = this.text.slice(0, start).split('\n').length;
    const left = start - (this.text.lastIndexOf('\n', start - 1) + 1);
    return [new DOMRect(left, row * ROW, end - start, ROW)];
  };
  watch = (events: SurfaceEvents): (() => void) => {
    this.events = events;
    return () => {};
  };
  type(more: string, at = this.text.length): void {
    for (const [i, letter] of [...more].entries()) {
      this.text = this.text.slice(0, at + i) + letter + this.text.slice(at + i);
      this.at = at + i + 1;
      this.events.typed();
    }
  }
  move(at: number): void {
    this.at = at;
    this.events.moved();
  }
  point(words: string): void {
    const start = this.text.indexOf(words);
    const [r] = this.rects({ start, end: start + 1 });
    this.events.pointed(r!.left + 0.5, r!.top + 1);
  }
  paste(all: string): void {
    this.text = all;
    this.at = all.length;
    this.events.typed();
  }
  key(key: string, more: KeyboardEventInit = {}): void {
    this.events.key(new KeyboardEvent('keydown', { key, ...more }));
  }
}

async function open(calls: EngineCalls, text: string, options: Partial<LiveOptions> = {}) {
  const paper = new Paper(text);
  const failed: unknown[] = [];
  const live = mountLive(
    { calls, document: { chain_id: 'review', source_id: 'memo', contribution_id: 'body', viewer_id: 'author' } },
    { surface: paper, times: TIMES, onReview: (_, error) => error && failed.push(error), ...options },
  );
  up = live;
  await live.check();
  await live.review.session.check();
  const quiet = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r, 30));
    await live.review.session.check();
    await live.review.session.check();
    expect(failed).toEqual([]);
  };
  const card = (): HTMLElement | null => paper.root.querySelector('.mq-at');
  const said = (): string => (card()?.textContent ?? '').replaceAll('\u200b', '');
  const press = (label: string): void =>
    [...card()!.querySelectorAll('button')].find((b) => b.textContent === label)!.click();
  await quiet();
  return { paper, live, quiet, card, said, press };
}

const TWO = page('SECRET//NOFORN', '(S//NF) One.', '(S//NF/REL TO USA, GBR) Two.');

test('a correction Marque is sure of goes in without a press, and its line says so', async () => {
  const { paper } = await open(await tape('live'), TWO);
  expect(paper.text).toContain('(S//NF) Two.');
  expect(paper.drawn).toEqual([['changed', '(S//NF)']]);
});

test('a marking still being typed is not final, and is left alone until it is closed', async () => {
  const { paper, quiet } = await open(await tape('live'), TWO.replace('/REL TO USA, GBR', ''), {
    times: { ...TIMES, rest: 5000 },
  });
  const at = paper.text.indexOf('\n\nClassified');
  paper.type('\n\n(S//REL TO USA GBR', at);
  expect(paper.drawn).toEqual([['unfinished', '(S//REL TO USA GBR']]);
  await quiet();
  expect(paper.text).toContain('(S//REL TO USA GBR');
  expect(paper.drawn).toEqual([['unfinished', '(S//REL TO USA GBR']]);
  paper.type(')', paper.at!);
  await vi.waitFor(() => expect(paper.text).toContain('(S//REL TO USA, GBR)'));
  await quiet();
  expect(paper.drawn).toEqual([['changed', '(S//REL TO USA, GBR)']]);
});

test('leaving a marking unfinished has it checked', async () => {
  const { paper, quiet } = await open(await tape('live'), TWO.replace('/REL TO USA, GBR', ''));
  const at = paper.text.indexOf('\n\nClassified');
  paper.type('\n\n(S//REL TO USA, ', at);
  paper.move(0);
  await quiet();
  expect(paper.drawn).toContainEqual(['must-act', '(S//REL TO USA, ']);
});

test('pointing at a corrected marking tells what changed, and leaving puts it away', async () => {
  const { paper, card, said } = await open(await tape('live'), TWO);
  paper.point('Two.');
  await vi.waitFor(() => expect(said()).toContain('Was(S//NF/REL TO USA, GBR)→(S//NF)'));
  expect(card()!.getAttribute('role')).toBe('dialog');
  expect(paper.drawn).toEqual([]);
  paper.events.left();
  await vi.waitFor(() => expect(card()).toBe(null));
});

test('the other marking the author wrote is one press away', async () => {
  const { paper, said, press, quiet } = await open(await tape('live'), TWO);
  paper.point('Two.');
  await vi.waitFor(() => expect(said()).toContain('Or, as you also wrote:(S//REL TO USA, GBR)'));
  press('Use this instead');
  await quiet();
  expect(paper.text).toContain('(S//REL TO USA, GBR) Two.');
});

test('a correction that is put back stays back', async () => {
  const { paper, live, card, press, quiet } = await open(await tape('live'), TWO);
  paper.point('Two.');
  await vi.waitFor(() => expect(card()).not.toBe(null));
  press('Put it back');
  await quiet();
  expect(paper.text).toBe(TWO);
  await live.check();
  await quiet();
  expect(paper.text).toBe(TWO);
  expect(paper.drawn).toEqual([['can-act', '(S//NF/REL TO USA, GBR)']]);
});

test('a finished marking still explains itself', async () => {
  const { paper, card, said } = await open(await tape('live'), TWO);
  paper.point('One.');
  await vi.waitFor(() => expect(said()).toContain('Nothing to fix here.'));
  await vi.waitFor(() => expect(card()!.querySelectorAll('.mq-at-row')).toHaveLength(2));
  expect(said()).toContain('NF (NOFORN)');
});

test('resting the cursor in a marking opens its card, and typing puts it away', async () => {
  const { paper, card } = await open(await tape('live'), TWO);
  paper.move(TWO.indexOf('(S//NF)') + 7);
  expect(card()).toBe(null);
  await vi.waitFor(() => expect(card()).not.toBe(null));
  paper.type(' ', paper.at!);
  expect(card()).toBe(null);
});

test('the keyboard reaches the card, moves into it, and Escape keeps it away', async () => {
  const { paper, card } = await open(await tape('live'), TWO);
  paper.move(TWO.indexOf('(S//NF)') + 7);
  paper.key('ArrowDown', { altKey: true });
  expect(card()).not.toBe(null);
  paper.key('Tab');
  expect(card()!.contains(document.activeElement)).toBe(true);
  card()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(card()).toBe(null);
  await new Promise((r) => setTimeout(r, TIMES.rest * 2));
  expect(card()).toBe(null);
});

test('F8 goes to the question, and a typed country answers it', async () => {
  const text = page('SECRET//REL TO USA, GBR', '(S//REL TO USA, GBR) One.', '(S//REL TO USA, ) Two.');
  const { paper, card, said, press, quiet } = await open(await tape('live'), text);
  paper.key('F8');
  expect(said()).toContain('Which country is missing?');
  const field = card()!.querySelector<HTMLInputElement>('.mq-field input')!;
  field.value = 'GBR';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  const { textContent } = [...card()!.querySelectorAll('.mq-ask button, form button')].at(0)!;
  press(textContent!);
  await quiet();
  expect(paper.text).toContain('(S//REL TO USA, GBR) Two.');
});

test('a country answer that is not a code is refused at the field', async () => {
  const text = page('SECRET//REL TO USA, GBR', '(S//REL TO USA, GBR) One.', '(S//REL TO USA, ) Two.');
  const { paper, card, press, quiet } = await open(await tape('live'), text);
  paper.key('F8');
  const field = card()!.querySelector<HTMLInputElement>('.mq-field input')!;
  for (const typed of ['UK', 'GBR,']) {
    field.value = typed;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    press('Answer');
    expect(card()!.querySelector('.err')!.textContent).toContain('three-letter code');
  }
  await quiet();
  expect(paper.text).toBe(text);
});

test('a read-only document is checked and never written', async () => {
  const { paper, live, quiet } = await open(await tape('live'), TWO, { readOnly: true });
  expect(live.waiting).toBe(0);
  expect(await live.step()).toBe(false);
  await live.finalize();
  await quiet();
  expect(paper.text).toBe(TWO);
});

test('a check that fails says so on the page, and goes away when one works', async () => {
  const calls = await tape('live');
  let broken = false;
  const check = (...sent: [string, string]): Promise<string> | string => {
    if (broken) throw new Error('stopped');
    return calls.check(...sent);
  };
  const { paper, live } = await open({ ...calls, check } as EngineCalls, TWO, { onReview: undefined });
  const down = (): HTMLElement | null => paper.root.querySelector('.mq-live-down');
  expect(down()).toBe(null);
  const { text } = paper;
  broken = true;
  paper.text = `${text}More.`;
  await live.check();
  expect(down()!.textContent).toContain('Marque couldn’t check this text.');
  expect(down()!.closest('[role="alert"]')).not.toBe(null);
  broken = false;
  paper.text = text;
  down()!.querySelector('button')!.click();
  await vi.waitFor(() => expect(down()).toBe(null));
});

test('a paused page waits, and each step makes one correction', async () => {
  const { paper, live, said } = await open(await tape('live'), TWO, { paused: true });
  expect(paper.text).toBe(TWO);
  expect(live.waiting).toBe(1);
  expect(await live.step()).toBe(true);
  expect(paper.text).toContain('(S//NF) Two.');
  expect(said()).toContain('Put it back');
  expect(await live.step()).toBe(false);
});

test('a pasted document is checked at once, though the cursor lands in its last banner line', async () => {
  const { paper, quiet } = await open(await tape('live'), '');
  paper.paste(TWO.trimEnd());
  await quiet();
  expect(paper.text).toContain('(S//NF) Two.');
  expect(paper.drawn).toEqual([['changed', '(S//NF)']]);
  paper.type('/');
  expect(paper.drawn.at(-1)).toEqual(['unfinished', 'SECRET//NOFORN/']);
});

test('a banner line that needs a person gets its line at the top and at the bottom, with one card', async () => {
  const text = page('TOP SECRET//NOFORN', '(S//NF) One.');
  const { paper, card, press, quiet } = await open(await tape('live'), text);
  const both = ['TOP SECRET//NOFORN', 'TOP SECRET//NOFORN'];
  expect(paper.drawn.map(([, words]) => words)).toEqual(both);
  for (const at of [text.indexOf('NOFORN'), text.lastIndexOf('NOFORN')]) {
    paper.move(at);
    paper.key('ArrowDown', { altKey: true });
    expect(card()!.querySelectorAll('.mq-card')).toHaveLength(1);
    expect(card()!.textContent).toContain('Keep as written');
  }
  press('Apply');
  await quiet();
  expect(paper.text).toBe(text.replaceAll('TOP SECRET', 'SECRET'));
});

test('a question about a banner control is on the top line and the bottom line', async () => {
  const { paper } = await open(await tape('live'), page('SECRET//ORCON/NOFORN', '(S//NF) One.'));
  expect(paper.drawn).toEqual([
    ['must-act', 'SECRET//ORCON/NOFORN'],
    ['must-act', 'SECRET//ORCON/NOFORN'],
  ]);
});

test('a banner that is too high waits for finalize, and typing goes back to writing', async () => {
  const text = page('TOP SECRET//NOFORN', '(S//NF) One.');
  const { paper, live, quiet } = await open(await tape('live'), text);
  expect(paper.text).toBe(text);
  await live.finalize();
  await quiet();
  const gate = paper.root.querySelector<HTMLElement>('.mq-live-gate')!;
  expect(gate.getAttribute('role')).toBe('dialog');
  expect(gate.querySelector('.mq-pane')).toBe(null);
  paper.type(' ', text.indexOf('One.'));
  expect(paper.root.querySelector('.mq-live-gate')).toBe(null);
  expect(live.review.pane.host.moment).toBe('editing');
});

test('a page with no markings opens nothing while a person writes, and at finalize one answer marks it', async () => {
  const text = 'Meeting notes for Tuesday.\n\nWe met at noon.\n';
  const { paper, live, quiet, card } = await open(await tape('live-unmarked'), text);
  expect(paper.text).toBe(text);
  expect(card()).toBe(null);
  expect(paper.drawn).toEqual([['absent', 'Meeting notes']]);
  await live.finalize();
  await quiet();
  const gate = paper.root.querySelector<HTMLElement>('.mq-live-gate')!;
  expect(gate.textContent).toContain('Is this document unclassified?');
  gate.querySelector<HTMLInputElement>('input[type="radio"]')!.click();
  [...gate.querySelectorAll('button')].find((b) => b.textContent === 'Answer')!.click();
  await quiet();
  expect(paper.text).toBe(`UNCLASSIFIED\n\n${text}\nUNCLASSIFIED\n`);
});

async function doubting(text: string) {
  const calls = await tape('live');
  const start = text.indexOf('(//DEU');
  const place = { contribution_id: 'body', start: `${start}`, end: `${start + '(//DEU please S)'.length}` };
  const says = { text: 'This looks like it could be a marking.' };
  const doubtful_text = { template: 'doubtful_text', severity: 'info', says, places: [place] };
  const check = async (...sent: [string, string]): Promise<string> =>
    JSON.stringify({ ...JSON.parse(await calls.check(...sent)), doubtful_text });
  return open({ ...calls, check }, text);
}

test('text that only looks like a marking gets the quiet line, and its card says what to check', async () => {
  const text = page('SECRET//NOFORN', '(S//NF) One (//DEU please S) two.');
  const { paper, live, card, said } = await doubting(text);
  expect(paper.text).toBe(text);
  expect(paper.drawn).toEqual([['unsure', '(//DEU please S)']]);
  paper.move(text.indexOf('please'));
  await vi.waitFor(() => expect(said()).toContain('This looks like it could be a marking.'));
  expect(card()!.querySelector('.mq-mark')).toBe(null);
  expect(card()!.querySelector('.mq-at-parts')).toBe(null);
  expect(live.next()).toBe(false);
});

test('where the paragraph also has no portion mark, one line says both', async () => {
  const { paper, said } = await doubting(page('SECRET//NOFORN', '(S//NF) One.', '(//DEU please S) Two.'));
  expect(paper.drawn).toEqual([['absent', '(//DEU please S)']]);
  paper.point('(//DEU');
  await vi.waitFor(() => expect(said()).toContain('This looks like it could be a marking.'));
  expect(said()).toMatch(/portion mark/);
});

test('asking to finalize twice still shows what stands in the way', async () => {
  const { paper, live } = await open(await tape('live'), page('TOP SECRET//NOFORN', '(S//NF) One.'));
  await live.finalize();
  await live.finalize();
  const gates = paper.root.querySelectorAll('.mq-live-gate');
  expect(gates).toHaveLength(1);
  expect(gates[0]!.querySelector('.mq-last-look')).not.toBe(null);
  expect(live.review.pane.host.moment).toBe('finalize');
});

test('nothing is written after Live is stopped, or announced when the page refuses it', async () => {
  const stopped = new Paper(TWO);
  const document_ = { chain_id: 'review', source_id: 'memo', contribution_id: 'body', viewer_id: 'author' };
  const live = mountLive({ calls: await tape('live'), document: document_ }, { surface: stopped, times: TIMES });
  const checking = live.check();
  live.destroy();
  await checking;
  await new Promise((r) => setTimeout(r, 30));
  expect(stopped.text).toBe(TWO);

  const refusing = new Paper(TWO);
  refusing.write = () => {
    throw new Error('no');
  };
  up = mountLive({ calls: await tape('live'), document: document_ }, { surface: refusing, times: TIMES });
  await up.check();
  await vi.waitFor(() => expect(refusing.root.querySelector('.mq-live-down')).not.toBe(null));
  expect(refusing.root.querySelector('.mq-sr')!.textContent).toBe('');
});

test('the manual opens from the reason on a card, by its button and by its citation', async () => {
  const text = page('SECRET//NOFORN', '(S//NF) One.', 'Two has no mark.');
  const calls = await tape('live');
  const { paper } = await open({ ...calls, vocabulary: () => Promise.reject(new Error('none')) }, text);
  const find = (what: string): HTMLElement | null => paper.root.querySelector<HTMLElement>(what);
  for (const link of ['.mq-pop.mq-float .mq-cite', '.mq-pop.mq-float > .mq-btn']) {
    paper.key('F8');
    find('.mq-at .mq-why')!.click();
    find(link)!.click();
    await vi.waitFor(() => expect(find('.mq-float.window')).not.toBe(null));
    expect(find('.mq-pop.mq-float')).toBe(null);
    find('.mq-float.window')!.dispatchEvent(new Event('mq-close'));
    expect(find('.mq-float.window')).toBe(null);
  }
});

test('stopping removes everything Live added', async () => {
  const { paper, live } = await open(await tape('live'), TWO);
  live.destroy();
  expect(paper.root.childElementCount).toBe(0);
  expect(paper.root.classList.contains('mq')).toBe(false);
});
