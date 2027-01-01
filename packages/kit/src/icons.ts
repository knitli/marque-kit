// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-FileCopyrightText: IBM Corp.
//
// SPDX-License-Identifier: AGPL-3.0-only AND Apache-2.0

import { button, el } from './marking.ts';

const CARBON_UNDO =
  'M20,10H7.8149l3.5874-3.5859L10,5,4,11,10,17l1.4023-1.4146L7.8179,12H20a6,6,0,0,1,0,12H12v2h8a8,8,0,0,0,0-16Z';

const CARBON_FLAG = 'M6,30H4V2H28l-5.8,9L28,20H6ZM6,18H24.33L19.8,11l4.53-7H6Z';
const PARENTHESES =
  'M10.6,4 12.4,5.2C9.6,8.4,8.2,12,8.2,16s1.4,7.6,4.2,10.8L10.6,28C7.4,24.6,5.8,20.6,5.8,16S7.4,7.4,10.6,4Z M21.4,4 19.6,5.2C22.4,8.4,23.8,12,23.8,16s-1.4,7.6-4.2,10.8L21.4,28C24.6,24.6,26.2,20.6,26.2,16S24.6,7.4,21.4,4Z';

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

export function heading(cls: string, text: string): HTMLHeadingElement {
  const h = el('h3', cls);
  const about = /^(?:(Banners?)|Portions?): /.exec(text);
  if (!about) {
    h.textContent = text;
    return h;
  }
  const word = el('span', 'mq-about');
  word.title = about[1] ? 'Banner lines' : 'Portion marks';
  word.append(icon(about[1] ? CARBON_FLAG : PARENTHESES), el('span', 'mq-sr', about[0]));
  h.append(word, text.slice(about[0].length));
  return h;
}
