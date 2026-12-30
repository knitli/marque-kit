// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, expect, test, vi } from 'vite-plus/test';
import { applyEdits, type EngineCalls, type EnginePerson } from '@knitli/marque-kit-core/engine';
import { render } from '../../src/marking.ts';
import { gate } from '../../src/render.ts';
import { mountReview, type MountedReview, type ReviewOptions } from '../../src/review.ts';
import { tape } from '../../../core/test/engine-tape.ts';

const memo = readFileSync(join(import.meta.dirname, '../../../../fixtures/memo.txt'), 'utf8');
const CAB = 'Classified By: J. Doe, Analyst\nDerived From: Example Guide, dated 20200101\nDeclassify On: 20450101';
const vocab = JSON.parse(
  readFileSync(join(import.meta.dirname, '../../../../fixtures/memo.vocab.json'), 'utf8'),
) as NonNullable<ReviewOptions['vocab']>;
const page = (banner: string, ...paragraphs: string[]): string =>
  [banner, ...paragraphs, CAB, banner].join('\n\n') + '\n';

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 400 });
});
let up: MountedReview | null = null;
afterEach(() => {
  up?.destroy();
  document.body.replaceChildren();
});

async function open(calls: EngineCalls, start: string, options: ReviewOptions = {}, person?: EnginePerson) {
  const root = document.body.appendChild(document.createElement('div'));
  let text = start;
  const said: unknown[] = [];
  const live = mountReview(
    root,
    {
      calls,
      document: { chain_id: 'review', source_id: 'memo', contribution_id: 'body', viewer_id: 'author' },
      ...(person ? { person } : {}),
      read: () => text,
      write(edits, reviewed) {
        const did = applyEdits(reviewed.text, edits);
        text = did.text;
        return did.written;
      },
    },
    { ...options, onReview: (_, error) => error && said.push(error) },
  );
  up = live;
  await live.check();
  const seen = (what: string) =>
    [...root.querySelectorAll<HTMLElement>(what)].map((n) => (n.textContent ?? '').replaceAll('​', ''));
  return {
    root,
    said,
    seen,
    live,
    text: () => text,
    set: (next: string) => (text = next),
    row: (id: string) => root.querySelector<HTMLElement>(`.mq-row-item[data-finding="${id}"]`)!,
    async press(id: string, label: string, fill?: (card: HTMLElement) => void) {
      if (!root.querySelector(`.mq-card[data-finding="${id}"], [data-artifact="${id}"]`)) this.row(id).click();
      const detail = this.row(id).nextElementSibling as HTMLElement;
      fill?.(detail);
      [...detail.querySelectorAll('button')].find((b) => b.textContent === label)!.click();
      await vi.waitFor(() => expect(live.session.state.log.at(-1)?.id).toBe(id));
      await live.session.check();
      expect(said).toEqual([]);
    },
    gate: () => {
      const g = gate(live.pane.view()!, { ...live.pane.host, moment: 'finalize' });
      return [
        g.querySelector('.mq-q')?.textContent,
        ...[...g.querySelectorAll('.mq-missing-item')].map((li) => li.textContent),
      ];
    },
  };
}

test('the memo is corrected card by card, and finalize says what is left', async () => {
  const s = await open(await tape('pane-memo'), memo);
  expect(s.seen('.mq-row-item .mq-stamp').filter((w) => w === 'Correction')).toHaveLength(4);
  expect(s.seen('.mq-row-item .mq-stamp')).not.toContain('Alternative');
  expect(s.seen('.mq-status .mq-mark')).toEqual(['SECRET//FGI AUS GBR//NOFORN']);

  expect(s.text()).toBe(memo);
  expect(s.live.sure()).toHaveLength(4);
  const all = s.root.querySelector<HTMLButtonElement>('.mq-do button')!;
  expect(all.textContent).toBe('Apply the 4 corrections Marque is sure of');
  await s.live.applySure();
  expect(s.said).toEqual([]);
  expect(s.text()).toContain('(S//REL TO USA, FVEY)');
  expect(s.live.sure()).toHaveLength(0);
  expect(s.live.session.state.log.map((e) => e.value)).toEqual(Array(4).fill({ apply: true }));
  expect(s.seen('.mq-row-item .mq-stamp')).not.toContain('Correction');
  expect(s.root.querySelector('.mq-do button')).toBeNull();
});

test('a block on an unclassified document can be taken out, and put back', async () => {
  const start = page('UNCLASSIFIED', '(U) One.');
  const s = await open(await tape('pane-needless-block'), start);
  const id = s.live.pane.view()!.findings.find((f) => f.rule.predicate === 'authority_block_on_unclassified')!.id;
  expect(s.live.sure()).toHaveLength(0);
  s.row(id).click();
  const card = s.row(id).nextElementSibling as HTMLElement;
  expect(card.textContent).toContain('take the block out');
  expect(card.textContent).not.toContain('source list');
  expect(card.querySelector('.mq-mark')).toBeNull();
  expect([...card.querySelectorAll('button')].map((b) => b.textContent)).toEqual(
    expect.arrayContaining(['Take it out', 'Keep as written']),
  );
  s.row(id).click();
  await s.press(id, 'Take it out');
  expect(s.text()).toBe('UNCLASSIFIED\n\n(U) One.\n\nUNCLASSIFIED\n');
  const press = (what: string, label: string) =>
    [...s.root.querySelectorAll<HTMLElement>(what)].find((b) => b.textContent?.startsWith(label))!.click();
  press('[role=tab]', 'History');
  expect(s.seen('.mq-history .mq-mark')).toEqual([]);
  press('.mq-history button', 'Take back');
  await vi.waitFor(() => expect(s.live.session.state.log.at(-1)?.value).toBeNull());
  await s.live.check();
  expect(s.text()).toBe(start);
  expect(s.said).toEqual([]);
});

test('a block kept on an unclassified document stays, and the offer does not come back', async () => {
  const start = page('UNCLASSIFIED', '(U) One.');
  const s = await open(await tape('pane-needless-block-kept'), start);
  const of = () => s.live.pane.view()!.findings.filter((f) => f.rule.predicate === 'authority_block_on_unclassified');
  const [found] = of();
  await s.press(found!.id, 'Keep as written');
  s.set(start.replace('One.', 'One more.'));
  await s.live.check();
  expect(s.said).toEqual([]);
  expect(of().map((f) => f.overridden)).toEqual([true]);
  expect(s.text()).toContain(CAB);
});

test('a correction already written is taken back from History', async () => {
  const start = page('SECRET//NOFORN', '(S//NF) One.', '(S//NF/REL TO USA, GBR) Two.');
  const s = await open(await tape('pane-history'), start);
  await s.live.applySure();
  expect(s.text()).toContain('(S//NF) Two.');
  const press = (what: string, label: string) =>
    [...s.root.querySelectorAll<HTMLElement>(what)].find((b) => b.textContent?.startsWith(label))!.click();
  press('[role=tab]', 'History');
  press('.mq-history button', 'Take back');
  await vi.waitFor(() => expect(s.live.session.state.log.at(-1)?.value).toBeNull());
  await s.live.check();
  expect(s.text()).toBe(start);
  expect(s.live.sure()).toEqual([]);
  expect(s.said).toEqual([]);
  press('[role=tab]', 'History');
  expect(s.seen('.mq-history button')).toEqual([]);
});

test('a code on the gate has the help it has in the pane', async () => {
  const s = await open(await tape('pane-gate'), memo, { vocab });
  await s.live.applySure();
  await s.live.finalize();
  s.root.querySelector('.mq-last-look')!.append(render('(S//NF)', { help: ['NF'], vocab }));
  const code = s.root.querySelector<HTMLElement>('.mq-last .mq-tok')!;
  code.focus();
  expect(document.querySelector('.mq-tip[role=tooltip]')?.textContent).toContain(code.dataset.help);
});

test('the gate checks again first, counts what is left, and keeps focus and what was typed', async () => {
  const s = await open(await tape('pane-gate'), memo);
  await s.live.applySure();
  await s.live.finalize();
  const heading = () => s.seen('.mq-last .mq-q')[0];
  const field = (name: string) => s.root.querySelector<HTMLInputElement>(`.mq-last [data-draft="${name}"]`)!;
  const enter = async (input: HTMLInputElement, value: string) => {
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event('input'));
    const before = s.live.session.state.log.length;
    if (input.closest('form'))
      [...input.closest('form')!.querySelectorAll('button')].find((b) => b.textContent === 'Answer')!.click();
    else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await vi.waitFor(() => expect(s.live.session.state.log.length).toBe(before + 1));
    await s.live.session.check();
    expect(s.said).toEqual([]);
  };
  const mark = s.live.pane.view()!.findings.find((f) => f.asks)!;
  expect([mark.needs_person, mark.blocks]).toEqual(['required', 'never']);
  expect(s.seen('.mq-last .mq-section.must .mq-label')).toContain('Still open');
  expect(heading()).toBe('2 things before this can go out.');
  expect(document.activeElement?.textContent).toBe(heading());

  field('authority-block:derived_from').value = 'Example Gui';
  await enter(field(`${mark.id}:free`), '(S//NF)');
  expect(heading()).toBe('2 things before this can go out.');
  expect(s.seen('.mq-last .mq-section.must')).toEqual([]);
  await enter(field('authority-block:classified_by'), 'J. Doe, Analyst');
  expect(document.activeElement).toBe(field('authority-block:derived_from'));
  expect(field('authority-block:derived_from').value).toBe('Example Gui');
  await enter(field('authority-block:derived_from'), 'Example Guide, dated 20200101');
  await enter(field('authority-block:declassify_on'), '20450101');
  expect(heading()).toBe('One thing before this can go out.');
  [...s.root.querySelectorAll<HTMLButtonElement>('.mq-last button')].find((b) => b.textContent === 'Apply')!.click();
  await vi.waitFor(() => expect(heading()).toBe('Ready to finalize.'));
});

test('a paragraph with no portion mark stays a note, and the document can go out', async () => {
  const s = await open(await tape('pane-no-mark'), page('SECRET//NOFORN', '(S//NF) One.', 'Two has no mark.'));
  expect(s.seen('.mq-section-head .mq-label')).toContain('Before you finalize');
  await s.live.finalize();
  expect(s.seen('.mq-last .mq-q')[0]).toBe('Ready to finalize.');
  expect(s.seen('.mq-last .mq-section.must .mq-card')).toHaveLength(1);
  expect(s.seen('.mq-last .mq-acts button')).toEqual(['Answer', 'Not my call']);
});

test('a control Marque does not know stops holding the document once the person says it is right', async () => {
  const s = await open(await tape('pane-unknown'), page('SECRET//NOFORN', '(S//XYZZY) One.', '(S//NF) Two.'));
  const ask = s.live.pane.view()!.findings.find((f) => f.rule.predicate === 'unread')!;
  expect(ask.blocks).toBe('finalize');
  await s.press(ask.id, 'Answer', (card) => card.querySelector<HTMLInputElement>('input[type=radio]')!.click());
  await s.live.finalize();
  expect(s.seen('.mq-last .mq-q')[0]).toBe('Ready to finalize.');
});

test('a correction says what it adds where nothing stood, and can be taken back', async () => {
  const s = await open(await tape('pane-edge'), `SECRET\n\n(S//NF) One.\n\n${CAB}\n`);
  const [, foot] = s.live.sure();
  s.row(foot!).click();
  expect(s.seen('.mq-row-detail .mq-was')[0]).toBe('To addSECRET//NOFORN');
  expect(s.gate()).toEqual([
    'Not ready. The markings need work, and the document is missing pieces.',
    'Some markings are still wrong. Apply the corrections Marque offers, or fix them by hand.',
    'A page has no banner.',
  ]);
  await s.press(foot!, 'Apply');
  expect(s.text()).toMatch(/20450101\n\nSECRET\/\/NOFORN\n$/);
});

test('a banner line higher than its portions can be kept at the gate, and the choice is in the history', async () => {
  const s = await open(await tape('pane-higher-banner'), page('TOP SECRET//NOFORN', '(S//NF) One.'));
  const lines = s.live.pane.view()!.findings.filter((f) => f.can_keep_level);
  expect(lines).toHaveLength(1);
  await s.press(lines[0]!.id, 'Keep as written');
  await s.live.finalize();
  expect(s.seen('.mq-last .mq-q')[0]).toBe('Ready to finalize.');
  expect(s.text()).toMatch(/^TOP SECRET\/\/NOFORN\n/);
  expect(s.live.session.state.log.map((e) => e.act)).toEqual(['kept_as_written']);
});

test('an overall line higher than the document can be kept at the gate', async () => {
  const s = await open(
    await tape('pane-higher-overall'),
    `Overall Classification: TOP SECRET//NOFORN\n${page('SECRET//NOFORN', '(S//NF) One.')}`,
  );
  const line = s.live.pane.view()!.findings.find((f) => f.can_keep_level)!;
  await s.press(line.id, 'Keep as written');
  await s.live.finalize();
  expect(s.seen('.mq-last .mq-q')[0]).toBe('Ready to finalize.');
  expect(s.text()).toMatch(/^Overall Classification: TOP SECRET\/\/NOFORN\n/);
});

test('a blank Classified By line shows the ID to write, once', async () => {
  const s = await open(
    await tape('pane-classified-by'),
    page('SECRET//NOFORN', '(S//NF) One.').replace('Classified By: J. Doe, Analyst', 'Classified By:'),
    {},
    { classifier_id: 'az123456' },
  );
  expect(s.seen('.mq-do button')).toEqual(['Apply the correction Marque is sure of']);
  s.row(s.live.sure()[0]!).click();
  expect(
    s.seen('.mq-row-item, .mq-card, [data-artifact]').filter((w) => w.includes('Write it in the document')),
  ).toEqual([]);
  expect(s.seen('.mq-row-detail')[0]).toContain('To addaz123456Apply');
  expect(s.gate()[0]).toBe('One thing before this can go out.');
});

test('answering the page question brings the correction that follows from it', async () => {
  const s = await open(await tape('pane-orcon'), page('SECRET//ORCON/NOFORN', '(S//NF) One.', '(C//NF) Two.'));
  const ask = s.live.pane.view()!.findings.find((f) => f.asks)!;
  await s.press(ask.id, 'Answer', (card) => card.querySelectorAll<HTMLInputElement>('input[type=radio]')[2]!.click());
  const [fix] = s.live.sure();
  s.row(fix!).click();
  expect(s.seen('.mq-row-detail .mq-was .mq-mark')).toEqual(['(C//NF)', '(C//OC/NF)']);
});

test('pages with different banners show none for the whole document', async () => {
  const s = await open(
    await tape('pane-pages'),
    `SECRET//NOFORN\n\n(S//NF) One.\n\n${CAB}\n\nSECRET//NOFORN\n\f(C//NF) Second page.\n`,
  );
  expect(s.seen('.mq-status .mq-mark')).toEqual([]);
});

test('an engine that stops is said, nothing is written, and a retry picks up', async () => {
  const good = await tape('pane-stops');
  let down = true;
  const s = await open(
    {
      check: (t, r) => {
        if (down) throw new Error('stopped');
        return good.check(t, r);
      },
      proposals: good.proposals,
    },
    '(U) One.\n\n(U) Two.\n',
  );
  expect(s.said).toHaveLength(1);
  expect(s.seen('.mq-status .mq-stamp')).toEqual(['Stopped']);
  down = false;
  [...s.root.querySelectorAll('button')].find((b) => /again|retry/i.test(b.textContent ?? ''))!.click();
  await vi.waitFor(() => expect(s.seen('.mq-status .mq-stamp')).toEqual(['Ready']));
});

test('every part of it stands in one kit root, with a theme of its own', async () => {
  const s = await open(await tape('pane-memo'), memo);
  expect(s.root.classList.contains('mq')).toBe(true);
  for (const part of ['.mq-do button', '.mq-pane']) expect(s.root.querySelector(part)?.closest('.mq')).toBe(s.root);
  await s.live.finalize();
  expect(s.root.querySelector('.mq-last-look')?.closest('.mq')).toBe(s.root);
});

test('the reasons are picked from a list, with the full clause on focus, and written with their summaries', async () => {
  const s = await open(await tape('reasons'), 'SECRET//NOFORN\n\n(S//NF) One.\n\nSECRET//NOFORN\n');
  s.row('authority-block').click();
  const card = () => s.root.querySelector<HTMLElement>('.mq-card[data-artifact="authority-block"]')!;
  const press = (label: string) => [...card().querySelectorAll('button')].find((b) => b.textContent === label)!.click();
  const boxes = () => [...card().querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  expect(card().textContent).toContain('Waits on Derived from or Reason');
  expect(boxes()).toHaveLength(0);

  press('Pick a reason');
  expect(boxes()).toHaveLength(9);
  expect(document.activeElement).toBe(boxes()[0]);
  const c = boxes()[2]!;
  const tip = document.getElementById(c.getAttribute('aria-describedby')!)!;
  expect(c.labels![0]!.textContent).toContain('intelligence activities, sources or methods');
  expect(c.labels![0]!.contains(tip)).toBe(false);
  expect(tip.textContent).toContain('including covert action');
  expect(tip.textContent).toContain('E.O. 13526, section 1.4');
  expect(tip.hidden).toBe(true);
  c.focus();
  expect(tip.hidden).toBe(false);
  boxes()[3]!.focus();
  expect([...card().querySelectorAll('.mq-pick .mq-tip:not([hidden])')]).toHaveLength(1);
  c.focus();
  c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  expect(tip.hidden).toBe(true);
  expect(card()).not.toBeNull();

  boxes()[3]!.click();
  c.click();
  await s.live.check();
  expect(boxes().map((b) => b.checked)).toEqual([false, false, true, true, ...Array(5).fill(false)]);
  [...c.closest('.mq-field')!.querySelectorAll('button')].find((b) => b.textContent === 'Fill in')!.click();
  await vi.waitFor(() => expect(s.live.session.state.log).toHaveLength(1));
  await s.live.check();
  expect(s.live.session.state.log[0]!.value?.fields?.reason).toBe(
    '1.4(c), intelligence activities, sources or methods, or cryptology; 1.4(d), foreign relations or foreign activities of the United States',
  );
  expect(card().textContent).toContain('Not needed: Reason is filled in.');
  [...card().querySelectorAll<HTMLElement>('[data-change="authority-block:reason"]')][0]!.click();
  expect(boxes().filter((b) => b.checked)).toHaveLength(2);

  press('Not my call');
  await vi.waitFor(() => expect(s.live.session.state.log.at(-1)?.act).toBe('declined'));
  await s.live.check();
  if (!card()) s.row('authority-block').click();
  expect(card().textContent).toContain('Marked not your call. Someone still has to fill this in.');
  expect(card().textContent).toContain('Not needed: Reason is filled in.');
  expect(s.text()).not.toContain('Reason:');
  expect(s.said).toEqual([]);
});
