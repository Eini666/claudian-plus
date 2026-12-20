import { setIcon } from 'obsidian';

import type { BackgroundTaskView, BackgroundWorkSnapshot } from '../../../core/execution';
import type { ChatMessage, UsageInfo } from '../../../core/types';
import { formatElapsed, formatTokens } from './BackgroundTasksPill';

/**
 * Fork (ari): pasek stanu bieżącej rozmowy na górze prawego panelu.
 * Zwinięty: jeden wiersz „tytuł · % · agenci · pliki” z linią postępu. Rozwinięty: nakładka.
 * Dane czyta co sekundę z aktywnej karty (jak pigułka zadań w tle) i przebudowuje DOM
 * tylko, gdy zmieni się to, co widać.
 */

export interface StatusStripSource {
  title: string;
  usage: UsageInfo | null;
  messages: readonly ChatMessage[];
  backgroundWork: BackgroundWorkSnapshot | null;
}

export interface ChangedFile {
  path: string;
  added: number;
  removed: number;
  /** Write bez diffu — plik zapisany w całości (zwykle nowy). */
  written: boolean;
}

const FILE_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);

function toolFilePath(input: Record<string, unknown>): string | null {
  const value = input.file_path ?? input.notebook_path ?? input.path;
  return typeof value === 'string' && value.trim() ? value : null;
}

/** Pliki zmienione w rozmowie (udane Edit/Write), zsumowane po ścieżce, w kolejności pierwszej zmiany. */
export function collectChangedFiles(messages: readonly ChatMessage[]): ChangedFile[] {
  const byPath = new Map<string, ChangedFile>();
  for (const message of messages) {
    if (message.role !== 'assistant') continue;
    for (const call of message.toolCalls ?? []) {
      if (!FILE_TOOLS.has(call.name) || call.status !== 'completed') continue;
      const path = call.diffData?.filePath ?? toolFilePath(call.input);
      if (!path) continue;
      const entry = byPath.get(path) ?? { path, added: 0, removed: 0, written: false };
      if (call.diffData) {
        entry.added += call.diffData.stats.added;
        entry.removed += call.diffData.stats.removed;
      } else if (call.name === 'Write') {
        entry.written = true;
      }
      byPath.set(path, entry);
    }
  }
  return [...byPath.values()];
}

export type ContextLevel = 'ok' | 'warn' | 'err';

/** Zielony do 60%, żółty do 85%, potem czerwony — liczone od okna z `usage` (próg kompresji). */
export function contextLevel(percentage: number): ContextLevel {
  if (percentage >= 85) return 'err';
  if (percentage >= 60) return 'warn';
  return 'ok';
}

function isActiveTask(task: BackgroundTaskView): boolean {
  return task.status === 'running' || task.status === 'pending' || task.status === 'paused';
}

function basename(path: string): string {
  return path.replace(/\\/g, '/').split('/').pop() ?? path;
}

const TICK_MS = 1000;

export class ConversationStatusStrip {
  private readonly el: HTMLElement;
  private expanded = false;
  private lastKey = '';
  private tickHandle: number | null = null;

  constructor(
    parentEl: HTMLElement,
    private readonly getSource: () => StatusStripSource | null,
    private readonly onOpenFile?: (path: string) => void,
  ) {
    this.el = parentEl.createDiv({ cls: 'claudian-ari-strip claudian-hidden' });
    const win = parentEl.ownerDocument.defaultView ?? window;
    this.tickHandle = win.setInterval(() => this.refresh(), TICK_MS);
    this.refresh();
  }

  /** Przerysowanie listy czyści kontener — pasek wraca na jego początek. */
  attachTo(container: HTMLElement): void {
    if (container.firstChild === this.el) return;
    container.insertBefore(this.el, container.firstChild);
  }

  refresh(): void {
    const source = this.getSource();
    if (!source) {
      if (this.expanded) {
        this.expanded = false;
        this.detachOutsideListeners();
      }
      if (this.lastKey !== 'none') {
        this.el.addClass('claudian-hidden');
        this.el.empty();
        this.lastKey = 'none';
      }
      return;
    }
    const files = collectChangedFiles(source.messages);
    const agents = (source.backgroundWork?.tasks ?? []).filter(isActiveTask);
    const percentage = Math.round(source.usage?.percentage ?? 0);
    const now = Date.now();
    // Czas agentów liczy się co sekundę, więc w rozwiniętym widoku klucz zmienia się co tick.
    const key = JSON.stringify([
      source.title,
      percentage,
      source.usage?.contextTokens ?? 0,
      agents.map(agent => [
        agent.id,
        agent.description,
        this.expanded ? Math.floor((now - agent.startedAt) / 1000) : 0,
      ]),
      files,
      this.expanded,
    ]);
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.render(source, files, agents, percentage, now);
  }

  private render(
    source: StatusStripSource,
    files: ChangedFile[],
    agents: BackgroundTaskView[],
    percentage: number,
    now: number,
  ): void {
    const el = this.el;
    el.empty();
    el.removeClass('claudian-hidden');
    el.toggleClass('is-open', this.expanded);
    const level = contextLevel(percentage);

    // Zwinięty: jeden wiersz z linią postępu na dole. Rozwinięty: szczegóły jako nakładka
    // nad listą — lista sesji nie zjeżdża.
    const head = el.createDiv({ cls: 'claudian-ari-strip-head' });
    head.setAttribute('role', 'button');
    head.setAttribute('tabindex', '0');
    head.setAttribute('aria-expanded', this.expanded ? 'true' : 'false');
    if (agents.length > 0) head.createSpan({ cls: 'claudian-ari-strip-spin' });
    head.createSpan({ cls: 'claudian-ari-strip-title', text: source.title });
    head.createSpan({ cls: `claudian-ari-strip-pct is-${level}`, text: `${percentage}%` });
    if (agents.length > 0) {
      head.createSpan({
        cls: 'claudian-ari-strip-meta claudian-ari-strip-meta--agents',
        text: agents.length === 1 ? '1 agent' : `${agents.length} ag.`,
      });
    }
    if (files.length > 0) {
      head.createSpan({ cls: 'claudian-ari-strip-meta', text: `${files.length} pl.` });
    }
    setIcon(head.createSpan({ cls: 'claudian-ari-strip-chev' }), 'chevron-down');
    const progress = el.createSpan({ cls: `claudian-ari-strip-progress is-${level}` });
    progress.createSpan().setCssProps({ width: `${Math.min(100, percentage)}%` });
    head.addEventListener('click', () => this.setExpanded(!this.expanded));
    head.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      this.setExpanded(!this.expanded);
    });

    if (!this.expanded) return;

    const pop = el.createDiv({ cls: 'claudian-ari-strip-pop' });
    const ctxSec = pop.createDiv({ cls: 'claudian-ari-strip-sec' });
    const usage = source.usage;
    ctxSec.createDiv({
      cls: 'claudian-ari-strip-line',
      text: usage
        ? `Kontekst ${formatTokens(usage.contextTokens)} / ${formatTokens(usage.contextWindow)}`
        : 'Kontekst — brak danych (pierwsza tura)',
    });
    const bar = ctxSec.createDiv({ cls: `claudian-ari-bar is-${level}` });
    bar.createSpan().setCssProps({ width: `${Math.min(100, percentage)}%` });

    if (agents.length > 0) {
      const sec = pop.createDiv({ cls: 'claudian-ari-strip-sec' });
      const header = sec.createDiv({ cls: 'claudian-ari-strip-sec-head' });
      header.createSpan({ text: 'Agenci w tle' });
      header.createSpan({ text: String(agents.length) });
      for (const agent of agents) {
        const row = sec.createDiv({ cls: 'claudian-ari-strip-row' });
        row.createSpan({ cls: 'claudian-ari-strip-spin' });
        row.createSpan({
          cls: 'claudian-ari-strip-row-label',
          text: agent.agentType ? `${agent.agentType} · ${agent.description}` : agent.description,
        });
        row.createSpan({ cls: 'claudian-ari-strip-row-meta', text: formatElapsed(now - agent.startedAt) });
      }
    }

    if (files.length > 0) {
      const sec = pop.createDiv({ cls: 'claudian-ari-strip-sec' });
      const header = sec.createDiv({ cls: 'claudian-ari-strip-sec-head' });
      header.createSpan({ text: 'Pliki zmienione' });
      header.createSpan({ text: String(files.length) });
      // Długa rozmowa potrafi mieć dziesiątki plików — lista przewija się zamiast zjadać panel.
      const fileList = sec.createDiv({ cls: 'claudian-ari-strip-files' });
      for (const file of files) {
        const row = fileList.createDiv({ cls: 'claudian-ari-strip-row claudian-ari-strip-file' });
        row.setAttribute('title', file.path);
        const label = row.createSpan({ cls: 'claudian-ari-strip-row-label', text: basename(file.path) });
        if (this.onOpenFile) {
          label.addClass('is-link');
          label.addEventListener('click', () => this.onOpenFile?.(file.path));
        }
        const stats = row.createSpan({ cls: 'claudian-ari-strip-row-meta' });
        if (file.added > 0 || file.removed > 0) {
          stats.createSpan({ cls: 'claudian-ari-add', text: `+${file.added}` });
          stats.createSpan({ cls: 'claudian-ari-del', text: ` −${file.removed}` });
        } else if (file.written) {
          stats.createSpan({ cls: 'claudian-ari-add', text: 'zapis' });
        }
      }
    }
  }

  /** Nakładkę zamyka ponowny klik w pasek, klik poza nim albo Escape. */
  private setExpanded(expanded: boolean): void {
    if (this.expanded === expanded) return;
    this.expanded = expanded;
    const doc = this.el.ownerDocument;
    if (expanded) {
      doc.addEventListener('mousedown', this.onOutsidePointer, true);
      doc.addEventListener('keydown', this.onEscape, true);
    } else {
      this.detachOutsideListeners();
    }
    this.lastKey = '';
    this.refresh();
  }

  private readonly onOutsidePointer = (event: Event): void => {
    const target = event.target as Node | null;
    if (target && this.el.contains(target)) return;
    this.setExpanded(false);
  };

  private readonly onEscape = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') this.setExpanded(false);
  };

  private detachOutsideListeners(): void {
    const doc = this.el.ownerDocument;
    doc.removeEventListener('mousedown', this.onOutsidePointer, true);
    doc.removeEventListener('keydown', this.onEscape, true);
  }

  destroy(): void {
    this.detachOutsideListeners();
    if (this.tickHandle !== null) {
      (this.el.ownerDocument.defaultView ?? window).clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
    this.el.remove();
  }
}
