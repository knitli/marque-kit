// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vite-plus/test';
import { render as mark, masked } from '../../src/marking.ts';
import { artifact, card, gate, mount, pane, receipt, rung, UNDO_MS } from '../../src/render.ts';
import { cite, passage, why } from '../../src/help.ts';
import { withChoices } from '../../../core/test/choices-doc.ts';
import { parseNativeDocumentReadinessJson, parseNativeSourceMarkingV3Json } from '@knitli/marque-kit-core/native-wire';
import { readSourceMarkingProposal, sourceMarkingEvaluationBasis } from '@knitli/marque-kit-core/native-proposal';
import {
  appendAct,
  acceptedReplacements,
  docView,
  documentReadinessEvaluationBasis,
  empty,
  record,
  snapshot,
  writeConfirmationToken,
} from '@knitli/marque-kit-core/state';
import type {
  ActAppendRequest,
  AppendActResult,
  Doc,
  Host,
  EvaluationBasis,
  FindingView,
  Moment,
  State,
} from '@knitli/marque-kit-core/types';

const memo = withChoices(
  JSON.parse(readFileSync(join(import.meta.dirname, '../../../../fixtures/memo.findings.json'), 'utf8')) as Doc,
);
const P2 = 'f-p2-rel-to-separator',
  P3 = 'f-p3-ownership',
  P4 = 'f-p4-portion-mark-absent',
  P5 = 'f-p5-noforn-rel-conflict';
const doc = docView(memo, empty());
const f = (id: string, d: Doc = doc): FindingView => d.findings.find((x) => x.id === id)!;
const buttons = (n: Element): string[] => [...n.querySelectorAll('button')].map((b) => b.textContent ?? '');
const asking = doc.findings.filter((x) => x.asks);
const inMemoryAppender = (initial: State = empty()) => {
  let state = initial;
  return {
    get state() {
      return state;
    },
    append: async (request: ActAppendRequest): Promise<AppendActResult> => {
      const result = appendAct(state, request);
      state = result.state;
      return result;
    },
  };
};
const flushAppend = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

describe('question first', () => {
  test.each(asking.map((x) => [x.id, x]))('%s: the question is the heading, before what Marque says', (_, x) => {
    const c = card(x);
    const h = c.querySelector('h3.mq-q');
    expect(h?.textContent).toBe(x.asks!.text);
    const said = [...c.querySelectorAll('p.mq-p')].find((p) => p.textContent === x.says.text);
    expect(said).toBeTruthy();
    expect(h!.compareDocumentPosition(said!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('a finding that is the same at many places is one card that says where else it is', () => {
  const note = { ...f(P5), asks: null, portion: undefined, anchor: { kind: 'span', portion: 2, span: [10, 12] } };
  const at = (...portions: number[]): FindingView =>
    ({
      ...note,
      also_at: portions.map((portion, i) => ({ kind: 'span', portion, span: [100 + i * 10, 102 + i * 10] })),
    }) as unknown as FindingView;
  const says = (x: FindingView): string[] => [...card(x).querySelectorAll('p.mq-p')].map((p) => p.textContent ?? '');
  test.each([
    [[3], 'The same at paragraph 3.'],
    [[3, 5], 'The same at paragraph 3 and paragraph 5.'],
    [[2], 'The same at 1 other place.'],
    [
      [3, 3, 4, 5, 6, 7, 8, 9],
      'The same at paragraph 3, paragraph 4, paragraph 5, paragraph 6, paragraph 7 and 2 other places.',
    ],
  ])('%j', (portions, line) => {
    expect(says(at(...portions))).toContain(line);
  });
  test('a finding at one place has no such line', () => {
    expect(says(note as unknown as FindingView).some((line) => line.startsWith('The same at'))).toBe(false);
  });
});

describe('the count of findings that need the person agrees in number', () => {
  const required = memo.findings.find((x) => x.id === P3)!;
  const withRequired = (n: number): Doc =>
    docView(
      {
        ...memo,
        artifacts: [],
        findings: Array.from({ length: n }, (_, i) => ({ ...required, id: `${P3}-${i}`, depends_on: [] })),
      } as Doc,
      empty(),
    );
  test('one finding needs you', () => {
    expect(pane(withRequired(1)).querySelector('.mq-stamp.attn')?.textContent).toBe('1 needs you');
  });
  test('two findings need you', () => {
    expect(pane(withRequired(2)).querySelector('.mq-stamp.attn')?.textContent).toBe('2 need you');
  });
  test.each([
    [1, '1 needs you'],
    [2, '2 need you'],
  ])('the status line agrees too: %i', (n, said) => {
    expect(pane(withRequired(n)).querySelector('.mq-status .mq-stamp.attn')?.textContent).toBe(said);
  });
});

describe('ordinary lint transformation receipts', () => {
  const sample: NonNullable<Doc['document']['intake']> & {
    candidates: Array<{ observation: number; span: [number, number]; private: string }>;
    source_occurrences: unknown[];
    claims: unknown[];
  } = {
    status: 'complete' as const,
    transformation_count: 1,
    transformations: [{ kind: 'normalized_ascii_case', span: [7, 9] as [number, number], observation: 0 }],
    candidate_count_emitted: 1,
    candidates: [{ observation: 0, span: [6, 17], private: 'candidate evidence must not be rendered' }],
    source_occurrences: [
      {
        index: 0,
        source_group: 0,
        span: [0, 1],
        outcome: 'admitted',
        value: { kind: 'classification', classification: 'GRANTED SECRET evidence must stay masked' },
      },
    ],
    claims: [
      { occurrence: 0, value: { kind: 'classification', classification: 'grant evidence must not be rendered' } },
    ],
  };

  test('shows only the read-only kind, original byte span, and owning observation', () => {
    const d: Doc = { ...memo, document: { ...memo.document, intake: sample } };
    const p = pane(d, { readOnly: true });
    const receipt = p.querySelector<HTMLDetailsElement>('details.mq-transform-receipt')!;
    receipt.open = true;
    expect(receipt.querySelector('summary')?.textContent).toBe('Source transformations · 1 recorded');
    expect(receipt.textContent).toContain('Normalized ASCII case');
    expect(receipt.textContent).toContain('Original byte span 7–9');
    expect(receipt.textContent).toContain('Owning observation 0');
    expect(receipt.textContent).not.toContain('candidate evidence');
    expect(receipt.textContent).not.toContain('GRANTED SECRET');
    expect(receipt.textContent).not.toContain('grant evidence');
    expect(receipt.querySelector('button, input, textarea, select')).toBeNull();
    expect(buttons(p)).toEqual(buttons(pane(memo, { readOnly: true })));
    expect(p.querySelector('.mq-stamp')?.textContent).toBe(
      pane(memo, { readOnly: true }).querySelector('.mq-stamp')?.textContent,
    );
  });

  test('reports a bounded projection as partial and preserves the cutoff', () => {
    const d: Doc = {
      ...memo,
      document: {
        ...memo.document,
        intake: {
          status: 'partial',
          transformation_count: 500,
          transformations: sample.transformations,
          candidate_count_emitted: 1,
          candidates: sample.candidates,
          projection_cutoff: { phase: 'projection', resource: 'output_bytes' },
        },
      },
    };
    const receipt = pane(d).querySelector<HTMLDetailsElement>('details.mq-transform-receipt')!;
    receipt.open = true;
    expect(receipt.querySelector('summary')?.textContent).toBe('Source transformations · partial · 1 of 500 retained');
    expect(receipt.textContent).toContain('projection stopped at output bytes');
    const documentState = d.document;
    pane(d);
    expect(d.document).toBe(documentState);
  });

  test.each(['refused', 'unavailable'])('%s receipts do not render stale rows or claim completeness', (status) => {
    const intake = {
      status,
      get transformation_count() {
        throw new Error('refused receipts must be handled before reading stale counts');
      },
      get transformations() {
        throw new Error('refused receipts must be handled before reading stale rows');
      },
      get candidates() {
        throw new Error('refused receipts must be handled before reading candidate references');
      },
    } as unknown as NonNullable<Doc['document']['intake']>;
    const d: Doc = { ...memo, document: { ...memo.document, intake } };
    const receipt = pane(d).querySelector('details.mq-transform-receipt')!;
    expect(receipt.querySelector('summary')?.textContent).toBe(`Source transformations · ${status}`);
    expect(receipt.textContent).toContain('A complete transformation receipt was not available.');
    expect(receipt.querySelector('ul.mq-transforms')).toBeNull();
    expect(receipt.textContent).not.toContain('Original byte span');
  });

  test.each([
    { status: 'complete' },
    { status: 'complete', transformation_count: 0 },
    { status: 'complete', transformation_count: 2, transformations: sample.transformations },
  ])('missing count or rows cannot claim complete-empty or complete receipt (%j)', (input) => {
    const intake = input as unknown as NonNullable<Doc['document']['intake']>;
    const d: Doc = { ...memo, document: { ...memo.document, intake } };
    const summary = pane(d).querySelector('details.mq-transform-receipt summary')?.textContent;
    expect(summary).not.toBe('Source transformations · none recorded');
    expect(summary).not.toBe('Source transformations · 2 recorded');
    expect(summary).toContain('incomplete');
  });

  test('mounted protected view filters malformed rows and never renders unknown wire strings', () => {
    const privateValue = 'GRANTED SECRET must never be rendered';
    const intake = {
      status: 'complete',
      transformation_count: 4,
      transformations: [
        { kind: 'normalized_ascii_case', span: [5, 5], observation: 1 },
        { kind: privateValue, span: [0, 2], observation: 0 },
        { kind: 'missing_opening_delimiter_at_boundary', span: [8, 4], observation: 0 },
        { kind: 'normalized_ascii_case', span: [0, 1], observation: privateValue },
        { kind: 'toString', span: [6, 7], observation: 1 },
        { kind: 'constructor', span: [6, 7], observation: 1 },
        { kind: '__proto__', span: [6, 7], observation: 1 },
      ],
      candidate_count_emitted: 1,
      projection_cutoff: { resource: 'toString' },
      candidates: [{ observation: 1, span: [5, 10], private: privateValue }],
      source_occurrences: [{ value: privateValue }],
      claims: [{ value: privateValue }],
    } as unknown as Doc['document']['intake'];
    const d: Doc = { ...memo, document: { ...memo.document, intake } };
    const root = document.createElement('div');
    document.body.append(root);
    const mounted = mount(root, { doc: d, readOnly: true });
    const receipt = root.querySelector<HTMLDetailsElement>('details.mq-transform-receipt')!;
    receipt.open = true;
    expect(receipt.querySelector('summary')?.textContent).toContain('incomplete');
    expect(receipt.querySelectorAll('li.mq-transform')).toHaveLength(1);
    expect(receipt.textContent).toContain('Normalized ASCII case');
    expect(receipt.textContent).toContain('Original byte span 5–5');
    expect(receipt.textContent).toContain('Owning observation 1');
    expect(receipt.textContent).not.toContain(privateValue);
    expect(receipt.textContent).not.toContain('missing_opening_delimiter_at_boundary');
    expect(receipt.textContent).not.toContain('toString');
    expect(receipt.textContent).not.toContain('constructor');
    expect(receipt.textContent).not.toContain('__proto__');
    expect(receipt.querySelector('button, input, textarea, select')).toBeNull();
    mounted.destroy();
    root.remove();
  });

  test('a missing list separator row owned by a containing candidate is recorded and listed', () => {
    const intake = {
      status: 'complete',
      transformation_count: 1,
      transformations: [{ kind: 'missing_list_separator', span: [130, 138], observation: 1 }],
      candidate_count_emitted: 2,
      candidates: [
        { observation: 0, span: [0, 20] },
        { observation: 1, span: [120, 150] },
      ],
    } as unknown as NonNullable<Doc['document']['intake']>;
    const d: Doc = { ...memo, document: { ...memo.document, intake } };
    const receipt = pane(d, { readOnly: true }).querySelector<HTMLDetailsElement>('details.mq-transform-receipt')!;
    expect(receipt.querySelector('summary')?.textContent).toBe('Source transformations · 1 recorded');
    expect(receipt.querySelectorAll('li.mq-transform')).toHaveLength(1);
    expect(receipt.textContent).toContain('Read a list entry as separate codes where a separator was missing');
    expect(receipt.textContent).toContain('Original byte span 130–138');
    expect(receipt.textContent).toContain('Owning observation 1');
    expect(receipt.textContent).not.toContain('missing_list_separator');
  });

  test('an unknown kind beside a known one is dropped and the receipt says incomplete', () => {
    const intake = {
      status: 'complete',
      transformation_count: 2,
      transformations: [
        { kind: 'missing_list_separator', span: [130, 138], observation: 1 },
        { kind: 'some_future_kind', span: [130, 138], observation: 1 },
      ],
      candidate_count_emitted: 1,
      candidates: [{ observation: 1, span: [120, 150] }],
    } as unknown as NonNullable<Doc['document']['intake']>;
    const d: Doc = { ...memo, document: { ...memo.document, intake } };
    const receipt = pane(d, { readOnly: true }).querySelector<HTMLDetailsElement>('details.mq-transform-receipt')!;
    expect(receipt.querySelector('summary')?.textContent).toBe('Source transformations · incomplete · 1 of 2 retained');
    expect(receipt.querySelectorAll('li.mq-transform')).toHaveLength(1);
    expect(receipt.textContent).not.toContain('some_future_kind');
  });

  test('missing and invented owners cannot be shown as transformation receipts', () => {
    const intake = {
      status: 'complete',
      transformation_count: 3,
      candidate_count_emitted: 1,
      transformations: [
        { kind: 'normalized_ascii_case', span: [6, 7], observation: 0 },
        { kind: 'normalized_ascii_case', span: [6, 7] },
        { kind: 'normalized_ascii_case', span: [6, 7], observation: 99 },
      ],
      candidates: [{ observation: 0, span: [5, 10] }],
    } as unknown as NonNullable<Doc['document']['intake']>;
    const d: Doc = { ...memo, document: { ...memo.document, intake } };
    const root = document.createElement('div');
    document.body.append(root);
    const mounted = mount(root, { doc: d, readOnly: true });
    const receipt = root.querySelector<HTMLDetailsElement>('details.mq-transform-receipt')!;
    receipt.open = true;
    expect(receipt.querySelector('summary')?.textContent).toBe('Source transformations · incomplete · 1 of 3 retained');
    expect(receipt.textContent).toContain('Owning observation 0');
    expect(receipt.textContent).not.toContain('Owning observation 99');
    mounted.destroy();
    root.remove();
  });

  test('over-bound receipt arrays are not traversed', () => {
    const rows = Array.from({ length: 8_192 });
    Object.defineProperty(rows, '0', {
      get() {
        throw new Error('over-bound rows must not be read');
      },
    });
    const intake = {
      status: 'complete',
      transformation_count: 8_192,
      candidate_count_emitted: 1,
      transformations: rows,
      candidates: [{ observation: 0, span: [0, 1] }],
    } as unknown as NonNullable<Doc['document']['intake']>;
    const d: Doc = { ...memo, document: { ...memo.document, intake } };
    const root = document.createElement('div');
    document.body.append(root);
    const mounted = mount(root, { doc: d, readOnly: true });
    const summary = root.querySelector('details.mq-transform-receipt summary')?.textContent;
    expect(summary).toBe('Source transformations · incomplete · 0 of 8192 retained');
    mounted.destroy();
    root.remove();
  });
});

describe('the pane follows the cursor (MD-0008)', () => {
  test('update({ open }) opens that card and leaves focus in the document; null closes it', async () => {
    const box = document.createElement('div'),
      root = document.createElement('div');
    for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    box.append(root);
    document.body.append(box);
    const outside = Object.assign(document.createElement('input'), { id: 'word' });
    document.body.append(outside);
    outside.focus();
    const opened: (string | null)[] = [];
    const p = mount(root, { doc: memo, onOpen: (x) => opened.push(x?.id ?? null) });
    const row = () => root.querySelector(`.mq-row-item[data-finding="${P3}"]`);
    p.update({ open: P3 });
    await new Promise((r) => setTimeout(r));
    expect(row()?.classList.contains('open')).toBe(true);
    expect(document.activeElement).toBe(outside);
    p.update({ open: null });
    await new Promise((r) => setTimeout(r));
    expect(row()?.classList.contains('open')).toBe(false);
    expect(opened).toEqual([P3, null]);
    p.destroy();
    box.remove();
    outside.remove();
  });
});

describe('a free answer is always there', () => {
  for (const moment of ['editing', 'finalize', 'send'] as Moment[])
    test.each(asking.map((x) => [x.id, x]))(`%s at ${moment}`, (_, x) => {
      const c = card(x, { moment, onAct: () => {} });
      expect(c.querySelector('form.mq-ask input[type=text]')).toBeTruthy();
      expect(buttons(c)).not.toContain('Not my call');
      expect(buttons(c).includes('Ask me at finalize')).toBe(rung(x, moment) !== 'blocking');
    });
});

describe('no Undo on a fix the person must own', () => {
  test.each([P3, P4])('%s offers no Keep as written and no Undo', (id) => {
    expect(buttons(card(f(id)))).not.toEqual(expect.arrayContaining(['Keep as written']));
    expect(buttons(card(f(id)))).not.toContain('Undo');
  });
  test.each([P2, P5])('%s, Noticeable or Advisory, can be kept as written', (id) => {
    expect(buttons(card(f(id), { onAct: () => {} }))).toContain('Keep as written');
  });
});

describe('an override is recorded, never hidden', () => {
  const s = record(empty(), P2, 'kept_as_written', null, 't0', snapshot(f(P2)));
  const d = docView(memo, s);
  test('the card says it will be reported', () => {
    expect(card(f(P2, d)).textContent).toContain('Kept as written. Marque will report it.');
  });
  test('the receipt lists it', () => {
    expect(receipt(d).textContent).toContain('kept as written');
  });
});

describe('a banner line higher than its portions', () => {
  const higher: FindingView = {
    ...doc.findings[0]!,
    marking: { as_written: { text: 'TOP SECRET//NOFORN' }, shape: 'recognized' },
    outcome: { kind: 'generated', result: { text: 'SECRET//NOFORN' } },
    asks: null,
    needs_person: 'optional',
    blocks: 'finalize',
  };
  for (const moment of ['editing', 'finalize', 'send'] as Moment[])
    test(`can be kept while ${moment}, and no other correction gains the button`, () => {
      const acts: string[] = [];
      const host: Host = { moment, onAct: (_, act) => acts.push(act) };
      const c = card({ ...higher, can_keep_level: true }, host);
      expect(buttons(c)).toEqual(expect.arrayContaining(['Apply', 'Keep as written']));
      [...c.querySelectorAll('button')].find((b) => b.textContent === 'Keep as written')!.click();
      expect(acts).toEqual(['kept_as_written']);
      expect(buttons(card(higher, host))).not.toContain('Keep as written');
    });
});

describe('gold is must-act only', () => {
  for (const moment of ['editing', 'finalize'] as Moment[])
    test.each(doc.findings.map((x) => [x.id, x]))(`%s at ${moment}`, (_, x) => {
      const r = rung(x, moment);
      const c = card(x, { moment });
      if (c.classList.contains('must-act')) expect(['action', 'blocking']).toContain(r);
      if (r === 'quiet' || r === 'noticeable') expect(c.querySelector('.must-act, .mq-stamp.attn')).toBeNull();
    });
});

describe('masks', () => {
  const text = '(S//REL TO USA, GBR)';
  test('an owner the document names is drawn in full in every form (MD-0028)', () => {
    for (const form of ['full', 'folded', 'summary', 'diff'] as const) {
      const m = mark('(//DEU S//FGI GBR//NF)', { form });
      expect(m.textContent).toContain('FGI GBR');
      expect(m.querySelector('.mq-mask')).toBeNull();
    }
  });
  test('an unidentified span is drawn as a mask, and its bytes are gone', () => {
    const m = mark({ text, masks: [{ kind: 'unidentified', span: [16, 19] }] });
    expect(m.textContent).not.toContain('GBR');
    expect(m.querySelector('.mq-mask')?.textContent).toBe('___');
  });
  test('mismatched tokens and covered fragment metadata do not escape visible, copy or accessible output', () => {
    const m = mark({
      text: 'PUBLIC HIDE END',
      layers: [{ tokens: [{ t: 'PUBLIC HIDE END-CANARY', help: 'CANARY-HELP' }] }],
      masks: [{ kind: 'unidentified', span: [7, 11] }],
    });
    expect(m.textContent).toBe('PUBLIC ____ END');
    expect(m.outerHTML).not.toContain('CANARY');
    expect(m.outerHTML).not.toContain('HIDE');
    expect(m.getAttribute('aria-label')).not.toContain('HIDE');
    expect(m.dataset.text).toBe('PUBLIC  END');
  });
  test('partial token metadata cannot identify masked content', () => {
    const m = mark({
      text: 'PUBLIC HIDE END',
      layers: [{ tokens: [{ t: 'PUBLIC HIDE END', help: 'HIDE' }] }],
      masks: [{ kind: 'unidentified', span: [7, 11] }],
    });
    expect(m.outerHTML).not.toContain('HIDE');
    expect(m.textContent).toBe('PUBLIC ____ END');
  });
  test('unbound inline mask suppresses ambiguous text', () => {
    const m = mark({
      text: 'PUBLIC SECRET END',
      layers: [{ tokens: [{ t: 'PUBLIC ' }, { t: '', mask: { kind: 'unidentified', len: 2 } }, { t: 'END' }] }],
      masks: [],
    });
    expect(m.outerHTML).not.toContain('SECRET');
    expect(m.dataset.text).toBe('');
  });
  test('a mask with neither span nor layer is drawn at the end, and kept in the plain text', () => {
    const m = mark({ text, masks: [{ kind: 'unidentified', len: 3 }] });
    expect(m.querySelector('.mq-mask')?.textContent).toBe('___');
    expect(masked({ text, masks: [{ kind: 'unidentified', len: 3 }] })).toBe(`${text}___`);
  });
});

describe('no internal id reaches a person', () => {
  const ids = [...memo.findings, ...memo.document.artifacts].map((x) => x.id);
  test('the pane', () => {
    const t = pane(doc).textContent ?? '';
    for (const id of ids) expect(t).not.toContain(id);
  });
  test('the gate, cards open', () => {
    const t = gate(doc, { moment: 'finalize' }).textContent ?? '';
    for (const id of ids) expect(t).not.toContain(id);
  });
  test('the gate never claims readiness without current complete evaluation and host confirmation', () => {
    const b: EvaluationBasis = {
      sourceRevisions: { document: 'source' },
      selectionRevision: 'selection',
      relationshipRevision: 'relations',
      contextRevision: 'context',
      policyRevision: 'policy',
      declarationsRevision: 'declarations',
      scope: 'document',
      operation: 'send',
      evaluationContextRevision: 'send',
      targetProfile: 'default',
      questionRevisions: {},
      artifactRevisions: {},
      replacements: {},
    };
    const readyDoc: Doc = {
      findings: [],
      document: {
        blocking: [],
        artifacts: [],
        pending: [],
        awaitingWrites: [],
        evaluation: { basis: b, completion: 'complete', requirements: [], snapshotReady: true },
      },
    };
    const host = { moment: 'finalize' as const, currentBasis: b };
    expect(gate(readyDoc, host).textContent).toContain('Ready to finalize.');

    const incomplete = {
      ...readyDoc,
      document: {
        ...readyDoc.document,
        evaluation: { ...readyDoc.document.evaluation!, completion: 'incomplete' as const, snapshotReady: false },
      },
    };
    const missing = { ...readyDoc, document: { ...readyDoc.document, evaluation: undefined } };
    const stale = {
      ...readyDoc,
      document: {
        ...readyDoc.document,
        evaluation: { ...readyDoc.document.evaluation!, basis: { ...b, contextRevision: 'changed' } },
      },
    };
    const awaitingWrite = { ...readyDoc, document: { ...readyDoc.document, awaitingWrites: ['f-p3@0'] } };
    const failedCheckHost = {
      ...host,
      requiredAcceptanceChecks: ['outgoing-saved'],
      acceptanceChecks: {
        'outgoing-saved': writeConfirmationToken('outgoing-saved', { ...b, contextRevision: 'old' })!,
      },
    };
    for (const [candidate, candidateHost] of [
      [incomplete, host],
      [missing, host],
      [stale, host],
      [awaitingWrite, host],
      [readyDoc, failedCheckHost],
    ] as const) {
      const text = gate(candidate, candidateHost).textContent ?? '';
      expect(text).toContain('Not ready.');
      expect(text).not.toContain('Ready to finalize.');
    }
  });
  test('the gate says what the markings leave out, once for each thing', () => {
    const lacking = (edit: (wire: Record<string, any>) => void): string => {
      const wire = JSON.parse(
        readFileSync(
          join(import.meta.dirname, '../../../core/test/fixtures/native-document-readiness-v1-missing-pieces.fixture'),
          'utf8',
        ),
      );
      wire.marking_findings = 'not_ready';
      edit(wire);
      const verdict = parseNativeDocumentReadinessJson(JSON.stringify(wire), 65_536);
      const doc: Doc = {
        findings: [],
        document: {
          blocking: [],
          artifacts: [],
          pending: [],
          awaitingWrites: [],
          native_document_readiness: verdict,
        },
      };
      const g = gate(doc, { moment: 'finalize', currentBasis: documentReadinessEvaluationBasis(verdict)! });
      return [
        g.querySelector('.mq-q')?.textContent,
        ...[...g.querySelectorAll('.mq-missing-item')].map((li) => li.textContent),
      ].join('\n');
    };
    const row = (names: string[] | null) => ({ contribution_id: 'c1', start: '107', end: '114', names });
    const both = lacking((w) => (w.implied_not_written = [row(['RELIDO']), row(['RELIDO']), row(null)]));
    expect(both).toBe(
      [
        'Not ready. The document is missing pieces it has to have.',
        'A page has no banner.',
        'The authority block needs a Derived From line, or a Reason line.',
        '2 markings leave out RELIDO.',
        'A marking leaves out something it must say.',
      ].join('\n'),
    );
    const alone = lacking((w) => {
      w.missing_pieces = [];
      w.required_pieces = 'ready';
      w.implied_not_written = [row(['NOFORN'])];
    });
    const overall = lacking((w) => {
      w.missing_pieces = [{ piece: 'overall_classification', contribution_id: 'c1', start: '0', end: '14' }];
    });
    expect(overall).toContain('The first page does not give the overall classification of the document.');
    expect(alone).toBe(
      'Not ready. The document has a marking that leaves out something it must say.\nA marking leaves out NOFORN.',
    );
  });
  test('the gate names the pieces a classified document lacks, in plain words', () => {
    const verdict = (name: string) =>
      parseNativeDocumentReadinessJson(
        readFileSync(
          join(import.meta.dirname, `../../../core/test/fixtures/native-document-readiness-v1-${name}.fixture`),
          'utf8',
        ),
        65_536,
      );
    const lacking: Doc = {
      findings: [],
      document: {
        blocking: [],
        artifacts: [],
        pending: [],
        awaitingWrites: [],
        native_document_readiness: verdict('missing-pieces'),
      },
    };
    const current = documentReadinessEvaluationBasis(lacking.document.native_document_readiness!)!;
    const g = gate(lacking, { moment: 'finalize', currentBasis: current });
    const text = g.textContent ?? '';
    expect(text).toContain(
      'Not ready. A classified document needs a banner on every page and a complete authority block.',
    );
    expect([...g.querySelectorAll('.mq-missing-item')].map((li) => li.textContent)).toEqual([
      'A page has no banner.',
      'The authority block needs a Derived From line, or a Reason line.',
    ]);
    expect(text).not.toContain('derived_from_or_reason');
    expect(text).not.toContain('page_banner');

    const stale = gate(lacking, { moment: 'finalize', currentBasis: { ...current, contextRevision: 'edited' } });
    expect(stale.querySelector('.mq-missing')).toBeNull();
    expect(stale.textContent).toContain('Marque needs to check the current document');
    expect(gate(lacking, { moment: 'finalize' }).querySelector('.mq-missing')).toBeNull();

    const findingsOnly = {
      ...lacking,
      document: { ...lacking.document, native_document_readiness: verdict('not-ready') },
    };
    const other = gate(findingsOnly, { moment: 'finalize' });
    expect(other.querySelector('.mq-missing')).toBeNull();
    expect(other.textContent).toContain('Not ready.');
  });
  test('a notice with no text to insert is a question, with a typed answer', () => {
    const verdict = parseNativeDocumentReadinessJson(
      readFileSync(
        join(
          import.meta.dirname,
          '../../../core/test/fixtures/native-document-readiness-v1-notices-without-text.fixture',
        ),
        'utf8',
      ),
      65_536,
    );
    const noticed: Doc = {
      findings: [],
      document: { blocking: [], artifacts: [], pending: [], awaitingWrites: [], native_document_readiness: verdict },
    };
    const host: Host = { currentBasis: documentReadinessEvaluationBasis(verdict)!, moment: 'finalize' };
    const cards = [...gate(noticed, host).querySelectorAll<HTMLElement>('.mq-card')];
    const sigma = cards.find((c) => c.textContent?.includes('SIGMA category need'))!;
    const stray = cards.find((c) => c.textContent?.includes('CNWDI statement belong'))!;
    for (const card of [sigma, stray]) {
      expect(card.classList.contains('can-act')).toBe(true);
      expect(card.querySelector('blockquote')).toBeNull();
      expect(card.querySelector('.mq-field input')).not.toBeNull();
      expect([...card.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Answer']);
      expect(card.querySelector('.mq-field label')!.textContent).toBe('Type your answer');
      [...card.querySelectorAll('button')].find((b) => b.textContent === 'Answer')!.click();
      expect(card.querySelector('.err')!.textContent).toBe('Type an answer.');
    }
  });
  test('a notice from a source is a few words, with the rest behind Why?, and never gold', () => {
    const wire = JSON.parse(
      readFileSync(
        join(
          import.meta.dirname,
          '../../../core/test/fixtures/native-document-readiness-v1-notices-from-sources.fixture',
        ),
        'utf8',
      ),
    );
    const shown = (from: unknown) => {
      const verdict = parseNativeDocumentReadinessJson(JSON.stringify(from), 65_536);
      const noticed: Doc = {
        findings: [],
        document: { blocking: [], artifacts: [], pending: [], awaitingWrites: [], native_document_readiness: verdict },
      };
      return gate(noticed, { currentBasis: documentReadinessEvaluationBasis(verdict)!, moment: 'finalize' });
    };
    const g = shown(wire);
    const card = g.querySelector<HTMLElement>('.mq-card')!;
    expect(g.querySelector('.must-act')).toBeNull();
    expect(card.querySelector('.mq-q')!.textContent).toBe('Restricted Data warning may be needed.');
    expect([...card.children].filter((c) => c.matches('p')).map((c) => c.textContent)).toEqual([
      'From cable.txt and 2 more.',
    ]);
    const why = card.querySelector('details')!;
    expect(why.open).toBe(false);
    expect(why.querySelector('summary')!.textContent).toBe('Why?');
    expect(why.textContent).toContain('site-visit.txt has a marking that needs it.');
    expect(card.querySelector('.mq-field')).toBeNull();
    expect([...card.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Insert this text']);
    const unread = 'Marque found no markings it can read in notes.txt. Mark it, or check it for notices yourself.';
    expect([...g.querySelectorAll('.mq-missing-item')].map((li) => li.textContent)).toContain(unread);

    const alone = shown({ ...wire, missing_pieces: [] });
    expect(alone.querySelector('.mq-q')!.textContent).toBe('Not ready. Marque could not finish checking a source.');
    expect([...alone.querySelectorAll('.mq-missing-item')].map((li) => li.textContent)).toEqual([unread]);
  });
  test('an open notice shows its text while writing, and a missing required one holds the gate', () => {
    const verdict = parseNativeDocumentReadinessJson(
      readFileSync(
        join(import.meta.dirname, '../../../core/test/fixtures/native-document-readiness-v1-notices.fixture'),
        'utf8',
      ),
      65_536,
    );
    const noticed: Doc = {
      findings: [],
      document: { blocking: [], artifacts: [], pending: [], awaitingWrites: [], native_document_readiness: verdict },
    };
    const currentBasis = documentReadinessEvaluationBasis(verdict)!;
    const inserted: string[] = [];
    const acts: string[] = [];
    const host: Host = {
      currentBasis,
      onNotice: (r) => {
        acts.push(r.act);
        if (r.act !== 'declined') inserted.push(r.text);
      },
    };
    const writing = pane(noticed, { ...host, moment: 'editing' });
    const cards = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.mq-card')];
    expect(cards(writing).map((c) => c.querySelector('.mq-q')?.textContent)).toEqual([
      'The Restricted Data warning is not word for word.',
      'This document needs the LES warning.',
      'This document needs the IMCON notice.',
      'Did your source have a warning like this?',
    ]);
    expect(writing.querySelector('.must-act')).toBeNull();
    expect(writing.textContent).not.toContain('Nothing needs you.');
    cards(writing)[1]!.querySelector('button')!.click();
    expect(inserted[0]).toContain('LAW ENFORCEMENT SENSITIVE: The information marked (U//LES)');

    const g = gate(noticed, { ...host, moment: 'finalize' });
    expect(g.textContent).toContain('Not ready. The document needs 2 warnings or notices.');
    expect(cards(g).map((c) => c.classList.contains('must-act'))).toEqual([false, true, true, false]);
    expect(g.textContent).not.toContain('source_may_carry_it');
    const readOnly = gate(noticed, { ...host, moment: 'finalize', readOnly: true });
    expect(readOnly.querySelector('.mq-card input')).toBeNull();
    expect(readOnly.querySelector('.mq-card button.ghost')).toBeNull();

    const question = cards(writing)[3]!;
    const press = (label: string) =>
      [...question.querySelectorAll('button')].find((b) => b.textContent === label)!.click();
    expect(cards(writing).map((c) => c.querySelector('.mq-field') !== null)).toEqual([false, false, true, true]);
    press('Answer');
    expect(question.querySelector('.err')!.textContent).toContain('type an answer');
    question.querySelector('input')!.value = 'The source had no warning.';
    press('Answer');
    expect(acts).toEqual(['insert', 'answered']);
    expect(inserted[1]).toBe('The source had no warning.');
    expect(gate(noticed, { moment: 'finalize' }).querySelector('.mq-notice-text')).toBeNull();
  });
  test('the banner shows only a matching joint preview, never per-answer composition', () => {
    const banner = doc.document.artifacts.find((a) => a.kind === 'front_marking')!;
    const b: EvaluationBasis = {
      sourceRevisions: { document: 'source' },
      selectionRevision: 'selection',
      relationshipRevision: 'relations',
      contextRevision: 'context',
      policyRevision: 'policy',
      declarationsRevision: 'declarations',
      scope: 'document',
      operation: 'send',
      evaluationContextRevision: 'send',
      targetProfile: 'default',
      questionRevisions: { [P5]: 'q1' },
      artifactRevisions: {},
      replacements: {},
    };
    const joint = { ...banner, jointPreview: { status: 'complete' as const, basis: b, result: banner.derived_value! } };
    const d: Doc = {
      ...doc,
      document: {
        ...doc.document,
        evaluation: {
          basis: { ...b, replacements: {} },
          completion: 'complete',
          requirements: [],
          snapshotReady: false,
          jointPreview: { status: 'complete', basis: b },
        },
      },
    };
    expect(artifact(joint, { currentBasis: d.document.evaluation!.basis }, d).textContent).toContain(
      'If the accepted answers are taken together:',
    );
    expect(artifact(joint).textContent).not.toContain('If the accepted answers are taken together:');
    const reading = f(P5).outcome.readings![0]!;
    const pendingBasis = { ...b, replacements: { [P5]: { kind: 'reading' as const, reading } } };
    const pendingDoc: Doc = {
      ...d,
      document: {
        ...d.document,
        artifacts: d.document.artifacts.map((a) =>
          a.id === 'a-cab'
            ? {
                ...a,
                evaluationBasis: b,
                fields: Object.fromEntries(
                  Object.entries(a.fields ?? {}).map(([key, value]) => [key, { ...value, evaluationBasis: b }]),
                ),
              }
            : a,
        ),
        evaluation: { ...d.document.evaluation!, jointPreview: { status: 'complete' as const, basis: pendingBasis } },
      },
    };
    const answerState = record(empty(), P5, 'changed', { reading, index: 0 }, 'accepted');
    const acceptedDoc = docView(pendingDoc, answerState);
    const pendingJoint = {
      ...joint,
      jointPreview: { status: 'complete' as const, basis: pendingBasis, result: banner.derived_value! },
    };
    expect(artifact(pendingJoint, { currentBasis: b }, acceptedDoc).textContent).toContain(
      'If the accepted answers are taken together:',
    );
    const cabStart = docView(pendingDoc, answerState).document.artifacts.find((x) => x.id === 'a-cab')!;
    const firstCabField = record(
      answerState,
      'a-cab',
      'answered',
      { fields: { derived_from: 'Source A, 20240115' } },
      'cab-field-1',
      snapshot(cabStart),
    );
    const secondCabField = docView(pendingDoc, firstCabField).document.artifacts.find((x) => x.id === 'a-cab')!;
    const withCabFields = record(
      firstCabField,
      'a-cab',
      'answered',
      { fields: { declassify_on: '20490115' } },
      'cab-field-2',
      snapshot(secondCabField),
    );
    const cabReplacements = {
      [P5]: { kind: 'reading' as const, reading },
      'a-cab.derived_from': { kind: 'artifact_field' as const, field: 'derived_from', value: 'Source A, 20240115' },
      'a-cab.declassify_on': { kind: 'artifact_field' as const, field: 'declassify_on', value: '20490115' },
    };
    const cabBasis = { ...b, replacements: cabReplacements };
    const cabDoc = docView(
      {
        ...pendingDoc,
        document: {
          ...pendingDoc.document,
          evaluation: {
            ...pendingDoc.document.evaluation!,
            jointPreview: { status: 'complete' as const, basis: cabBasis },
          },
        },
      },
      withCabFields,
    );
    expect(acceptedReplacements(cabDoc)).toEqual(cabReplacements);
    const cabArtifact = cabDoc.document.artifacts.find((x) => x.id === 'a-cab')!;
    const cabJoint = {
      ...cabArtifact,
      jointPreview: { status: 'complete' as const, basis: cabBasis, result: { fields: cabReplacements } },
    };
    expect(artifact(cabJoint, { currentBasis: b }, cabDoc).textContent).toContain(
      'If the accepted answers are taken together:',
    );
    const changedContext = { ...b, contextRevision: 'changed' };
    const changedCabInput: Doc = {
      ...pendingDoc,
      document: {
        ...pendingDoc.document,
        artifacts: pendingDoc.document.artifacts.map((a) =>
          a.id === 'a-cab'
            ? {
                ...a,
                evaluationBasis: changedContext,
                fields: Object.fromEntries(
                  Object.entries(a.fields ?? {}).map(([key, value]) => [
                    key,
                    { ...value, evaluationBasis: changedContext },
                  ]),
                ),
              }
            : a,
        ),
        evaluation: { ...pendingDoc.document.evaluation!, basis: changedContext },
      },
    };
    const changedCabView = docView(changedCabInput, withCabFields);
    expect(
      (changedCabView.document.artifacts.find((x) => x.id === 'a-banner')!.derived_value as { text: string }).text,
    ).toBe((cabDoc.document.artifacts.find((x) => x.id === 'a-banner')!.derived_value as { text: string }).text);
    expect(Object.keys(acceptedReplacements(changedCabView)).filter((key) => key.startsWith('a-cab.'))).toEqual([]);
    const takeBack = record(answerState, P5, 'changed', null, 'take-back');
    expect(artifact(pendingJoint, { currentBasis: b }, docView(pendingDoc, takeBack)).textContent).not.toContain(
      'If the accepted answers are taken together:',
    );
    const staleBasis = { ...b, contextRevision: 'changed' };
    const staleJoint = { ...joint, jointPreview: { ...joint.jointPreview!, basis: staleBasis } };
    const stale = {
      ...d,
      document: {
        ...d.document,
        evaluation: {
          ...d.document.evaluation!,
          basis: staleBasis,
          jointPreview: { status: 'complete' as const, basis: staleBasis },
        },
      },
    };
    expect(artifact(staleJoint, { currentBasis: b }, stale).textContent).not.toContain(
      'If the accepted answers are taken together:',
    );
  });
});

describe('the receipt shows only the session the engine reported', () => {
  test('a given classifier id and engine version are shown', () => {
    const r = receipt(doc, { classifier_id: 'demo-classifier-01', engine_version: '1.0.0-rc.1' });
    expect(r.querySelector('.hd .who')?.textContent).toBe('demo-classifier-01');
    expect(r.querySelector('.ft')?.textContent).toContain('Marque engine 1.0.0-rc.1');
  });
  test('without a session the receipt says the classifier id is not set and names no engine version', () => {
    const r = receipt(doc);
    expect(r.querySelector('.hd .who')?.textContent).toBe('classifier id not set');
    expect(r.querySelector('.ft')?.textContent).not.toContain('Marque engine');
  });
  test('an engine version alone leaves the classifier id not set', () => {
    const r = receipt(doc, { engine_version: '1.0.0-rc.1' });
    expect(r.querySelector('.hd .who')?.textContent).toBe('classifier id not set');
    expect(r.querySelector('.ft')?.textContent).toContain('Marque engine 1.0.0-rc.1');
  });
  test('without a session root the footer prints no root line', () => {
    const r = receipt(doc, { engine_version: '1.0.0-rc.1' });
    expect(r.querySelector('.ft')?.textContent).not.toMatch(/session root|computed|seal/);
    expect(r.querySelectorAll('.ft .mq-hash')).toHaveLength(1);
  });
  test('a given session root is shown', () => {
    const r = receipt(doc, { session_root: 'abc123' });
    expect(r.querySelector('.ft')?.textContent).toContain('abc123');
  });
  test('the answer’s own session is read when no session is passed', () => {
    const r = receipt({ ...doc, session: { classifier_id: 'demo-classifier-01', engine_version: '1.0.0-rc.1' } });
    expect(r.querySelector('.hd .who')?.textContent).toBe('demo-classifier-01');
    expect(r.querySelector('.ft')?.textContent).toContain('Marque engine 1.0.0-rc.1');
  });
  test('a passed session wins over the answer’s own', () => {
    const r = receipt({ ...doc, session: { classifier_id: 'from-answer' } }, { classifier_id: 'from-host' });
    expect(r.querySelector('.hd .who')?.textContent).toBe('from-host');
  });
  test('each member falls back to the answer’s own session separately', () => {
    const answered = { ...doc, session: { classifier_id: 'from-answer', engine_version: '1.0.0-rc.1' } };
    const r = receipt(answered, { classifier_id: '', session_root: 'abc123' });
    expect(r.querySelector('.hd .who')?.textContent).toBe('from-answer');
    expect(r.querySelector('.ft')?.textContent).toContain('Marque engine 1.0.0-rc.1');
  });
  test('only the answer’s own string members count', () => {
    const inherited = Object.create({ classifier_id: 'inherited' });
    const r = receipt({ ...doc, session: inherited });
    expect(r.querySelector('.hd .who')?.textContent).toBe('classifier id not set');
    const odd = receipt({ ...doc, session: { classifier_id: 7, engine_version: null } as never });
    expect(odd.querySelector('.hd .who')?.textContent).toBe('classifier id not set');
    expect(odd.querySelector('.ft')?.textContent).not.toContain('Marque engine');
  });
});

test('the receipt keeps a marking’s written spaces under the kit stylesheet', () => {
  const style = document.createElement('style');
  style.textContent = readFileSync(join(import.meta.dirname, '../../src/kit.css'), 'utf8');
  const root = receipt(doc);
  document.head.append(style);
  document.body.append(root);
  try {
    const written = [...root.querySelectorAll('.mq-mark')].find((m) => m.textContent?.includes(',  GBR'))!;
    expect(written).toBeDefined();
    const tokens = [...written.querySelectorAll('.mq-i')];
    expect(tokens.map((t) => t.textContent)).toContain(' ');
    expect(tokens.map((t) => getComputedStyle(t).whiteSpace)).toEqual(tokens.map(() => 'pre'));
  } finally {
    style.remove();
    root.remove();
  }
});

test('the receipt counts one finding as one', () => {
  expect(receipt({ ...doc, findings: [f(P2)] }).textContent).toContain('1 finding ·');
});

test('a passage of the executive order is named as the order, with no page, and shown whole', () => {
  const order = { source: 'eo_13526', section: '1.5(b)', short: 'marked for declassification 10 years from' };
  expect(cite(order)!.textContent).toBe('EO 13526 §1.5(b)');
  const shown = passage(order, { sections: [] });
  expect(shown.getAttribute('aria-label')).toBe('Executive Order 13526 §1.5(b)');
  expect(shown.querySelector('h3')!.textContent).toBe('Executive Order 13526 · §1.5(b)');
  expect(shown.querySelector('blockquote')!.textContent).toBe(`“${order.short}”`);
  expect(shown.textContent).not.toContain('CAPCO');
});

test('a citation without the manual’s words cites and quotes nothing', () => {
  const x = f(P2);
  const c = why({ ...x, says: { ...x.says, citation: { ...x.says.citation!, short: undefined } } });
  expect(c.querySelector('blockquote')).toBeNull();
  expect(c.textContent).not.toContain('undefined');
  expect(c.querySelector('.mq-cite')).toBeTruthy();
});

describe('the undo window (MD-0023)', () => {
  const setup = () => {
    const box = document.createElement('div'),
      root = document.createElement('div');
    for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    box.append(root);
    document.body.append(box);
    const host = inMemoryAppender();
    const p = mount(root, { doc: memo, state: host.state, onAppend: host.append });
    const answer = async () => {
      const x = p.view()!.findings.find((y) => y.id === P3)!;
      p.host.onAct?.(x, 'answered', { reading: x.outcome!.readings![0]! });
      await flushAppend();
    };
    return { root, p, answer, host, done: () => (p.destroy(), box.remove()) };
  };
  const strip = (root: Element) => root.querySelector(`.mq-undo[data-undo="${P3}"]`);

  test('an answer leaves Undo in its place for 8 seconds; a redraw keeps it there', async () => {
    vi.useFakeTimers();
    const { root, p, answer, done } = setup();
    await answer();
    expect(strip(root)?.textContent).toContain('Answered');
    expect(buttons(strip(root)!)).toEqual(['Undo']);
    const top = () => strip(root)!.parentElement!.nextElementSibling;
    expect(top()?.matches('.mq-section.can')).toBe(true);
    p.update({ moment: 'editing' });
    expect(top()?.matches('.mq-section.can')).toBe(true);
    vi.advanceTimersByTime(UNDO_MS - 1);
    expect(strip(root)).toBeTruthy();
    vi.advanceTimersByTime(1);
    expect(strip(root)).toBeNull();
    done();
    vi.useRealTimers();
  });

  test('hovering stops the clock; leaving starts it again with what was left', async () => {
    vi.useFakeTimers();
    const { root, answer, done } = setup();
    await answer();
    vi.advanceTimersByTime(5000);
    strip(root)!.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(60_000);
    expect(strip(root)).toBeTruthy();
    strip(root)!.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(UNDO_MS - 5000);
    expect(strip(root)).toBeNull();
    done();
    vi.useRealTimers();
  });

  test('Undo on an answer to a must-act question brings the question back', async () => {
    const { root, p, answer, done } = setup();
    await answer();
    strip(root)!.querySelector('button')!.click();
    await flushAppend();
    expect(strip(root)).toBeNull();
    expect(p.view()!.findings.find((y) => y.id === P3)!.asks).toBeTruthy();
    await new Promise((r) => setTimeout(r));
    expect(root.querySelector(`.mq-row-item[data-finding="${P3}"]`)?.classList.contains('open')).toBe(true);
    done();
  });

  test('deferred where its section stays: the strip stays beside it, and focus on Undo survives a redraw', async () => {
    vi.useFakeTimers();
    const { root, p, done } = setup();
    const x = p.view()!.findings.find((y) => y.id === P3)!;
    p.update({ moment: 'finalize' });
    p.host.onAct?.(x, 'declined');
    await flushAppend();
    expect(strip(root)?.closest('.mq-section')).toBeTruthy();
    const undo = strip(root)!.querySelector('button')!;
    undo.focus();
    p.update({ moment: 'finalize' });
    expect(document.activeElement).toBe(undo);
    vi.advanceTimersByTime(60_000);
    expect(strip(root)).toBeTruthy();
    done();
    vi.useRealTimers();
  });

  test('a re-lint that asks something new under the same id takes the strip away', async () => {
    const { root, p, answer, done } = setup();
    await answer();
    const asks = { ...f(P3).asks!, text: 'Whose information is this now?' };
    p.update({ doc: { ...memo, findings: memo.findings.map((x) => (x.id === P3 ? { ...x, asks } : x)) } });
    expect(strip(root)).toBeNull();
    done();
  });

  test('redrawing a form cannot select an indistinguishable or unbound reading on the person’s behalf', async () => {
    const { root, p, done } = setup();
    const changed = structuredClone(memo);
    const target = changed.findings.find((item) => item.id === P3)!;
    const reading = target.outcome.readings![0]!;
    target.outcome.readings = [reading, structuredClone(reading)];
    const redraw = async () => {
      p.update({ doc: changed, open: P3 });
      await new Promise((resolve) => setTimeout(resolve));
    };
    const radios = () => [...root.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    const choose = (index: number) => {
      const input = radios()[index]!;
      input.checked = true;
      input.dispatchEvent(new Event('change'));
    };
    await redraw();
    choose(1);
    await redraw();
    expect(radios().some((input) => input.checked)).toBe(false);
    const result = reading.result!;
    reading.result = { ...result, masks: [{ kind: 'unidentified', span: [1, 2] }] };
    target.outcome.readings = [reading];
    await redraw();
    choose(0);
    await redraw();
    expect(radios()[0]?.checked).toBe(false);
    done();
  });

  test('a re-lint that masks a part of the answer masks it in the strip too', async () => {
    const { root, p, answer, done } = setup();
    const evaluationBasis: EvaluationBasis = {
      sourceRevisions: { memo: 'r1' },
      selectionRevision: 'selection',
      relationshipRevision: 'relations',
      contextRevision: 'context',
      policyRevision: 'policy',
      declarationsRevision: 'declarations',
      scope: 'paragraph3',
      operation: 'query',
      evaluationContextRevision: 'evaluation',
      targetProfile: 'memo',
      questionRevisions: { [P3]: 'q1' },
      artifactRevisions: {},
      replacements: {},
    };
    p.update({ doc: { ...memo, findings: memo.findings.map((x) => (x.id === P3 ? { ...x, evaluationBasis } : x)) } });
    await answer();
    const r = f(P3).outcome!.readings![0]!.result!;
    const at = r.text.indexOf('AUS');
    const result = { ...r, masks: [{ kind: 'unidentified' as const, span: [at, at + 3] as [number, number] }] };
    const settled = {
      ...f(P3),
      evaluationBasis,
      asks: undefined,
      needs_person: 'none' as const,
      blocks: 'never' as const,
      outcome: { ...f(P3).outcome!, kind: 'applied' as const, result },
    };
    p.update({
      doc: { ...memo, findings: memo.findings.map((x) => (x.id === P3 ? settled : x)) },
      linted: p.state.log.length,
    });
    expect(strip(root)?.querySelector('.mq-mask')).toBeTruthy();
    expect(strip(root)?.querySelector('.mq-l')?.textContent).not.toContain('AUS');
    done();
  });

  test('from the keyboard, Undo puts focus back on the reopened card', async () => {
    const { root, answer, done } = setup();
    await answer();
    const undo = strip(root)!.querySelector('button')!;
    undo.focus();
    undo.click();
    await new Promise((r) => setTimeout(r));
    expect(root.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.closest(`[data-finding="${P3}"]`)).toBeTruthy();
    done();
  });

  test('kept as written from Done: the section opens to show Undo, and the marking is full size', async () => {
    const { root, p, done } = setup();
    p.host.onAct?.(
      p.view()!.findings.find((y) => y.id === P2)!,
      'kept_as_written',
    );
    await flushAppend();
    const s = root.querySelector(`.mq-undo[data-undo="${P2}"]`)!;
    expect(s.closest('details')?.open).toBe(true);
    expect(s.querySelector('.mq-mark.xs')).toBeNull();
    done();
  });

  test('an apply is asked for, not done; a typed field gets no Undo', async () => {
    const { root, p, done } = setup();
    const art = (id: string) => p.view()!.document.artifacts.find((a) => a.id === id)!;
    p.host.onAct?.(art('a-banner'), 'answered', { apply: true });
    await flushAppend();
    expect(root.querySelector('.mq-undo[data-undo="a-banner"]')?.textContent).toContain('Will be applied');
    p.update({ doc: memo });
    expect(root.querySelector('.mq-undo[data-undo="a-banner"]')).toBeNull();
    p.host.onAct?.(art('a-cab'), 'answered', { fields: { derived_from: 'Memo 12' } });
    await flushAppend();
    expect(root.querySelector('.mq-undo[data-undo="a-cab"]')).toBeNull();
    done();
  });
});

describe('host-acknowledged append', () => {
  const clickAnswer = async (root: HTMLElement, p: ReturnType<typeof mount>) => {
    p.update({ open: P3 });
    await new Promise((resolve) => setTimeout(resolve));
    const radio = root.querySelector<HTMLInputElement>('form.mq-ask input[type="radio"]')!;
    radio.click();
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((item) => item.textContent === 'Answer')!.click();
  };

  test('without an act owner, navigation and details remain but answer/edit actions are absent', async () => {
    const box = document.createElement('div');
    const root = document.createElement('div');
    for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    box.append(root);
    document.body.append(box);
    const initial = empty();
    const p = mount(root, { doc: memo, state: initial });

    p.update({ open: P3 });
    await new Promise((resolve) => setTimeout(resolve));

    expect(p.state.log).toEqual(initial.log);
    expect(root.querySelector('.mq-card h3.mq-q')?.textContent).toContain('Who collected or produced');
    expect(root.querySelector('.mq-card form.mq-ask')).toBeNull();
    expect(root.querySelector('.mq-card input')).toBeNull();
    for (const action of ['Answer', 'Ask me at finalize', 'Not my call', 'Apply'])
      expect(buttons(root)).not.toContain(action);
    expect(root.querySelector('.mq-undo')).toBeNull();
    p.destroy();
    box.remove();
  });

  test('a read-only host with an append owner can put a question off but cannot answer or take back writes', async () => {
    const box = document.createElement('div');
    const root = document.createElement('div');
    for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    box.append(root);
    document.body.append(box);
    const saved = record(empty(), P3, 'answered', { free: 'saved answer' }, 't0', snapshot(f(P3)));
    const host = inMemoryAppender(saved);
    const p = mount(root, { doc: memo, state: saved, readOnly: true, onAppend: host.append });

    p.update({ open: P3 });
    await new Promise((resolve) => setTimeout(resolve));
    expect(root.querySelector('.mq-card input')).toBeNull();
    expect(buttons(root)).not.toContain('Answer');
    expect(buttons(root)).not.toContain('Change my answer');

    p.host.onTab?.('history');
    await new Promise((resolve) => setTimeout(resolve));
    expect(buttons(root)).not.toContain('Take back');
    p.destroy();
    box.remove();

    const nextBox = document.createElement('div');
    const nextRoot = document.createElement('div');
    for (const n of [nextBox, nextRoot]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    nextBox.append(nextRoot);
    document.body.append(nextBox);
    const routeHost = inMemoryAppender();
    const routed = mount(nextRoot, { doc: memo, state: routeHost.state, readOnly: true, onAppend: routeHost.append });
    routed.update({ open: P3 });
    await new Promise((resolve) => setTimeout(resolve));
    expect(nextRoot.querySelector('.mq-card input')).toBeNull();
    expect(buttons(nextRoot)).not.toContain('Answer');
    expect(buttons(nextRoot)).toContain('Ask me at finalize');
    nextRoot.querySelector<HTMLButtonElement>('.mq-acts button:last-child')!.click();
    await flushAppend();
    expect(routeHost.state.log.at(-1)?.act).toBe('deferred');
    routed.destroy();
    nextBox.remove();
  });

  test('exhaustion keeps the request outside unchanged history and never dispatches a write', async () => {
    const box = document.createElement('div');
    const root = document.createElement('div');
    for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    box.append(root);
    document.body.append(box);
    const rawControl = JSON.parse(
      readFileSync(join(import.meta.dirname, '../../../../fixtures/joint-handle-inputs.json'), 'utf8'),
    ) as {
      input: {
        act_history: {
          coverage: { state: 'complete'; sequence_range: [number, number] };
          ordered_acts: Array<Record<string, unknown>>;
        };
        append_request: { unsequenced_act: Record<string, unknown> };
        caller_control: { watermarks: { act_sequence: number } };
      };
    };
    const rawExpected = JSON.parse(
      readFileSync(join(import.meta.dirname, '../../../../fixtures/joint-protocol-cases.json'), 'utf8'),
    ) as { expected: { act_sequence: string; wrap_rounding_or_duplicate: boolean } };
    const rawAct = rawControl.input.append_request.unsequenced_act;
    const rawId = (act: Record<string, unknown>): string => {
      const subject = act.subject as { chain: string; serial: number };
      return `${subject.chain}/${subject.serial}`;
    };
    const rawBinding = (act: Record<string, unknown>): NonNullable<ActAppendRequest['binding']> => ({
      chain: act.chain as string,
      subject: act.subject as { chain: string; serial: number },
      question: act.question as { chain: string; serial: number },
      questionRevision: act.question_revision as number,
      resultRevision: act.result_revision as number,
      payloadRef: act.payload_ref as string,
      sourceRevisions: act.source_revisions as string[],
      basisRef: act.basis as string,
      supersedes: act.supersedes as null,
      takesBack: act.takes_back as null,
    });
    const prior: State = {
      ...empty(),
      log: rawControl.input.act_history.ordered_acts.map((act) => ({
        sequence: act.sequence as number,
        id: rawId(act),
        act: act.action as ActAppendRequest['act'],
        value: null,
        at: 'prior',
        binding: rawBinding(act),
      })),
      actSequence: rawControl.input.caller_control.watermarks.act_sequence,
      actHistoryCoverage: {
        state: rawControl.input.act_history.coverage.state,
        sequenceRange: rawControl.input.act_history.coverage.sequence_range,
      },
    };
    const requestBinding = rawBinding(rawAct);
    const initial: State = {
      ...prior,
    };
    const host = inMemoryAppender(initial);
    const requests: ActAppendRequest[] = [];
    const dispatched: unknown[] = [];
    const p = mount(root, {
      doc: memo,
      state: initial,
      actBinding: requestBinding,
      onAppend: async (request) => {
        requests.push(request);
        return host.append(request);
      },
      onChange: (_state, action) => {
        if (action) dispatched.push(action);
      },
    });

    p.host.onAct?.({ ...f(P3), id: rawId(rawAct) }, 'answered', null);
    await flushAppend();

    expect(requests).toHaveLength(1);
    expect(requests[0]?.id).toBe(rawId(rawAct));
    expect(requests[0]?.act).toBe(rawAct.action);
    expect(requests[0]?.value).toBeNull();
    expect(requests[0]?.binding).toMatchObject(requestBinding);
    expect(host.state.log).toEqual(initial.log);
    expect(host.state.actSequence).toBe(rawControl.input.caller_control.watermarks.act_sequence);
    expect(host.state.actHistoryCoverage).toEqual(initial.actHistoryCoverage);
    expect(host.state.pendingAppends).toHaveLength(1);
    expect(host.state.pendingAppends?.[0]).toMatchObject({
      id: rawId(rawAct),
      sequence: null,
      state: 'pending_sequence',
      reason: 'sequence-exhausted',
    });
    expect(host.state.pendingAppends?.[0]?.binding).toMatchObject(requestBinding);
    expect(rawExpected.expected.act_sequence).toBe('exhausted');
    expect(rawExpected.expected.wrap_rounding_or_duplicate).toBe(false);
    expect(host.state.log.length > initial.log.length).toBe(rawExpected.expected.wrap_rounding_or_duplicate);
    expect(p.view()!.findings.find((x) => x.id === P3)?.asks).toBeTruthy();
    expect(root.querySelector('.mq-undo')).toBeNull();
    expect(root.textContent).toContain('This action remains pending outside history and has not been applied.');
    expect(dispatched).toEqual([]);
    p.destroy();
    box.remove();
  });

  test('a restarted pane retries exact staged requests and advances through the saved queue', async () => {
    const box = document.createElement('div');
    const root = document.createElement('div');
    for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    box.append(root);
    document.body.append(box);
    const staged = [
      {
        requestId: 'restart-first',
        id: P3,
        act: 'answered' as const,
        value: null,
        at: 't1',
        about: snapshot(f(P3)),
        sequence: null,
        state: 'staged' as const,
      },
      {
        requestId: 'restart-second',
        id: P2,
        act: 'kept_as_written' as const,
        value: null,
        at: 't2',
        about: snapshot(f(P2)),
        sequence: null,
        state: 'staged' as const,
      },
    ];
    const initial: State = { ...empty(), pendingAppends: staged };
    const host = inMemoryAppender(initial);
    const requests: ActAppendRequest[] = [];
    const changes: unknown[] = [];
    const p = mount(root, {
      doc: memo,
      state: initial,
      onAppend: async (request) => {
        requests.push(structuredClone(request));
        return host.append(request);
      },
      onChange: (_state, action) => {
        if (action) changes.push(action);
      },
    });

    expect(root.textContent).toContain('A saved action is waiting to be recorded.');
    root.querySelector<HTMLButtonElement>('.mq-pane-foot button')!.click();
    await flushAppend();
    expect(requests.map((request) => request.requestId)).toEqual(['restart-first']);
    expect(p.state.pendingAppends?.map((item) => item.requestId)).toEqual(['restart-second']);
    expect(root.textContent).toContain('Another saved action is ready to retry.');

    root.querySelector<HTMLButtonElement>('.mq-pane-foot button')!.click();
    await flushAppend();
    expect(requests.map((request) => request.requestId)).toEqual(['restart-first', 'restart-second']);
    expect(host.state.log.map((entry) => entry.requestId)).toEqual(['restart-first', 'restart-second']);
    expect(p.state.pendingAppends).toEqual([]);
    expect(changes).toHaveLength(2);
    p.destroy();
    box.remove();
  });

  test('terminal sequence refusals stay visible while the pane advances to other staged requests', async () => {
    const box = document.createElement('div');
    const root = document.createElement('div');
    for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    box.append(root);
    document.body.append(box);
    const stagedRequest = (requestId: string, id: string) => ({
      requestId,
      id,
      act: 'answered' as const,
      value: null,
      at: requestId,
      sequence: null,
      state: 'staged' as const,
    });
    const terminal = {
      ...stagedRequest('already-exhausted', P4),
      state: 'pending_sequence' as const,
      reason: 'sequence-exhausted' as const,
    };
    const initial: State = {
      ...empty(),
      actSequence: Number.MAX_SAFE_INTEGER,
      actHistoryCoverage: { state: 'complete', sequenceRange: [1, 1] },
      pendingAppends: [terminal, stagedRequest('exhausted-first', P3), stagedRequest('exhausted-second', P2)],
    };
    const host = inMemoryAppender(initial);
    const requests: string[] = [];
    const p = mount(root, {
      doc: memo,
      state: initial,
      onAppend: async (request) => {
        requests.push(request.requestId);
        return host.append(request);
      },
    });

    expect(root.textContent).toContain('sequence limit');
    expect(buttons(root)).toContain('Retry pending action');
    root.querySelector<HTMLButtonElement>('.mq-pane-foot button')!.click();
    await flushAppend();
    expect(requests).toEqual(['exhausted-first']);
    expect(root.textContent).toContain('Another saved action is ready to retry.');
    expect(buttons(root)).toContain('Retry pending action');

    root.querySelector<HTMLButtonElement>('.mq-pane-foot button')!.click();
    await flushAppend();
    expect(requests).toEqual(['exhausted-first', 'exhausted-second']);
    expect(root.textContent).toContain('sequence limit');
    expect(buttons(root)).not.toContain('Retry pending action');
    expect(p.state.pendingAppends?.filter((item) => item.state === 'pending_sequence')).toHaveLength(3);
    p.destroy();
    box.remove();
  });

  test('invalid committed acknowledgement never changes local history or dispatches a write', async () => {
    const box = document.createElement('div');
    const root = document.createElement('div');
    for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    box.append(root);
    document.body.append(box);
    const host = inMemoryAppender();
    let malformed = true;
    const changes: unknown[] = [];
    const p = mount(root, {
      doc: memo,
      state: host.state,
      onAppend: async (request): Promise<AppendActResult> => {
        if (malformed) {
          malformed = false;
          const entry = { ...request, id: request.id!, sequence: 0, at: request.at ?? 'invalid-at' };
          return {
            status: 'committed',
            entry,
            replayed: false,
            state: {
              ...empty(),
              log: [entry],
              actSequence: 0,
              actHistoryCoverage: { state: 'complete', sequenceRange: null },
            },
          };
        }
        return host.append(request);
      },
      onChange: (_state, action) => {
        if (action) changes.push(action);
      },
    });

    await clickAnswer(root, p);
    await flushAppend();
    expect(p.state.log).toEqual([]);
    expect(changes).toEqual([]);
    expect(root.textContent).toContain('history position or ordered rows are invalid');
    expect(buttons(root)).toContain('Retry pending action');

    root.querySelector<HTMLButtonElement>('.mq-pane-foot button')!.click();
    await flushAppend();
    expect(p.state.log).toHaveLength(1);
    expect(changes).toHaveLength(1);
    p.destroy();
    box.remove();
  });

  test('missing history coverage and a request-key conflict get distinct retry explanations', async () => {
    const makeRoot = () => {
      const box = document.createElement('div');
      const root = document.createElement('div');
      for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
      box.append(root);
      document.body.append(box);
      return { box, root };
    };
    const missing = makeRoot();
    const noCoverage: State = { ...empty(), actHistoryCoverage: undefined };
    const coverageHost = inMemoryAppender(noCoverage);
    const coveragePane = mount(missing.root, { doc: memo, state: noCoverage, onAppend: coverageHost.append });
    await clickAnswer(missing.root, coveragePane);
    await flushAppend();
    expect(missing.root.textContent).toContain('no history coverage');
    expect(buttons(missing.root)).toContain('Retry pending action');
    expect(missing.root.textContent).not.toContain('request key conflicts');
    coveragePane.destroy();
    missing.box.remove();

    const conflict = makeRoot();
    const initial = empty();
    const conflictPane = mount(conflict.root, {
      doc: memo,
      state: initial,
      onAppend: async () => ({ status: 'refused', reason: 'request-id-conflict', state: initial }),
    });
    await clickAnswer(conflict.root, conflictPane);
    await flushAppend();
    expect(conflict.root.textContent).toContain('request key conflicts with a stored request');
    expect(buttons(conflict.root)).toContain('Retry pending action');
    expect(conflict.root.textContent).not.toContain('no history coverage');
    conflictPane.destroy();
    conflict.box.remove();
  });

  test('an ack-lost retry uses the same request and dispatches the exact replayed entry once', async () => {
    const box = document.createElement('div');
    const root = document.createElement('div');
    for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    box.append(root);
    document.body.append(box);
    const host = inMemoryAppender();
    const requests: ActAppendRequest[] = [];
    const dispatches: NonNullable<Parameters<NonNullable<ReturnType<typeof mount>['host']['onChange']>>[1]>[] = [];
    let loseAck = true;
    const p = mount(root, {
      doc: memo,
      state: host.state,
      onAppend: async (request) => {
        requests.push(structuredClone(request));
        if (loseAck) {
          loseAck = false;
          const committed = await host.append(request);
          expect(committed.status).toBe('committed');
          throw new Error('simulated lost acknowledgement');
        }
        return host.append(request);
      },
      onChange: (_state, action) => {
        if (action) dispatches.push(action);
      },
    });

    await clickAnswer(root, p);
    await flushAppend();
    expect(host.state.log).toHaveLength(1);
    expect(p.state.log).toHaveLength(0);
    expect(dispatches).toHaveLength(0);
    expect(root.textContent).toContain('retry will use the same request');

    root.querySelector<HTMLButtonElement>('.mq-pane-foot button')!.click();
    await flushAppend();

    expect(requests).toHaveLength(2);
    expect(requests[1]?.requestId).toBe(requests[0]?.requestId);
    expect(host.state.log).toHaveLength(1);
    expect(p.state.log).toHaveLength(1);
    expect(dispatches).toHaveLength(1);
    expect(dispatches[0]).toMatchObject({
      id: P3,
      requestId: requests[0]?.requestId,
      entry: host.state.log[0],
      replayed: true,
    });
    p.destroy();
    box.remove();
  });

  test('an unrelated seen update survives an acknowledgement started from an older state', async () => {
    const box = document.createElement('div');
    const root = document.createElement('div');
    for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    box.append(root);
    document.body.append(box);
    const host = inMemoryAppender();
    let release!: () => void;
    const p = mount(root, {
      doc: memo,
      state: host.state,
      onAppend: async (request) => {
        const result = await host.append(request);
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return result;
      },
    });

    p.update({ open: P3 });
    await new Promise((resolve) => setTimeout(resolve));
    root.querySelector<HTMLInputElement>('form.mq-ask input[type="radio"]')!.click();
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((item) => item.textContent === 'Answer')!.click();
    await flushAppend();

    p.update({ open: P2 });
    await new Promise((resolve) => setTimeout(resolve));
    const seen = p.state.seen.find((item) => item.id === P2);
    expect(seen).toBeTruthy();
    expect(host.state.seen).toEqual([]);

    release();
    await flushAppend();
    expect(p.state.log).toHaveLength(1);
    expect(p.state.seen).toContainEqual(seen);
    p.destroy();
    box.remove();
  });

  test('an old same-owner acknowledgement cannot roll back a newer adopted history', async () => {
    const box = document.createElement('div');
    const root = document.createElement('div');
    for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    box.append(root);
    document.body.append(box);
    const host = inMemoryAppender();
    let release!: () => void;
    const dispatches: unknown[] = [];
    const p = mount(root, {
      doc: memo,
      state: host.state,
      actBinding: { documentId: 'memo-fixture', chain: 'chain-A' },
      onAppend: async (request) => {
        const result = await host.append(request);
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return result;
      },
      onChange: (_state, action) => {
        if (action) dispatches.push(action);
      },
    });

    await clickAnswer(root, p);
    await flushAppend();
    expect(host.state.log).toHaveLength(1);
    const newer = appendAct(host.state, {
      requestId: 'concurrent-same-owner-act',
      id: P2,
      act: 'kept_as_written',
      value: null,
      at: 't2',
    });
    expect(newer.status).toBe('committed');
    const { log, actSequence, actHistoryCoverage } = newer.state;
    if (actSequence === undefined || !actHistoryCoverage) throw new Error('expected a sequenced host history');
    p.state.log = log;
    p.state.actSequence = actSequence;
    p.state.actHistoryCoverage = actHistoryCoverage;

    release();
    await flushAppend();
    expect(p.state.log.map((entry) => entry.requestId)).toEqual([
      host.state.log[0]?.requestId,
      'concurrent-same-owner-act',
    ]);
    expect(dispatches).toHaveLength(1);
    p.destroy();
    box.remove();
  });

  test('an async acknowledgement for an old chain cannot dispatch work into the new context', async () => {
    const box = document.createElement('div');
    const root = document.createElement('div');
    for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    box.append(root);
    document.body.append(box);
    const host = inMemoryAppender();
    let finish!: (result: AppendActResult) => void;
    const requests: ActAppendRequest[] = [];
    const dispatches: unknown[] = [];
    const p = mount(root, {
      doc: memo,
      state: host.state,
      actBinding: { documentId: 'memo-fixture', chain: 'chain-A' },
      onAppend: (request) => {
        requests.push(structuredClone(request));
        return new Promise((resolve) => {
          finish = (result) => resolve(result);
          void host.append(request).then((result) => {
            finish(result);
          });
        });
      },
      onChange: (_state, action) => {
        if (action) dispatches.push(action);
      },
    });

    await clickAnswer(root, p);
    p.update({ actBinding: { documentId: 'memo-fixture', chain: 'chain-B' } });
    await flushAppend();

    expect(host.state.log).toHaveLength(1);
    expect(dispatches).toEqual([]);
    expect(p.state.log).toHaveLength(0);
    expect(p.state.pendingAppends).toHaveLength(0);
    expect(root.textContent).toContain('document or chain changed');
    expect(root.textContent).toContain('same request remains pending');
    expect(root.querySelector('.mq-undo')).toBeNull();
    expect(buttons(root)).toContain('Retry pending action');
    root.querySelector<HTMLButtonElement>('.mq-pane-foot button')!.click();
    await flushAppend();
    expect(requests).toHaveLength(1);
    expect(p.state.log).toHaveLength(0);
    expect(dispatches).toEqual([]);
    expect(root.textContent).toContain('Restore its original context');
    p.destroy();
    box.remove();
  });
});

describe('History (MD-0028)', () => {
  const setup = () => {
    const box = document.createElement('div'),
      root = document.createElement('div');
    for (const n of [box, root]) Object.defineProperty(n, 'clientWidth', { value: 360 });
    box.append(root);
    document.body.append(box);
    const host = inMemoryAppender();
    const p = mount(root, { doc: memo, state: host.state, onAppend: host.append });
    const act = async (id: string, a: Parameters<NonNullable<typeof p.host.onAct>>[1], value?: object) => {
      const x = [...p.view()!.findings, ...p.view()!.document.artifacts].find((y) => y.id === id)!;
      p.host.onAct?.(x, a, value ?? null);
      await flushAppend();
    };
    const answer = () => act(P3, 'answered', { reading: f(P3).outcome!.readings![0]! });
    const tab = (k: string) => root.querySelector<HTMLElement>(`.mq-tab[data-tab="${k}"]`);
    const rows = () => [...root.querySelectorAll<HTMLElement>('.mq-history .mq-row-item')];
    return { root, p, act, answer, tab, rows, done: () => (p.destroy(), box.remove()) };
  };

  test('no tabs until something is done; then Findings, chosen', async () => {
    const { tab, answer, done } = setup();
    expect(tab('history')).toBeNull();
    await answer();
    expect(tab('findings')?.getAttribute('aria-selected')).toBe('true');
    expect(tab('history')?.getAttribute('aria-selected')).toBe('false');
    done();
  });

  test('every act, newest first; only the one in force can be taken back', async () => {
    const { act, answer, tab, rows, done } = setup();
    await act(P2, 'kept_as_written');
    await answer();
    await act('a-cab', 'answered', { fields: { derived_from: 'Memo 12' } });
    tab('history')!.click();
    expect(rows().map((r) => r.querySelector('.where')?.textContent)).toEqual(['CAB', '¶3', '¶2']);
    const [cab, p3, p2] = rows();
    expect(buttons(cab!)).toEqual([]);
    expect(buttons(p3!)).toEqual(['Take back']);
    expect(p3!.querySelector('.mq-mark')).toBeNull();
    expect(p2!.textContent).toContain('Kept as written');
    expect(buttons(p2!)).toEqual(['Take back']);
    done();
  });

  test('taking an answer back asks the question again, on Findings, with its card open', async () => {
    const { root, p, answer, tab, rows, done } = setup();
    await answer();
    tab('history')!.click();
    rows()[0]!.querySelector('button')!.click();
    await flushAppend();
    expect(tab('findings')?.getAttribute('aria-selected')).toBe('true');
    expect(p.view()!.findings.find((y) => y.id === P3)!.asks).toBeTruthy();
    await new Promise((r) => setTimeout(r));
    expect(root.querySelector(`.mq-row-item[data-finding="${P3}"]`)?.classList.contains('open')).toBe(true);
    tab('history')!.click();
    expect(rows().map((r) => r.querySelector('.what')?.textContent)).toEqual(['Taken back', 'Answered']);
    expect(rows().flatMap((r) => buttons(r))).toEqual([]);
    done();
  });

  test('a routing act has nothing to take back; a host-confirmed answer still does', async () => {
    const { p, act, answer, tab, rows, done } = setup();
    await answer();
    const result = f(P3).outcome!.readings![0]!.result!;
    const settled = {
      ...f(P3),
      asks: undefined,
      needs_person: 'none' as const,
      blocks: 'never' as const,
      outcome: { ...f(P3).outcome!, kind: 'applied' as const, result },
    };
    p.update({
      doc: { ...memo, findings: memo.findings.map((x) => (x.id === P3 ? settled : x)) },
      linted: p.state.log.length,
    });
    expect(p.view()!.findings.find((y) => y.id === P3)!.person).toBeNull();
    await act(P4, 'deferred');
    tab('history')!.click();
    expect(rows()[0]!.textContent).toContain('Will ask at finalize');
    expect(buttons(rows()[0]!)).toEqual([]);
    expect(buttons(rows()[1]!)).toEqual(['Take back']);
    done();
  });

  test('what was typed on Findings is still there after a look at History', async () => {
    const { root, p, act, tab, done } = setup();
    await act(P2, 'kept_as_written');
    p.update({ open: P4 });
    await new Promise((r) => setTimeout(r));
    const input = () => root.querySelector<HTMLInputElement>(`input[type="text"][data-draft^="${P4}:"]`);
    input()!.value = '(U)';
    input()!.dispatchEvent(new Event('input'));
    tab('history')!.click();
    expect(input()).toBeNull();
    tab('findings')!.click();
    await new Promise((r) => setTimeout(r));
    expect(input()?.value).toBe('(U)');
    done();
  });

  test('arrow keys move between the tabs, and focus goes with them', async () => {
    const { answer, tab, done } = setup();
    await answer();
    tab('findings')!.focus();
    tab('findings')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(tab('history')?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('history'));
    expect(document.activeElement?.getAttribute('tabindex')).toBe('0');
    done();
  });
});

describe('a generated proposal from the engine', () => {
  const wire = readFileSync(
    join(import.meta.dirname, '../../../core/test/fixtures/native-source-marking-v3-2005.fixture'),
    'utf8',
  );
  const view = parseNativeSourceMarkingV3Json(wire, 65_536);
  const proposal = readSourceMarkingProposal(view, sourceMarkingEvaluationBasis(view))!;

  test('shows the marking as written beside the proposal and offers Apply, never as applied', () => {
    const acts: unknown[] = [];
    const c = card(proposal, { onAct: (...args) => acts.push(args) });
    expect(c.querySelector('.mq-was')?.textContent).toContain('(S)');
    expect(c.querySelector('.mq-was')?.textContent).toContain('(S//NF)');
    expect(buttons(c)).toContain('Apply');
    expect(c.textContent).not.toMatch(/applied/i);
    [...c.querySelectorAll('button')].find((b) => b.textContent === 'Apply')!.click();
    expect(acts).toHaveLength(1);
    expect((acts[0] as unknown[])[1]).toBe('answered');
  });

  test('a read-only host sees the proposal and no Apply', () => {
    expect(buttons(card(proposal, { onAct: () => {}, readOnly: true }))).not.toContain('Apply');
  });
});
