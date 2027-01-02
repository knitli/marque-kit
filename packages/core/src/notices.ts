// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { isParsedNativeDocumentReadiness } from './native-wire.ts';
import type { NativeNotice, NativeNoticeKind, NativeNoticePoint, NativeNoticeText } from './native-wire.ts';
import type { Citation } from './types.ts';

export type NoticeView = {
  notice: NativeNotice;
  must: boolean;
  asks: boolean;
  heading: string;
  explain: string[];
  more: string[];
  texts: { id: string; text: string; blank: string | null }[];
  citation: Citation | null;
};

const BLANK = {
  agency_name: '(insert agency name here)',
  contact_details: '(insert contact details here)',
} as const;

export function noticeString(text: NativeNoticeText): string {
  const words = text.parts.map((p) => ('words' in p ? p.words : BLANK[p.blank]));
  return [...(text.portion_mark ? [text.portion_mark] : []), ...words].join(' ');
}

const capco = (section: string, page: number, short: string): Citation => ({
  source: 'capco_2016',
  section,
  page,
  short,
});

const WORDS: Record<NativeNoticeKind, { name: string; citation: Citation | null }> = {
  restricted_data: {
    name: 'Restricted Data warning',
    citation: capco(
      'H.6',
      105,
      'All documents containing RD information must include the following RD warning statement on the first page',
    ),
  },
  formerly_restricted_data: {
    name: 'Formerly Restricted Data warning',
    citation: capco(
      'H.6',
      112,
      'All documents containing FRD information (but no RD information) are required to include the following FRD warning statement on the first page',
    ),
  },
  cnwdi: {
    name: 'CNWDI statement',
    citation: capco(
      'H.6',
      107,
      'All documents containing CNWDI information are required to include the following identifying statement placed on the first page',
    ),
  },
  ssi: {
    name: 'SSI warning',
    citation: capco(
      'H.9',
      190,
      'Documents containing SSI information must be marked with the following warning statement placed at the bottom of each page',
    ),
  },
  les: {
    name: 'LES warning',
    citation: capco(
      'H.9',
      182,
      'Documents containing LES information must be marked on the first page with the following warning statement',
    ),
  },
  les_noforn: {
    name: 'LES NOFORN warning',
    citation: capco(
      'H.9',
      186,
      'Documents containing LES NOFORN information must be marked on the first page with the following warning statement',
    ),
  },
  imcon: {
    name: 'IMCON notice',
    citation: capco(
      'H.8',
      143,
      'Imagery and/or text reporting bearing the IMCON restriction requires one of the following notices',
    ),
  },
  limdis: {
    name: 'LIMDIS warning',
    citation: capco('H.9', 171, 'LIMDIS geospatial data must be marked with the LIMDIS warning.'),
  },
  rsen: {
    name: 'RSEN warning',
    citation: capco('H.8', 133, 'For TS//TK//RSEN SAT information'),
  },
  dea_sensitive: {
    name: 'DEA Sensitive notice',
    citation: capco(
      'H.8',
      160,
      'The following notation will be typed, labeled or stamped on each DEA SENSITIVE document or media sent to another agency',
    ),
  },
  display_only: {
    name: 'DISPLAY ONLY warning',
    citation: capco('H.8', 164, 'must be marked with the following warning conspicuously located on the first page'),
  },
  fisa: {
    name: 'FISA warning',
    citation: capco(
      'H.8',
      161,
      'Applicable FISA Warning(s) are to be collocated with the FISA information within the body of the document',
    ),
  },
  rawfisa: { name: 'RAWFISA warning', citation: null },
  nato: {
    name: 'NATO statement',
    citation: capco('H.7', 127, '[Insert NATO warning statement]'),
  },
  geocap: { name: 'GEOCAP notice', citation: null },
  sigma: {
    name: 'SIGMA statement',
    citation: capco('H.6', 109, 'Some SIGMA categories require additional admonition blocks on the first page.'),
  },
  dod_ucni: {
    name: 'DOD UCNI warning',
    citation: capco('H.6', 117, 'must carry forward the DoD UCNI warning statement found on the face of the document'),
  },
};

const LIMDIS_BESIDE_CLASSIFIED = capco(
  'H.9',
  171,
  'Do not apply the LIMDIS warning when the LIMDIS information reused in a document with classified information.',
);

const PLACE: Record<NativeNotice['placement'], string> = {
  first_page: 'It goes on the first page.',
  first_page_set_apart: 'It goes on the first page, in its own box apart from the Restricted Data warning.',
  top_of_document: 'It goes at the top of the document, left justified.',
  bottom_of_every_page: 'It goes at the bottom of every page.',
  on_the_document: 'It goes on the document.',
  beside_information: 'It goes beside the FISA information, or in the header or footer if the format needs that.',
};

const OFFER: Record<Exclude<NativeNotice['reason'], null | 'a_source_carries_it'>, { ask: string; why: string }> = {
  source_may_carry_it: {
    ask: 'Did your source have a warning like this?',
    why: 'Some RSEN information needs one, and the marking alone does not say which. Check the source. If it had a warning like this, this document needs one too.',
  },
  sent_to_another_agency: {
    ask: 'Is this document going to another agency?',
    why: 'If it is, it needs this DEA Sensitive notice.',
  },
  derivative_use_not_authorized: {
    ask: 'Is anyone barred from reusing this DISPLAY ONLY information?',
    why: 'If the originating agency has not authorized its use in other products, the document needs this warning.',
  },
  agency_chooses_warning: {
    ask: 'Which FISA warning applies here?',
    why: 'The right warning depends on where the information came from. These are the published ones.',
  },
  some_categories_need_one: {
    ask: 'Does this SIGMA category need another statement?',
    why: 'Some SIGMA categories do. The manual does not print the wording or say which ones. The National Nuclear Security Administration can say.',
  },
  ism_rules_ask_for_it: {
    ask: 'Does this document need the GEOCAP notice?',
    why: 'The ISM rules ask for one in a document that names a TK compartment. Ask the agency the information came from whether it applies here.',
  },
};
const RAWFISA_OFFER = {
  ask: 'Does this RAWFISA information need a warning?',
  why: 'The agency it came from decides whether it does. This is the published one.',
};
const FROM_ISM = 'This comes from the ISM rules. Marque could not verify it against the CAPCO manual.';
const DOD_UCNI_OFFER = {
  ask: 'Did your source have a DOD UCNI warning?',
  why: 'If it did, this document needs the same warning. The manual does not print the wording, so copy it from the source.',
};

const POINT: Record<NativeNoticePoint, string> = {
  law: 'the law or instruction it rests on',
  penalty: 'the penalty',
  owner: 'which agency owns the information',
  audience: 'who may have the information',
  approval: 'whose approval is needed',
  legal_use: 'the limit on use in legal proceedings',
  contact: 'who to contact',
  handling: 'how to handle the information',
  pass_on: 'the rule that copies and briefings must carry the same limits',
  posting: 'the rule against posting it online',
  network: 'the limit on the SECRET network',
  removal: 'the rule about removing the notice',
};
const FISA_AGENCY: Record<string, string> = {
  fisa_cia: 'the CIA',
  fisa_fbi_minimized: 'the FBI',
  fisa_nctc: 'NCTC',
};

const listed = (words: string[]): string =>
  words.length < 3 ? words.join(' and ') : `${words.slice(0, -1).join(', ')}, and ${words.at(-1)}`;

function otherAgency(row: NativeNotice): { found: string; likely: string } | null {
  const { likely_text: likely } = row;
  const texts = row.found.flatMap((f) => (f.text === null ? [] : [f.text]));
  if (!likely || texts.length === 0 || texts.includes(likely)) return null;
  const found = FISA_AGENCY[texts[0]!];
  const meant = FISA_AGENCY[likely];
  return found && meant ? { found, likely: meant } : null;
}

const whichAgency = (row: NativeNotice): string[] => {
  const likely = row.likely_text ? FISA_AGENCY[row.likely_text] : undefined;
  if (likely) return [`The classification authority block names ${likely}, so the one for ${likely} is first.`];
  return row.notice === 'fisa' && row.reason === null && row.texts.length > 1
    ? ['Use the one from the agency that the information came from.']
    : [];
};

const UNCHECKED = 'Part of this document did not come in as text, so Marque could not look for it there.';
const UNPRINTED = 'The manual does not print the wording, so copy it from the source.';

function fromSources(row: NativeNotice, which: string[]): { heading: string; explain: string[]; more: string[] } {
  const sources = row.sources ?? [];
  const others = sources.length - 1;
  return {
    heading: `${WORDS[row.notice].name} may be needed.`,
    explain: [`From ${sources[0]?.name}${others > 0 ? ` and ${others} more` : ''}.`],
    more: [
      ...sources.map(({ name, by }) =>
        by === 'notice' ? `${name} has this notice.` : `${name} has a marking that needs it.`,
      ),
      row.causes.length > 0
        ? 'If you used the information it covers, this document needs the notice too.'
        : 'If you used that information, this document needs its marking and this notice.',
      ...(row.texts.length === 0 ? [UNPRINTED] : []),
      ...which,
      PLACE[row.placement],
      ...(row.state === 'unchecked' ? [UNCHECKED] : []),
    ],
  };
}

export function unreadSourceLines(verdict: unknown): string[] {
  if (!isParsedNativeDocumentReadiness(verdict)) return [];
  return (verdict.sources ?? []).flatMap(({ name, read }) =>
    read === 'in_full'
      ? []
      : read === 'in_part'
        ? [`Marque could not read every marking in ${name}. Correct it, or check it for notices yourself.`]
        : [`Marque found no markings it can read in ${name}. Mark it, or check it for notices yourself.`],
  );
}

function said(row: NativeNotice): { heading: string; explain: string[]; more?: string[] } {
  const { name } = WORDS[row.notice];
  const place = PLACE[row.placement];
  const unsure =
    row.notice === 'nato' && row.texts.length > 1
      ? ['Pick the one that names the level of the NATO information.']
      : whichAgency(row);
  const other = otherAgency(row);
  const fromOther = other
    ? [
        `The one in the document is for ${other.found}, but the classification authority block names ${other.likely}. If the information came from ${other.likely}, use that one.`,
      ]
    : [];
  const base = (id: string) => id.replace(/_ism$/, '');
  if (row.need === 'not_called_for')
    return row.causes.length > 0
      ? {
          heading: `Should the ${name} come out?`,
          explain: ['The manual says not to use it in a document that also holds classified information.'],
        }
      : {
          heading: `Does the ${name} belong here?`,
          explain: [
            'No portion mark that Marque could read calls for it. If your source had it, keep it. If not, either it is left over or a marking is missing.',
            ...(row.notice === 'limdis'
              ? ['The manual also says not to use it in a document that holds classified information.']
              : []),
          ],
        };
  if (row.state === 'present')
    return { heading: `Is this the right ${name}?`, explain: [...fromOther, 'Any published one can go out.'] };
  if (row.state === 'reworded') {
    const gone = row.found.find((f) => f.leaves_out?.length)?.leaves_out ?? [];
    return {
      heading: `The ${name} is not word for word.`,
      explain: [
        'The document has a statement like it. This is the official text.',
        ...(gone.length > 0
          ? [`The one in the document leaves out or changes ${listed(gone.map((p) => POINT[p]))}.`]
          : []),
        ...fromOther,
      ],
    };
  }
  if (row.found.some((f) => f.wording === 'unfilled'))
    return {
      heading: `The ${name} has a blank to fill in.`,
      explain: ['The text still says “insert” where a name or contact details belong.'],
    };
  if (row.reason === 'a_source_carries_it') return fromSources(row, unsure);
  if (row.reason !== null) {
    const offer =
      row.notice === 'dod_ucni' ? DOD_UCNI_OFFER : row.notice === 'rawfisa' ? RAWFISA_OFFER : OFFER[row.reason];
    const covers = row.texts.some((t) => t.text.startsWith('rsen_imcon'))
      ? ['This version also covers the IMCON notice.']
      : [];
    return { heading: offer.ask, explain: [offer.why, ...covers, place] };
  }
  if (row.state === 'unchecked')
    return {
      heading: `Marque could not check for the ${name}.`,
      explain: [UNCHECKED, place],
    };
  const here = row.found.filter((f) => f.text !== null);
  if (row.placement !== 'bottom_of_every_page' && here.length > 0)
    return here.some((f) => row.texts.some((t) => t.text === base(f.text!)))
      ? { heading: `The ${name} is on another page.`, explain: [...unsure, place] }
      : {
          heading:
            row.notice === 'nato'
              ? `The ${name} names a different NATO level.`
              : `This document needs a different version of the ${name}.`,
          explain: [
            row.texts.length > 1
              ? 'Its markings call for one of these.'
              : 'The document has a different version of it. This is the one its markings call for.',
            ...unsure,
            place,
          ],
        };
  const pages = row.missing_from.length;
  if (row.placement === 'bottom_of_every_page')
    return {
      heading: pages === 1 ? `A page needs the ${name}.` : `${pages} pages need the ${name}.`,
      explain: [place],
    };
  return { heading: `This document needs the ${name}.`, explain: [...unsure, place] };
}

function view(row: NativeNotice): NoticeView {
  const closest = row.state === 'reworded' && !otherAgency(row) ? row.found.find((f) => f.text !== null)?.text : null;
  const same = row.texts.filter((t) => t.text === closest);
  const texts = (same.length > 0 ? same : row.texts).map((t) => ({
    id: t.text,
    text: noticeString(t),
    blank: t.parts.some((p) => 'blank' in p && p.blank === 'contact_details')
      ? 'The published manual blacks out the contact details here. Fill them in from your source or your agency.'
      : t.parts.some((p) => 'blank' in p)
        ? 'Fill in the agency name before the document goes out.'
        : null,
  }));
  const { heading, explain, more = [] } = said(row);
  const { citation } = WORDS[row.notice];
  const source = citation || row.need === 'not_called_for' ? [] : [FROM_ISM];
  return {
    notice: row,
    must: row.need === 'required' && (row.state === 'missing' || row.state === 'unchecked'),
    asks:
      (row.reason !== null && row.reason !== 'a_source_carries_it') ||
      row.need === 'not_called_for' ||
      texts.length > 1,
    heading,
    explain: more.length > 0 ? explain : [...explain, ...source],
    more: more.length > 0 ? [...more, ...source] : [],
    texts,
    citation: row.need === 'not_called_for' && row.causes.length > 0 ? LIMDIS_BESIDE_CLASSIFIED : citation,
  };
}

export function openNotices(verdict: unknown): NoticeView[] {
  if (!isParsedNativeDocumentReadiness(verdict)) return [];
  return verdict.notices.filter((row) => row.state !== 'present' || otherAgency(row) !== null).map(view);
}

export function missingNoticeLines(verdict: unknown): string[] {
  return openNotices(verdict)
    .filter((v) => v.must)
    .map((v) => v.heading);
}
