// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Warnings and notices: what the engine's `notices` rows say to the person writing the document. The engine
 * supplies the official text, where it goes and whether it is required; these are the kit's words around it.
 */

import { isParsedNativeDocumentReadiness } from './native-wire.ts';
import type { NativeNotice, NativeNoticeKind, NativeNoticeText } from './native-wire.ts';
import type { Citation } from './types.ts';

/** One notice in the person's words. `must` is a required notice that is missing or can't be checked. */
export type NoticeView = {
  notice: NativeNotice;
  must: boolean;
  /** The person has something to decide: a question only they can answer, or which of several texts fits. */
  asks: boolean;
  /** The heading: a question when only the person can say, else what the document needs. */
  heading: string;
  /** Why it matters here, and where it goes. */
  explain: string[];
  /** The official texts that satisfy it, the recommended one first, ready to insert. */
  texts: { id: string; text: string; blank: string | null }[];
  /** The manual's passage, or null when the rule comes from ISM and the manual doesn't state it. */
  citation: Citation | null;
};

const BLANK = {
  agency_name: '(insert agency name here)',
  contact_details: '(insert contact details here)',
} as const;

/** The text as the person would insert it. A blank stays in parentheses; the engine reads one left in as missing. */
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

const OFFER: Record<NonNullable<NativeNotice['reason']>, { ask: string; why: string }> = {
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

function said(row: NativeNotice): { heading: string; explain: string[] } {
  const { name } = WORDS[row.notice];
  const place = PLACE[row.placement];
  const unsure =
    row.notice === 'nato' && row.texts.length > 1 ? ['Pick the one that names the level of the NATO information.'] : [];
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
  if (row.state === 'reworded')
    return {
      heading: `The ${name} is not word for word.`,
      explain: ['The document has a statement like it. This is the official text.'],
    };
  if (row.found.some((f) => f.wording === 'unfilled'))
    return {
      heading: `The ${name} has a blank to fill in.`,
      explain: ['The text still says “insert” where a name or contact details belong.'],
    };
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
      explain: ['Part of this document did not come in as text, so Marque could not look for it there.', place],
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
  const texts = row.texts.map((t) => ({
    id: t.text,
    text: noticeString(t),
    blank: t.parts.some((p) => 'blank' in p && p.blank === 'contact_details')
      ? 'The published manual blacks out the contact details here. Fill them in from your source or your agency.'
      : t.parts.some((p) => 'blank' in p)
        ? 'Fill in the agency name before the document goes out.'
        : null,
  }));
  const { heading, explain } = said(row);
  const { citation } = WORDS[row.notice];
  return {
    notice: row,
    must: row.need === 'required' && (row.state === 'missing' || row.state === 'unchecked'),
    asks: row.reason !== null || row.need === 'not_called_for' || texts.length > 1,
    heading,
    explain: citation || row.need === 'not_called_for' ? explain : [...explain, FROM_ISM],
    texts,
    citation: row.need === 'not_called_for' && row.causes.length > 0 ? LIMDIS_BESIDE_CLASSIFIED : citation,
  };
}

/** The notices still open on a document: every row the engine did not find in full. Only a parsed verdict is read. */
export function openNotices(verdict: unknown): NoticeView[] {
  if (!isParsedNativeDocumentReadiness(verdict)) return [];
  return verdict.notices.filter((row) => row.state !== 'present').map(view);
}

/** One plain line per required notice that is missing, for the finalize gate. */
export function missingNoticeLines(verdict: unknown): string[] {
  return openNotices(verdict)
    .filter((v) => v.must)
    .map((v) => v.heading);
}
