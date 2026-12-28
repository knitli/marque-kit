// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only

interface Para {
  text: string;
}
export interface FakeCritique {
  colorScheme: string;
  start: number;
  length: number;
  popupOptions?: { titleResourceId: string; subtitleResourceId: string; suggestions: string[] };
}
type Chosen = (args: { id: string; action: string; critiqueSuggestion: string }) => Promise<void>;
type Kind = 'header' | 'body' | 'footer';
export type FakeSection = Partial<Record<Kind, string[]>> & { firstPage?: string; linked?: true };

export class FakeWord {
  sections: Record<Kind, Para[]>[];
  cursor = 0;
  selected: string | null = null;
  writes = 0;
  tracked = 0;
  into = 0;
  trackingMode = 'Off';
  versions = Infinity;
  readonly annotations = new Map<string, { on: Para; critique: FakeCritique }>();
  private annotated = 0;
  private readonly choosers = new Set<Chosen>();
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
  underlined(): [string, string, string[]][] {
    return [...this.annotations.values()].map(({ on, critique: c }) => [
      c.colorScheme,
      on.text.slice(c.start, c.start + c.length),
      c.popupOptions?.suggestions ?? [],
    ]);
  }
  choose(
    suggestion: string,
    action = 'Accept',
    id = [...this.annotations].find(([, a]) => a.critique.popupOptions?.suggestions.includes(suggestion))![0],
  ): void {
    for (const c of this.choosers) void c({ id, action, critiqueSuggestion: suggestion });
  }
  type(more: string): void {
    const p = this.sections[0]!.body[this.cursor]!;
    p.text = p.text.slice(0, this.into) + more + p.text.slice(this.into);
    this.move(this.cursor, this.into + more.length);
  }
  move(cursor: number, into = 0): void {
    this.cursor = cursor;
    this.into = into;
    this.listeners.forEach((l) => l());
  }

  install(to: Record<string, unknown>): void {
    to.Word = {
      run: <T>(f: (ctx: unknown) => Promise<T>): Promise<T> => f(this.context()),
    };
    to.Office = {
      HostType: { Word: 'Word' },
      EventType: { DocumentSelectionChanged: 'selection' },
      onReady: (f: (info: { host: string }) => unknown) => Promise.resolve({ host: 'Word' }).then(f),
      context: {
        requirements: { isSetSupported: (_: string, v: string) => Number(v.split('.')[1]) <= this.versions },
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
      insertAnnotations: ({ critiques }: { critiques: FakeCritique[] }) => ({
        value: critiques.map((critique) => {
          if (critique.start + critique.length > p.text.length) throw new Error('Word: no such place');
          const id = `a${++this.annotated}`;
          this.annotations.set(id, { on: p, critique });
          return id;
        }),
      }),
      getRange: () => ({
        expandTo: () => load({ text: p.text.slice(0, this.into) }),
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
        get sections() {
          return load({ items: sections() });
        },
        body: body(this.sections[0]!.body),
        load() {
          return this;
        },
        changeTrackingMode: this.trackingMode,
        getSelection: () => load({ isEmpty: true, getRange: () => ({}) }),
        getAnnotationById: (id: string) => ({
          delete: () => {
            if (!this.annotations.delete(id)) throw new Error('Word: no such annotation');
          },
        }),
        onAnnotationPopupAction: {
          add: (chosen: Chosen) => {
            this.choosers.add(chosen);
            return { context: { sync: () => Promise.resolve() }, remove: () => this.choosers.delete(chosen) };
          },
        },
      },
    };
  }
}
