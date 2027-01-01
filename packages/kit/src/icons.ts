// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-FileCopyrightText: IBM Corp.
//
// SPDX-License-Identifier: AGPL-3.0-only AND Apache-2.0

import { button } from './marking.ts';

const CARBON_UNDO =
  'M20,10H7.8149l3.5874-3.5859L10,5,4,11,10,17l1.4023-1.4146L7.8179,12H20a6,6,0,0,1,0,12H12v2h8a8,8,0,0,0,0-16Z';

function icon(path: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'mq-icon');
  svg.setAttribute('viewBox', '0 0 32 32');
  svg.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

export function undoButton(onClick: () => void): HTMLButtonElement {
  const b = button('ghost', 'Undo', onClick);
  b.prepend(icon(CARBON_UNDO));
  return b;
}
