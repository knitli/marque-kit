// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { escape, html, parse, tree } from '../src/marking.ts';
import type { Marking } from '../src/types.ts';

assert.equal(typeof (globalThis as { document?: unknown }).document, 'undefined', 'no DOM here');

const p5 = html('(S//NF/REL TO USA, GBR)', { help: ['NF', 'REL TO'], vocab: { USA: 'United States' } });
assert.equal(
  p5,
  '<span class="mq-mark" dir="ltr" data-text="(S//NF/REL TO USA, GBR)" role="group" ' +
    'aria-label="S, NF, REL TO, United States, G-B-R">' +
    '<span class="mq-l"><span class="mq-i">(S</span></span><wbr>' +
    '<span class="mq-l"><span class="mq-i mq-tok" tabindex="0" data-help="NF" role="button">//NF</span><wbr>' +
    '<span class="mq-i mq-tok" tabindex="0" data-help="REL TO" role="button">/REL TO </span><wbr>' +
    '<span class="mq-i">USA, </span><wbr><span class="mq-i">GBR)</span></span></span>',
);
assert.ok(!/>\/REL <|>TO </.test(p5), 'REL TO not split');

const engineTokens = (text: string) => parse(text).layers.map((l) => l.tokens.map((t) => t.t));
assert.deepEqual(engineTokens('SECRET//NOFORN/DEA SENSITIVE/FISA'), [
  ['SECRET'],
  ['//NOFORN', '/DEA SENSITIVE', '/FISA'],
]);
assert.deepEqual(engineTokens('UNCLASSIFIED//LES NOFORN'), [['UNCLASSIFIED'], ['//LES NOFORN']]);
assert.deepEqual(engineTokens('UNCLASSIFIED//SBU NOFORN'), [['UNCLASSIFIED'], ['//SBU NOFORN']]);
assert.deepEqual(engineTokens('UNCLASSIFIED//DOD UCNI'), [['UNCLASSIFIED'], ['//DOD UCNI']]);
assert.deepEqual(engineTokens('UNCLASSIFIED//DOE UCNI'), [['UNCLASSIFIED'], ['//DOE UCNI']]);
assert.deepEqual(engineTokens('SECRET//RESTRICTED DATA-SIGMA 14 20//NOFORN'), [
  ['SECRET'],
  ['//RESTRICTED DATA-SIGMA ', '14 ', '20'],
  ['//NOFORN'],
]);
assert.deepEqual(engineTokens('SECRET//FORMERLY RESTRICTED DATA//NOFORN'), [
  ['SECRET'],
  ['//FORMERLY RESTRICTED DATA'],
  ['//NOFORN'],
]);
assert.deepEqual(engineTokens('UNCLASSIFIED//DOD UNCLASSIFIED CONTROLLED NUCLEAR INFORMATION'), [
  ['UNCLASSIFIED'],
  ['//DOD UNCLASSIFIED CONTROLLED NUCLEAR INFORMATION'],
]);
assert.deepEqual(engineTokens('//DEU NATO SECRET//NOFORN'), [['//DEU ', 'NATO SECRET'], ['//NOFORN']]);
assert.deepEqual(engineTokens('//JOINT SECRET CAN GBR USA//REL TO USA, CAN, GBR'), [
  ['//JOINT ', 'SECRET ', 'CAN ', 'GBR ', 'USA'],
  ['//REL TO ', 'USA, ', 'CAN, ', 'GBR'],
]);
assert.deepEqual(engineTokens('//JOINT TOP SECRET CAN GBR USA//REL TO USA, CAN, GBR'), [
  ['//JOINT TOP SECRET ', 'CAN ', 'GBR ', 'USA'],
  ['//REL TO ', 'USA, ', 'CAN, ', 'GBR'],
]);

assert.match(html('(U)', { state: 'derived', size: 'lg' }), /^<span class="mq-mark derived lg" dir="ltr"/);
assert.match(html('(U)', { size: 'xs', stacked: true }), /^<span class="mq-mark xs stacked" data-stack="fixed"/);
assert.match(html('(U)', { form: 'summary' }), /^<span class="mq-mark summary"/);

const codes = 'AUS, AUT, BEL, BGR, CAN, CHE, CZE, DEU, DNK, ESP';
for (const form of ['full', 'folded', 'summary', 'diff'] as const) {
  const s = html(`(S//REL TO USA, ${codes})`, { form, state: 'review' });
  assert.ok(!/\sstyle=|<script|<style|\son\w+=/i.test(s), `${form}: no inline style, script or handler`);
}

const folded = html(`(S//REL TO USA, ${codes})`, { form: 'folded' });
assert.match(folded, /<span class="mq-fold" role="button" tabindex="0">\+8 more<\/span>/);
assert.match(folded, / data-model="\{&quot;layers&quot;:/);
assert.ok(!html(`(S//REL TO USA, ${codes})`).includes('data-model'), 'the full form carries no model');

const hidden: Marking = {
  text: '(S//FGI AUS//NF)',
  layers: [{ tokens: [{ t: '(S' }] }, { tokens: [{ t: '//FGI ' }, { t: 'AUS' }] }, { tokens: [{ t: '//NF)' }] }],
  masks: [{ kind: 'unidentified', span: [8, 11] }],
};
for (const form of ['full', 'folded', 'summary', 'diff'] as const) {
  const s = html(hidden, { form, fold: 0 });
  assert.ok(!s.includes('AUS'), `${form}: masked code never written`);
  if (form !== 'summary')
    assert.match(s, /<span class="mq-mask" tabindex="0" title="3 characters Marque could not identify.">___<\/span>/);
  else assert.ok(s.includes('___'));
  assert.match(s, /aria-label="S, F-G-I, 3 characters not identified, NF"/);
}
const unread = html({ text: '(TS//REL TO USA, KOR)', masks: [{ kind: 'unidentified', layer: 0, len: 5 }] });
assert.match(
  unread,
  /<span class="mq-mask" tabindex="0" title="5 characters Marque could not identify.">_____<\/span>/,
);

const evil = `(S//REL TO USA, <script>alert("x")</script> & 'GBR' "><img src=x onerror=alert(1)>)`;
const hostile = [
  html(evil, {
    state: `review" onmouseover="alert(1)`,
    vocab: { USA: '<b>"United" & \'States\'</b>' },
  }),
  html(
    {
      text: '(S' + '//REL TO USA, AUS, CAN, GBR, NZL, "><script>x</script>)',
      layers: [
        { tokens: [{ t: '(S' }] },
        {
          tokens: ['//REL TO ', 'USA, ', 'AUS, ', 'CAN, ', 'GBR, ', 'NZL, ', `"><script>x</script>)`].map((t) => ({
            t,
            help: `"><img onerror=1>`,
          })),
        },
      ],
    },
    { form: 'folded', foldLabel: '<i onclick="x">more</i>' },
  ),
];
const TAGS = /<(\/?)([a-z]+)((?:\s[a-z-]+="[^"]*")*)>/g;
for (const out of hostile) {
  const tags = [...out.matchAll(TAGS)];
  assert.equal(tags.length, (out.match(/</g) || []).length, 'every < is a tag the kit wrote');
  for (const [, , tag, attrs] of tags) {
    assert.ok(tag === 'span' || tag === 'wbr', `tag ${tag}`);
    for (const [, name] of attrs!.matchAll(/\s([a-z-]+)="[^"]*"/g))
      assert.ok(
        [
          'class',
          'dir',
          'data-text',
          'data-stack',
          'data-model',
          'data-help',
          'role',
          'aria-label',
          'tabindex',
          'title',
        ].includes(name!),
        `attribute ${name}`,
      );
  }
  assert.ok(!out.includes('<script') && !out.includes('<img') && !out.includes('<b>') && !out.includes('<i '));
}
assert.ok(hostile[0]!.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'), 'the text survives, escaped');
assert.ok(hostile[0]!.includes('&amp; &#39;GBR&#39;'), '& and quotes escaped');
assert.ok(
  hostile[0]!.includes('class="mq-mark review&quot; onmouseover=&quot;alert(1)"'),
  'a hostile state stays in its attribute',
);
assert.ok(hostile[1]!.includes('data-help="&quot;&gt;&lt;img onerror=1&gt;"'), 'help escaped');
assert.equal(escape(`<&>"'`), '&lt;&amp;&gt;&quot;&#39;');

const split: Marking = {
  text: '(S//ABCDEF)',
  layers: [{ tokens: [{ t: '(S//' }, { t: 'ABCDEF', mask: { kind: 'unidentified' } }, { t: ')' }] }],
  masks: [{ kind: 'unidentified', span: [5, 7] }],
};
const splitOut = html(split);
assert.ok(splitOut.includes('>A</span>'), 'the letter before the span stays, unidentified');
assert.ok(splitOut.includes('>__</span>'), 'the span is masked');
assert.ok(splitOut.includes('>DEF</span>'), 'the letters after the span stay, unidentified');
assert.ok(!splitOut.includes('BC'), 'the masked letters never appear');
assert.equal(
  (splitOut.match(/class="mq-mask"/g) ?? []).length,
  3,
  'both unidentified pieces and the masked span are marked',
);
assert.ok(
  splitOut.includes('<span class="mq-i">)</span>') && !splitOut.includes('>F)'),
  'the closing token does not rewind',
);

const summed = html(
  {
    text: '(S//REL TO USA, XYZ-CANARY)',
    layers: [{ tokens: [{ t: '(S//REL TO USA, ' }, { t: 'XYZ-CANARY', mask: { kind: 'unidentified' } }, { t: ')' }] }],
    masks: [],
  },
  { form: 'summary' },
);
assert.ok(summed.includes('class="mq-mask"') && summed.includes('>XYZ-CANARY</span>'), summed);

const t = tree('(S//REL TO USA, GBR)');
assert.equal(t.tag, 'span');
assert.equal(t.kids.filter((k) => typeof k !== 'string' && k.tag === 'span').length, 2, 'two layers');

const coarse: Marking = {
  text: '(SX//SI/TK//REL TO USA, GBR)',
  layers: [{ tokens: [{ t: '(' }, { t: 'SX', mask: { kind: 'unidentified' } }, { t: '//SI/TK//REL TO USA, GBR)' }] }],
  masks: [],
};
const fits = html(coarse);
assert.equal(
  (fits.match(/class="mq-l"/g) ?? []).length,
  3,
  'a run of text beside an unread part still breaks by layer',
);
for (const piece of ['//SI', '/TK', '//REL TO ', 'USA, ', 'GBR)'])
  assert.ok(fits.includes(`<span class="mq-i">${piece}</span>`), `${piece} is its own piece`);
assert.ok(!fits.includes('(</span><wbr>'), 'the parenthesis stays with the unread part');
const program = html({
  text: '//SAR-BUTTER POPCORN',
  layers: [{ tokens: [{ t: '//SAR-BUTTER POPCORN' }] }],
  masks: [],
});
assert.ok(program.includes('>//SAR-BUTTER POPCORN</span>'), 'one token stays whole');
console.log('marking: ok');
