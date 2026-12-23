// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * As much of Word as the pane uses, over plain strings. It checks our half: what is asked of Word, in what order.
 * It says nothing about how Word itself behaves.
 */

interface Para {
  text: string;
}
type Kind = 'header' | 'body' | 'footer';
export type FakeSection = Partial<Record<Kind, string[]>> & { firstPage?: string; linked?: true };

export class FakeWord {
  sections: Record<Kind, Para[]>[];
  /** The body paragraph the cursor is in. */
  cursor = 0;
  selected: string | null = null;
  writes = 0;
  tracked = 0;
  private readonly own: (string | undefined)[];
  private readonly listeners = new Set<() => void>();

  constructor(sections: FakeSection[]) {
    const paras = (t: string[] = ['']): Para[] => t.map((text) => ({ text }));
    this.sections = [];
    for (const s of sections) {
      const { header, footer } = (s.linked && this.sections.at(-1)) || {
        header: paras(s.header),
        footer: paras(s.footer),
      };
      this.sections.push({ header, body: paras(s.body), footer });
    }
    this.own = sections.map((s) => s.firstPage);
  }

  text(kind: Kind, section = 0): string[] {
    return this.sections[section]![kind].map((p) => p.text);
  }
  move(cursor: number): void {
    this.cursor = cursor;
    this.listeners.forEach((l) => l());
  }

  /** Put this in place of Word and Office. */
  install(to: Record<string, unknown>): void {
    to.Word = { run: <T>(f: (ctx: unknown) => Promise<T>): Promise<T> => f(this.context()) };
    to.Office = {
      HostType: { Word: 'Word' },
      EventType: { DocumentSelectionChanged: 'selection' },
      onReady: (f: (info: { host: string }) => unknown) => Promise.resolve({ host: 'Word' }).then(f),
      context: {
        requirements: { isSetSupported: () => true },
        document: {
          addHandlerAsync: (_: string, l: () => void) => this.listeners.add(l),
          removeHandlerAsync: (_: string, { handler }: { handler: () => void }) => this.listeners.delete(handler),
        },
      },
    };
  }

  private context(): unknown {
    const load = <T extends object>(o: T): T & { load: () => T } => Object.assign(o, { load: () => o as T });
    const range = (p: Para, at: () => number, length: number) => ({
      insertText: (text: string, where: string) => {
        this.writes++;
        const start = at();
        const from = where === 'End' ? start + length : start;
        p.text = p.text.slice(0, from) + text + p.text.slice(where === 'Replace' ? start + length : from);
      },
      select: () => {
        this.selected = p.text.slice(at(), at() + length);
      },
    });
    const para = (list: Para[], p: Para): Record<string, unknown> => ({
      text: p.text,
      search: (raw: string) => {
        const what = raw.replaceAll('^^', '^');
        if (what.length > 255) throw new Error('Word: the search text is too long');
        const items = [];
        for (let k = p.text.indexOf(what); k >= 0; k = p.text.indexOf(what, k + what.length)) {
          // Word keeps a found place right while the text before it changes.
          const fromEnd = p.text.length - k;
          items.push(range(p, () => p.text.length - fromEnd, what.length));
        }
        return load({ items });
      },
      insertText: (text: string, where: string) => {
        this.writes++;
        p.text = where === 'Replace' ? text : where === 'Start' ? text + p.text : p.text + text;
      },
      insertParagraph: (text: string, where: string) => {
        this.writes++;
        const made = { text };
        list.splice(list.indexOf(p) + (where === 'After' ? 1 : 0), 0, made);
        return para(list, made);
      },
      delete: () => {
        this.writes++;
        list.splice(list.indexOf(p), 1);
      },
      select: () => (this.selected = p.text),
      getRange: () => ({
        select: () => (this.selected = ''),
        compareLocationWith: () => ({
          value: this.sections[0]!.body.indexOf(p) === this.cursor ? 'Contains' : 'Before',
        }),
      }),
    });
    const body = (list: Para[]) => ({
      paragraphs: load({ items: list.map((p) => para(list, p)), getFirst: () => para(list, list[0]!) }),
      getRange: () => ({
        list,
        compareLocationWith: (other: { list: Para[] }) => ({ value: other.list === list ? 'Equal' : 'Unrelated' }),
      }),
      getTrackedChanges: () => load({ items: Array.from({ length: this.tracked }) }),
    });
    const own = (text = '') => load({ text });
    const sections = (): unknown[] =>
      this.sections.map((s, i) => ({
        body: body(s.body),
        getHeader: (t: string) => (t === 'Primary' ? body(s.header) : own(t === 'FirstPage' ? this.own[i] : '')),
        getFooter: (t: string) => (t === 'Primary' ? body(s.footer) : own()),
      }));
    return {
      sync: () => Promise.resolve(),
      document: {
        // Asked for again, a document says what it says now.
        get sections() {
          return load({ items: sections() });
        },
        body: body(this.sections[0]!.body),
        getSelection: () => ({}),
      },
    };
  }
}
