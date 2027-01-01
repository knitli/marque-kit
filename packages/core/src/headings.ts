// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { changedParts } from './ink.ts';
import type { NativeFindingFact, NativeMarkingFindingTemplate } from './native-wire.ts';
import type { FindingView } from './types.ts';

export const HEADINGS: Readonly<Record<NativeMarkingFindingTemplate | 'doubtful_text' | 'date' | 'edge', string>> = {
  below_page: 'Banners: Too low',
  above_portions: 'Banners: Too high',
  above_page_below_file: 'Banners: Doesn’t match portions or document',
  overall_differs_from_file: 'Banners: Classification does not match portions',
  top_and_bottom_differ: 'Banners: Do not match',
  in_middle_of_page: 'Banners: Invalid position outside page top and bottom',
  no_portions: 'Portions: Missing',
  no_markings: 'Document: Not marked',
  no_banner: 'Document: Banners missing',
  releases_wider_than_page: 'Banners: Release countries exceed portions',
  displays_wider_than_page: 'Banners: Display countries exceed portions',
  missing_noforn: 'Banners: Require NOFORN',
  relido_wider_than_page: 'Banners: RELIDO unsupported by portions',
  releases_narrower_than_page: 'Missing country for release',
  displays_narrower_than_page: 'Missing country for display',
  leaves_out_relido: 'Missing RELIDO',
  rel_to_in_place_of_eyes: 'Banners: REL TO should be EYES ONLY',
  missing_owner: 'Missing foreign owner',
  missing_fgi: 'Missing FGI owner(s)',
  names_concealed_owners: 'Banners: FGI countries must be concealed',
  names_extra_owners: 'Banners: Foreign owner not supported by portions',
  portion_may_hold_owners: 'Should this owner be here?',
  portion_holds_owners: 'Missing foreign owner',
  drops_extra_owners: 'Banners: Foreign owner not supported by portions',
  nato_control_not_on_page: 'Banners: Control not supported by portions',
  missing_nato_control: 'Missing control',
  controls_not_on_page: 'Banners: Dissemination control not supported by portions',
  portion_may_hold_controls: 'Should this control be here?',
  portion_holds_controls: 'Missing control',
  drops_extra_controls: 'Banners: Control not supported by portions',
  missing_controls: 'Missing control',
  controls_kept_out_of_banner: 'Banners: Dissemination control should not appear in this banner',
  programs_not_matched: 'Banners: Program name does not match portion',
  no_banner_at_edge: 'Banners: Top or bottom banner missing',
  fgi_banner_over_joint_page: 'Banners: Should be JOINT',
  foreign_banner_over_us_page: 'Banners: Non-U.S. banners not supported by portions',
  joint_banner_over_foreign_page: 'Banners: JOINT not supported by portions',
  release_not_compared: 'Banners: Error - portions’ release unknown',
  missing_opening_parenthesis: 'Portion: Missing parentheses',
  joint_owner_without_release: 'Foreign owner missing from release',
  implied_unclassified: 'Portion: Missing U',
  unread: 'Can’t identify this marking',
  not_treated_as_marking: 'Is this a marking? Marque did not record it as one. If it is, please correct it.',
  not_nato_control: 'This is not a NATO control. Is there U.S. information here?',
  retired_marking: 'Marking no longer valid',
  separator_newer_than_document: 'Time travel. This separator was not supported when the document claims to be written',
  document_before_sources: 'Unsupported Era: Marque does not have rules that support this document’s era.',
  repeated_token: 'Duplicate marking',
  us_information_question: 'A U.S. control on foreign information. Is there U.S. information here?',
  missing_portion_mark: 'Portion: Missing',
  country_name: 'Country not coded',
  house_list_name: 'Local list name',
  banner_line_wrapped: 'Banner: contains line breaks',
  likely_recipient: 'Did you mean to include this country?',
  likely_owner: 'Did you mean to include this country?',
  unusual_release: 'Rarely released',
  mixed_portion: 'Portion: Foreign and U.S. information commingled (requires source list)',
  keep_apart: 'Portion: This information shouldn’t be commingled with other information (requires source list)',
  level_below_control: 'Control requires a higher level',
  level_unread: 'Can’t identify classification level',
  damaged_marking: 'Typo',
  above_system_maximum: 'CLASSIFICATION EXCEEDS SYSTEM',
  sci_not_supported: 'EXCEEDS SYSTEM. System not accredited for SCI information',
  outside_system_limits: 'System not approved for this information',
  relido_conflict: 'RELIDO can’t be in this marking',
  portion_level_form: 'Portion: Banner marking in a portion',
  control_form: 'Portion: Wrong form of a control',
  noforn_spelled_twice: 'Duplicate marking',
  second_mark: 'Portion: Too many portion marks',
  out_of_order: 'Markings not in correct order',
  leading_slashes_missing: 'Non-U.S. and JOINT classification markings must begin with //',
  release_list_without_usa: 'Country list requires USA',
  required_control_missing: 'Missing dissemination control',
  sci_compartment_missing: 'Missing compartment',
  nato_owner_missing: 'NATO marking without a NATO owner',
  wrong_separator: 'Portion: Wrong separator',
  list_separator: 'Portion: Missing or wrong separator',
  control_in_release_list: 'This doesn’t belong here',
  release_conflict: 'A release marking can’t be in a marking with NOFORN',
  release_lists_differ: 'Too many release lists',
  ucni_release_unconfirmed: 'Double check - UCNI is not usually releasable. Make sure this was authorized',
  release_list_missing: 'Missing release list',
  usa_as_foreign_owner: 'USA can’t be a foreign owner',
  owner_beside_fgi: 'Countries must be concealed',
  joint_without_usa: 'JOINT classification requires USA',
  joint_without_co_owner: 'It takes two. JOINT classification requires at least two owners',
  unknown_control: 'Double check: unknown control',
  unlisted_compartment: 'Double check: unknown compartment',
  name_not_allowed: 'Wrong name: This is not a valid program name',
  unknown_program: 'Unknown program',
  waived_without_program: 'WAIVED requires a program',
  hvsaco_beside_program: 'HVSACO cannot be in a marking with a named program',
  programs_not_named: 'Unknown programs',
  control_set_aside: 'This control cannot be in this marking',
  unclassified_only_control: 'This control shouldn’t be included in classified markings',
  country_in_both_lists: 'Country in REL TO and DISPLAY - Remove it from DISPLAY',
  us_control_on_foreign: 'Is there U.S. information here? This is a U.S. control on foreign information',
  relido_on_foreign: 'Non-U.S. information can’t be RELIDO',
  declassify_on_shorter: 'Declassification: Too soon',
  source_list_needed: 'Declassification: Missing source list. Multiple Sources requires a source list',
  declassify_on_repeated: 'Declassification: Duplicates',
  declassify_on_not_applicable: 'Declassification: Wrong type of declassification for this marking',
  declassify_on_unread: 'Can’t identify this declassification date or code',
  declassify_on_blank: 'Declassification: Missing',
  declassify_on_missing: 'Declassification: Missing',
  declassify_on_retired: 'Declassification: Code no longer used',
  declassify_on_too_long: 'Declassification: Too long',
  authority_line_unread: 'Can’t understand this line',
  authority_line_apart: 'This doesn’t belong here. Is it too good for its home?',
  authority_label_informal: 'Informal marking. This marking is not written according to policy',
  reason_unrecognized: 'Reason must be a valid EO 13526 clause or Atomic Energy Act, as amended',
  reason_beside_derived_from: 'Reason can’t appear with Derived From',
  source_list_not_read: 'Can’t identify a source list',
  authority_block_on_unclassified: 'Unclassified documents do not require a classification authority block',
  doubtful_text: 'Is this a marking?',
  date: 'No date',
  edge: 'Banner line',
};

const UNNAMED = 'Corrected';
const WORD = /[\p{L}\p{N}]/u;
const few = (words: readonly string[]): string => (words.length > 3 ? 'several parts' : words.join(', '));
const pieces = (from: string, to: string): string[] =>
  changedParts(from, to)
    .map((p) => to.slice(p.start, p.end))
    .filter(Boolean);
const named = (parts: readonly string[]): string[] => [
  ...new Set(parts.flatMap((p) => p.match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? [])),
];

export function changeHeading(was: string, now: string): string {
  if (!now) return 'Taken out';
  if (!was) return 'Added';
  const added = pieces(was, now);
  const removed = pieces(now, was);
  if (!added.length && !removed.length) return UNNAMED;
  if (!removed.length) {
    if (added.every((p) => p.trim() === ',')) return 'Missing comma';
    if (added.every((p) => !p.trim())) return 'Missing space';
    if (added.every((p) => !WORD.test(p))) return `Missing ${added.join('').trim()}`;
    return `Added ${few(named(added))}`;
  }
  if (!added.length) {
    if (removed.every((p) => !p.trim())) return 'Extra space';
    if (removed.every((p) => !WORD.test(p))) return `Extra ${removed.join('').trim()}`;
    return `Took out ${few(named(removed))}`;
  }
  return UNNAMED;
}

export interface HeadingRow {
  template: string;
  facts: { readonly [name: string]: NativeFindingFact };
}
export interface HeadingPlace {
  words: (span: NativeFindingFact | undefined) => string | null;
  onBanner: boolean;
  change?: { was: string; now: string };
}

const strings = (fact: NativeFindingFact | undefined): string[] =>
  Array.isArray(fact) ? fact.filter((x): x is string => typeof x === 'string') : [];
const text = (fact: NativeFindingFact | undefined): string | null => (typeof fact === 'string' && fact ? fact : null);
const list = (items: readonly string[], joint = 'and'): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${joint} ${items.at(-1)}`;

const APART: Readonly<Record<string, string>> = {
  cnwdi: 'CNWDI',
  restricted_data: 'RD',
  formerly_restricted_data: 'FRD',
  tfni: 'TFNI',
  dea_sensitive: 'DEA SENSITIVE',
  limdis: 'LIMDIS',
  exdis: 'EXDIS',
  nodis: 'NODIS',
  sbu: 'SBU',
  sbu_nf: 'SBU-NF',
  les: 'LES',
  les_nf: 'LES-NF',
  law_enforcement: 'LES',
  ssi: 'SSI',
};
const NEVER_TOGETHER = new Set(['cnwdi', 'restricted_data', 'formerly_restricted_data', 'tfni', 'limdis']);
const SOURCE_LIST = '(requires source list)';
const together = (kind: string | null): string | null => {
  const name = kind && Object.hasOwn(APART, kind) ? APART[kind] : null;
  if (!name) return null;
  return NEVER_TOGETHER.has(kind!)
    ? `Portion: ${name} information can’t be commingled with other information`
    : `Portion: ${name} information shouldn’t be commingled with other information ${SOURCE_LIST}`;
};
const PAIRS: Readonly<Record<string, string>> = {
  us_and_foreign: 'Foreign and U.S. information',
  foreign_owners: 'Information from different foreign owners',
  sbu_and_ssi: 'SBU and SSI information',
  sbu_and_ucni: 'SBU and UCNI information',
};
const LIMITS: Readonly<Record<string, string>> = {
  sci_system: 'this SCI',
  sci_subcompartment: 'SCI sub-compartment',
  sar: 'special access program',
  nato_program: 'NATO special access program',
  atomic_energy: 'atomic energy',
};
const RELEASE = /^(?:REL TO|DISPLAY ONLY|RELIDO)\b|\bEYES(?: ONLY)?$/;

type Filled = (facts: HeadingRow['facts'], place: HeadingPlace) => string | null;
const FILLED: Partial<Readonly<Record<keyof typeof HEADINGS, Filled>>> = {
  overall_differs_from_file: (f) =>
    f.written === f.file && strings(f.differs).length
      ? `Banners: ${sentence(list(strings(f.differs)))} ${doNot(strings(f.differs))} match portions`
      : null,
  no_banner_at_edge: (f) =>
    f.missing === 'top' || f.missing === 'bottom' ? `Banners: ${sentence(f.missing)} banner missing` : null,
  portion_may_hold_owners: (f) => shouldBeHere(strings(f.owners)),
  portion_may_hold_controls: (f) => shouldBeHere(strings(f.controls)),
  retired_marking: (_, { change }) => {
    const put = change ? named(pieces(change.was, change.now)) : [];
    return put.length ? `${HEADINGS.retired_marking}. Replaced with ${few(put)}` : null;
  },
  country_name: (f, { change }) => (change && text(f.code) ? `Country code: ${text(f.code)}` : null),
  likely_recipient: countryMeant,
  likely_owner: countryMeant,
  mixed_portion: (f) => {
    const mixed = text(f.mixed);
    return mixed && Object.hasOwn(PAIRS, mixed)
      ? `Portion: ${PAIRS[mixed]} commingled ${SOURCE_LIST}`
      : together(mixed);
  },
  keep_apart: (f) => together(text(f.held)),
  level_below_control: (f) => {
    const level = text(f.required);
    return level && `Control requires ${level === 'TOP SECRET' ? '' : 'at least '}${level}`;
  },
  outside_system_limits: (f, { words }) => {
    if (f.limit === 'release') {
      const missing = strings(f.missing);
      return missing.length ? `System not approved for information not releasable to ${list(missing)}` : null;
    }
    const what = words(f.control) ?? LIMITS[text(f.limit) ?? ''];
    return what ? `System not approved for ${what} information` : null;
  },
  relido_conflict: (f) => text(f.control) && `RELIDO can’t be in a marking with ${text(f.control)}`,
  release_conflict: (f, { words }) => {
    const release = words(f.release);
    return release && `${RELEASE.exec(release)?.[0] ?? release} can’t be in a marking with NOFORN`;
  },
  portion_level_form: (f, { words, onBanner }) => (onBanner ? wrongForm(words(f.written), text(f.short)) : null),
  control_form: (f, { words }) => wrongForm(words(f.written), text(f.form)),
  control_set_aside: (f, { words }) => {
    const [out, kept] = [words(f.control), words(f.by)];
    return out && kept && `${out} cannot be in a marking with ${kept}`;
  },
  unclassified_only_control: (f, { words }) => {
    const control = words(f.control);
    return control && `${control} shouldn’t be included in classified markings`;
  },
  declassify_on_not_applicable: (f) => {
    const holds = Array.isArray(f.holds) ? f.holds : [];
    const kinds = holds.flatMap((h) => text((h as HeadingRow['facts']).portions) ?? []);
    return kinds.length
      ? `Declassification: Wrong type of declassification for marking ${list([...new Set(kinds)])}`
      : null;
  },
  declassify_on_retired: (f, { words }) => {
    const [was, now] = [words(f.written), text(f.write)];
    if (!was) return null;
    return `Declassification: Code ${was} no longer used${now ? `. Replace with ${now}` : ''}`;
  },
};

function sentence(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}
function doNot(parts: readonly string[]): string {
  return parts.length === 1 && parts[0] === 'release' ? 'does not' : 'do not';
}
function shouldBeHere(items: readonly string[]): string | null {
  return items.length ? `Should ${list(items, 'or')} be here?` : null;
}
function countryMeant(f: HeadingRow['facts']): string | null {
  const [name, code] = [text(f.name), text(f.code)];
  if (name) return `Did you mean to include ${name}? That’s what this is.`;
  return code && `Did you mean to include ${code}?`;
}
function wrongForm(was: string | null, now: string | null): string | null {
  return was && now && `Portion: Wrong form of ${was}, should be ${now}`;
}

export function headingFor(row: HeadingRow, place: HeadingPlace): string | undefined {
  if (!Object.hasOwn(HEADINGS, row.template)) return undefined;
  const template = row.template as keyof typeof HEADINGS;
  const heading = FILLED[template]?.(row.facts, place) || HEADINGS[template];
  return place.onBanner ? heading.replace(/^Portion: /, 'Banners: ') : heading;
}

export function headingOf(f: FindingView): string {
  if (f.asks?.field?.format === 'country') return f.asks.text;
  const template = f.says.template ?? f.rule.predicate;
  const known =
    f.says.heading ?? (Object.hasOwn(HEADINGS, template) ? HEADINGS[template as keyof typeof HEADINGS] : null);
  const was = f.marking?.as_written?.text;
  const now = f.outcome?.result?.text;
  if (known && template !== 'list_separator') return known;
  if (was !== undefined && now !== undefined) {
    const change = changeHeading(was, now);
    return change === UNNAMED && known ? known : change;
  }
  return known ?? f.asks?.text ?? 'Check this';
}
