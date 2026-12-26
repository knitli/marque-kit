// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

export interface Place {
  paragraph: number;
  text: string;
  nth: number;
}

const bytes = (s: string): number => new TextEncoder().encode(s).length;

export function locate(paragraphs: string[], [start, end]: [number, number]): Place | null {
  let at = 0;
  for (const [i, p] of paragraphs.entries()) {
    const n = bytes(p);
    if (start >= at && end <= at + n && start <= end) {
      const enc = new TextEncoder().encode(p);
      const dec = new TextDecoder('utf-8', { fatal: true });
      try {
        const from = dec.decode(enc.subarray(0, start - at)).length;
        const text = dec.decode(enc.subarray(start - at, end - at));
        let nth = 0;
        for (let k = p.indexOf(text); text && k !== -1 && k < from; k = p.indexOf(text, k + 1)) nth++;
        return { paragraph: i, text, nth };
      } catch {
        return null;
      }
    }
    at += n + 1;
  }
  return null;
}

export function paragraphAt(paragraphs: string[], offset: number): number {
  let at = 0;
  for (const [i, p] of paragraphs.entries()) {
    const n = bytes(p);
    if (offset >= at && offset <= at + n) return i;
    at += n + 1;
  }
  return -1;
}

export function written(
  text: string,
  fixes: { span: [number, number]; result: string }[],
): { text: string; at: (span: [number, number]) => [number, number] } {
  const enc = new TextEncoder();
  const src = enc.encode(text);
  const edits = [...fixes].sort((a, b) => a.span[0] - b.span[0]);
  const out: number[] = [];
  let from = 0;
  for (const e of edits) {
    out.push(...src.subarray(from, e.span[0]), ...enc.encode(e.result));
    from = e.span[1];
  }
  out.push(...src.subarray(from));
  const shift = (offset: number): number =>
    edits.reduce((d, e) => (e.span[1] <= offset ? d + enc.encode(e.result).length - (e.span[1] - e.span[0]) : d), 0);
  return {
    text: new TextDecoder().decode(new Uint8Array(out)),
    at: ([s, e]) => {
      const fix = edits.find((x) => x.span[0] === s && x.span[1] === e);
      const start = s + shift(s);
      return [start, fix ? start + enc.encode(fix.result).length : e + shift(e)];
    },
  };
}
