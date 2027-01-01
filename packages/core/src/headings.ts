// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { changedParts } from './ink.ts';
import type { NativeMarkingFindingTemplate } from './native-wire.ts';
import type { FindingView } from './types.ts';

export const HEADINGS: Readonly<Record<NativeMarkingFindingTemplate | 'doubtful_text' | 'date' | 'edge', string>> = {
  below_page: 'Banner too low',
  above_portions: 'Banner too high',
  above_page_below_file: 'Banner higher than its page',
  overall_differs_from_file: 'Overall level doesn’t match',
  top_and_bottom_differ: 'Top and bottom don’t match',
  in_middle_of_page: 'Banner in mid-page',
  no_portions: 'No portion marks',
  no_markings: 'No markings',
  no_banner: 'No banner line',
  releases_wider_than_page: 'Banner releases too widely',
  displays_wider_than_page: 'Banner displays too widely',
  missing_noforn: 'Banner needs NOFORN',
  relido_wider_than_page: 'RELIDO doesn’t fit this page',
  releases_narrower_than_page: 'Banner leaves out a country',
  displays_narrower_than_page: 'Banner leaves out a country',
  leaves_out_relido: 'Banner leaves out RELIDO',
  rel_to_in_place_of_eyes: 'REL TO in place of EYES ONLY',
  missing_owner: 'Banner leaves out an owner',
  missing_fgi: 'Banner needs FGI',
  names_concealed_owners: 'Banner names a concealed owner',
  names_extra_owners: 'Owner no portion names',
  portion_may_hold_owners: 'Foreign owner here?',
  portion_holds_owners: 'Missing foreign owner',
  drops_extra_owners: 'Extra owner on banner',
  nato_control_not_on_page: 'NATO control no portion has',
  missing_nato_control: 'Banner leaves out a NATO control',
  controls_not_on_page: 'Control no portion has',
  portion_may_hold_controls: 'Control missing here?',
  portion_holds_controls: 'Missing control',
  drops_extra_controls: 'Extra control on banner',
  missing_controls: 'Banner leaves out a control',
  controls_kept_out_of_banner: 'Control doesn’t go on a banner',
  programs_not_matched: 'Program names don’t match',
  no_banner_at_edge: 'Missing banner line',
  fgi_banner_over_joint_page: 'FGI banner on a JOINT page',
  foreign_banner_over_us_page: 'Foreign banner on a U.S. page',
  joint_banner_over_foreign_page: 'JOINT banner on a foreign page',
  release_not_compared: 'Release couldn’t be checked',
  missing_opening_parenthesis: 'Missing parenthesis',
  joint_owner_without_release: 'Owner not in release list',
  implied_unclassified: 'Missing U',
  unread: 'Can’t read this marking',
  not_treated_as_marking: 'Not read as a marking',
  not_nato_control: 'Not a NATO control',
  retired_marking: 'Retired marking',
  separator_newer_than_document: 'Separator newer than document',
  document_before_sources: 'Older than Marque’s rules',
  repeated_token: 'Written twice',
  us_information_question: 'Any U.S. information?',
  missing_portion_mark: 'Missing portion mark',
  country_name: 'Country not coded',
  house_list_name: 'Local list name',
  banner_line_wrapped: 'Banner split over two lines',
  likely_recipient: 'Check this country',
  likely_owner: 'Check this owner',
  unusual_release: 'Rarely released',
  mixed_portion: 'Mixed information',
  keep_apart: 'Better kept apart',
  level_below_control: 'Level too low',
  level_unread: 'Can’t read the level',
  damaged_marking: 'Typing slip',
  above_system_maximum: 'Too high for this system',
  sci_not_supported: 'SCI not allowed here',
  outside_system_limits: 'Outside this system’s limits',
  relido_conflict: 'RELIDO conflict',
  portion_level_form: 'Banner form in a portion',
  control_form: 'Wrong form here',
  noforn_spelled_twice: 'NOFORN twice',
  second_mark: 'Two portion marks',
  out_of_order: 'Out of order',
  leading_slashes_missing: 'Missing //',
  release_list_without_usa: 'Missing USA',
  required_control_missing: 'Missing control',
  sci_compartment_missing: 'Missing compartment',
  nato_owner_missing: 'Missing NATO',
  wrong_separator: 'Wrong separator',
  list_separator: 'List separator',
  control_in_release_list: 'Control in a country list',
  release_conflict: 'NOFORN with a release',
  release_lists_differ: 'Two release lists',
  ucni_release_unconfirmed: 'Check this UCNI release',
  release_list_missing: 'No countries listed',
  usa_as_foreign_owner: 'USA as a foreign owner',
  owner_beside_fgi: 'Owner beside plain FGI',
  joint_without_usa: 'Missing USA',
  joint_without_co_owner: 'JOINT with one owner',
  unknown_control: 'Unknown control',
  unlisted_compartment: 'Unlisted compartment',
  name_not_allowed: 'Name not allowed',
  unknown_program: 'Unknown program',
  waived_without_program: 'WAIVED with no program',
  hvsaco_beside_program: 'HVSACO beside a program',
  programs_not_named: 'Programs not named',
  control_set_aside: 'Control not needed',
  unclassified_only_control: 'For unclassified only',
  country_in_both_lists: 'Country in both lists',
  us_control_on_foreign: 'U.S. control on foreign',
  relido_on_foreign: 'RELIDO on foreign',
  declassify_on_shorter: 'Declassify date too short',
  source_list_needed: 'List every source',
  declassify_on_repeated: 'Two Declassify On lines',
  declassify_on_not_applicable: 'Declassify On doesn’t fit',
  declassify_on_unread: 'Can’t read Declassify On',
  declassify_on_blank: 'Declassify On is blank',
  declassify_on_missing: 'No Declassify On line',
  declassify_on_retired: 'Retired code',
  declassify_on_too_long: 'Declassify date too long',
  authority_line_unread: 'Can’t read this line',
  authority_line_apart: 'Line apart from its block',
  authority_label_informal: 'Informal label',
  reason_unrecognized: 'Reason not recognized',
  reason_beside_derived_from: 'Reason not needed',
  source_list_not_read: 'Can’t read the source list',
  authority_block_on_unclassified: 'Block not needed',
  doubtful_text: 'Is this a marking?',
  date: 'No date',
  edge: 'Banner line',
};

const SHORT_QUESTION = 32;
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
  if (!added.length && !removed.length) return 'Corrected';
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
  return 'Corrected';
}

export function headingOf(f: FindingView): string {
  if (f.asks && f.asks.text.length <= SHORT_QUESTION) return f.asks.text;
  const template = f.says.template ?? f.rule.predicate;
  const known = Object.hasOwn(HEADINGS, template) ? HEADINGS[template as keyof typeof HEADINGS] : null;
  const was = f.marking?.as_written?.text;
  const now = f.outcome?.result?.text;
  if (known && template !== 'list_separator') return known;
  if (was !== undefined && now !== undefined) return changeHeading(was, now);
  return known ?? f.asks?.text ?? 'Check this';
}
