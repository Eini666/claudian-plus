import { Menu, Notice, setIcon } from 'obsidian';

import type { ConversationMeta } from '../../../core/types';
import { t } from '../../../i18n/i18n';
import { makeDropTarget } from './SessionDragDrop';
import type { SessionListSection } from './SessionListOrganizer';

/** Project actions the session list can trigger (implemented by `ProjectActions`). */
export interface ProjectListActions {
  createProject(): Promise<unknown>;
  startProjectConversation(projectId: string): Promise<void>;
  renameProject(projectId: string): Promise<void>;
  setProjectPinned(projectId: string, isPinned: boolean): Promise<void>;
  setProjectColor(projectId: string, color: string | null): Promise<void>;
  archiveProject(projectId: string): Promise<void>;
  deleteProject(projectId: string): Promise<void>;
  chooseProjectFor(conversationId: string): Promise<void>;
  moveToProject(conversationId: string, projectId: string | null): Promise<void>;
}

export interface ProjectSectionContext {
  projectActions: ProjectListActions;
  collapsedGroupKeys?: ReadonlySet<string>;
  onGroupCollapseChange?: (groupKey: string, collapsed: boolean) => void;
  onRerender: () => void;
  /** Current project of a conversation; lets a drop onto its own project do nothing. */
  projectIdOf?: (conversationId: string) => string | null | undefined;
  renderConversation: (parent: HTMLElement, conversation: ConversationMeta) => void;
}

function runProjectAction(action: () => Promise<unknown>): void {
  void action().catch((error: unknown) => {
    new Notice(`Project action failed: ${error instanceof Error ? error.message : String(error)}`);
  });
}

function bindActivate(
  el: HTMLElement,
  action: (event?: MouseEvent) => void,
  stopPropagation: boolean,
): void {
  el.addEventListener('click', (event) => {
    if (stopPropagation) event.stopPropagation();
    action(event);
  });
  el.addEventListener('keydown', (event) => {
    if (stopPropagation) event.stopPropagation();
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    action();
  });
}

function createActionButton(
  parent: HTMLElement,
  cls: string,
  icon: string,
  label: string,
  action: (event?: MouseEvent) => void,
): HTMLElement {
  const button = parent.createSpan({ cls });
  button.setAttribute('role', 'button');
  button.setAttribute('tabindex', '0');
  button.setAttribute('aria-label', label);
  button.setAttribute('title', label);
  setIcon(button, icon);
  bindActivate(button, action, true);
  return button;
}

/** "Projects" section between Pinned and Sessions; the header + stays reachable with zero projects. */
export function renderProjectsSection(
  list: HTMLElement,
  sections: readonly SessionListSection[],
  context: ProjectSectionContext,
): void {
  const section = list.createDiv({
    cls: 'claudian-history-section claudian-history-section--projects',
  });
  const header = section.createDiv({
    cls: 'claudian-history-header claudian-session-section-header',
  });
  header.createSpan({
    cls: 'claudian-history-section-label',
    text: t('chat.projects.section'),
  });
  const actions = header.createDiv({ cls: 'claudian-session-header-actions' });
  const newButton = actions.createDiv({ cls: 'claudian-session-header-btn claudian-project-new-btn' });
  newButton.setAttribute('role', 'button');
  newButton.setAttribute('tabindex', '0');
  newButton.setAttribute('aria-label', t('chat.projects.new'));
  newButton.setAttribute('title', t('chat.projects.new'));
  setIcon(newButton.createDiv({ cls: 'claudian-session-header-icon' }), 'plus');
  bindActivate(newButton, () => runProjectAction(() => context.projectActions.createProject()), false);

  const items = section.createDiv({ cls: 'claudian-history-section-items' });
  for (const projectSection of sections) {
    renderProjectGroup(items, projectSection, false, context);
  }
}

/** One project row (chevron, name, count, +, ⋯) and its conversations. */
export function renderProjectGroup(
  parent: HTMLElement,
  section: SessionListSection,
  isPinned: boolean,
  context: ProjectSectionContext,
): void {
  const projectId = section.projectId ?? '';
  const { projectActions } = context;
  const isCollapsed = context.collapsedGroupKeys?.has(section.key) ?? false;

  const header = parent.createDiv({
    cls: 'claudian-session-group-header claudian-session-group-header--project',
  });
  header.setAttribute('data-group-kind', 'project');
  header.setAttribute('data-project-id', projectId);
  header.setAttribute('role', 'button');
  header.setAttribute('tabindex', '0');
  header.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
  setIcon(
    header.createSpan({ cls: 'claudian-session-group-icon claudian-project-chevron' }),
    isCollapsed ? 'chevron-right' : 'chevron-down',
  );
  header.createSpan({ cls: 'claudian-session-group-label', text: section.label ?? '' });
  header.createSpan({
    cls: 'claudian-session-group-count',
    text: String(section.conversations.length),
  });

  const startConversation = (): void => runProjectAction(
    () => projectActions.startProjectConversation(projectId),
  );
  const showMenu = (event?: MouseEvent): void => {
    const menu = new Menu().setUseNativeMenu(false);
    menu.addItem(item => item
      .setTitle(t('chat.projects.newSession'))
      .onClick(startConversation));
    menu.addItem(item => item
      .setTitle(isPinned ? t('chat.projects.unpin') : t('chat.projects.pin'))
      .onClick(() => runProjectAction(() => projectActions.setProjectPinned(projectId, !isPinned))));
    menu.addItem(item => item
      .setTitle(t('chat.projects.rename'))
      .onClick(() => runProjectAction(() => projectActions.renameProject(projectId))));
    menu.addSeparator();
    menu.addItem(item => item
      .setTitle(t('chat.projects.archiveAll'))
      .onClick(() => runProjectAction(() => projectActions.archiveProject(projectId))));
    menu.addItem(item => item
      .setTitle(t('chat.projects.delete'))
      .setWarning(true)
      .onClick(() => runProjectAction(() => projectActions.deleteProject(projectId))));
    if (event) {
      menu.showAtMouseEvent(event);
      return;
    }
    const rect = header.getBoundingClientRect();
    menu.showAtPosition({ x: rect.right, y: rect.bottom }, header.ownerDocument);
  };

  createActionButton(
    header,
    'claudian-session-group-new-action',
    'plus',
    t('chat.projects.newSession'),
    startConversation,
  );
  createActionButton(
    header,
    'claudian-session-group-new-action claudian-project-menu-action',
    'ellipsis',
    'Project options',
    showMenu,
  );
  header.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    event.stopPropagation();
    showMenu(event);
  });
  makeDropTarget(
    header,
    conversationId => runProjectAction(() => projectActions.moveToProject(conversationId, projectId)),
    conversationId => context.projectIdOf?.(conversationId) === projectId,
  );
  bindActivate(header, () => {
    context.onGroupCollapseChange?.(section.key, !isCollapsed);
    context.onRerender();
  }, false);

  const body = parent.createDiv({
    cls: [
      'claudian-session-group-body',
      isCollapsed ? 'claudian-session-group-body--collapsed' : '',
    ].filter(Boolean).join(' '),
  });
  body.setAttribute('data-group-key', section.key);
  if (isCollapsed) return;

  if (section.conversations.length === 0) {
    body.createDiv({ cls: 'claudian-session-group-empty', text: t('chat.projects.empty') });
    return;
  }
  for (const conversation of section.conversations) {
    context.renderConversation(body, conversation);
  }
}

// ============================================
// Fork (ari): projects as colored chips; a chip filters the session list
// ============================================

/** Palette offered in the project menu (mockup `mockup-prawy-panel-kolory.html`). */
export const PROJECT_COLORS: ReadonlyArray<{ name: string; value: string }> = [
  { name: 'Fiolet', value: '#9d8cf0' },
  { name: 'Zieleń', value: '#7cc47a' },
  { name: 'Morski', value: '#4fb8b0' },
  { name: 'Złoto', value: '#d6b25e' },
  { name: 'Róż', value: '#d46a8c' },
  { name: 'Błękit', value: '#6fa8e0' },
  { name: 'Lila', value: '#c7a0e0' },
  { name: 'Brzoskwinia', value: '#e09a6a' },
];

export interface ProjectChipsContext extends ProjectSectionContext {
  activeProjectId: string | null;
  onProjectFilterChange: (projectId: string | null) => void;
  colorOf: (projectId: string) => string | undefined;
  isPinnedProject: (projectId: string) => boolean;
}

/** Swatch popover on `body` (a popover inside the panel gets clipped). */
function showColorPopover(
  anchor: HTMLElement,
  current: string | undefined,
  onPick: (color: string | null) => void,
): void {
  const doc = anchor.ownerDocument;
  doc.querySelector('.claudian-ari-color-popover')?.remove();
  const popover = doc.body.createDiv({ cls: 'claudian-ari-color-popover' });
  const onOutside = (event: MouseEvent): void => {
    if (!popover.contains(event.target as Node)) close();
  };
  const close = (): void => {
    popover.remove();
    doc.removeEventListener('mousedown', onOutside, true);
  };
  for (const color of [...PROJECT_COLORS, { name: 'Bez koloru', value: '' }]) {
    const swatch = popover.createDiv({
      cls: [
        'claudian-ari-color-swatch',
        color.value ? '' : 'claudian-ari-color-swatch--none',
        (current ?? '') === color.value ? 'is-selected' : '',
      ].filter(Boolean).join(' '),
    });
    if (color.value) swatch.setCssProps({ '--ari-swatch': color.value });
    swatch.setAttribute('role', 'button');
    swatch.setAttribute('tabindex', '0');
    swatch.setAttribute('aria-label', color.name);
    swatch.setAttribute('title', color.name);
    bindActivate(swatch, () => {
      close();
      onPick(color.value || null);
    }, true);
  }
  const rect = anchor.getBoundingClientRect();
  popover.style.left = `${Math.round(rect.left)}px`;
  popover.style.top = `${Math.round(rect.bottom + 4)}px`;
  doc.addEventListener('mousedown', onOutside, true);
}

function showProjectChipMenu(
  chip: HTMLElement,
  projectId: string,
  context: ProjectChipsContext,
  event?: MouseEvent,
): void {
  const { projectActions } = context;
  const isPinned = context.isPinnedProject(projectId);
  const menu = new Menu().setUseNativeMenu(false);
  menu.addItem(item => item
    .setTitle(t('chat.projects.newSession'))
    .onClick(() => runProjectAction(() => projectActions.startProjectConversation(projectId))));
  menu.addItem(item => item
    .setTitle('Kolor…')
    .onClick(() => showColorPopover(chip, context.colorOf(projectId), color => (
      runProjectAction(() => projectActions.setProjectColor(projectId, color))
    ))));
  menu.addItem(item => item
    .setTitle(isPinned ? t('chat.projects.unpin') : t('chat.projects.pin'))
    .onClick(() => runProjectAction(() => projectActions.setProjectPinned(projectId, !isPinned))));
  menu.addItem(item => item
    .setTitle(t('chat.projects.rename'))
    .onClick(() => runProjectAction(() => projectActions.renameProject(projectId))));
  menu.addSeparator();
  menu.addItem(item => item
    .setTitle(t('chat.projects.archiveAll'))
    .onClick(() => runProjectAction(() => projectActions.archiveProject(projectId))));
  menu.addItem(item => item
    .setTitle(t('chat.projects.delete'))
    .setWarning(true)
    .onClick(() => runProjectAction(() => projectActions.deleteProject(projectId))));
  if (event) {
    menu.showAtMouseEvent(event);
    return;
  }
  const rect = chip.getBoundingClientRect();
  menu.showAtPosition({ x: rect.left, y: rect.bottom }, chip.ownerDocument);
}

/** „Projekty”: header with +, then one chip per project (pinned first). Click = filter. */
export function renderProjectChipsSection(
  list: HTMLElement,
  sections: readonly SessionListSection[],
  context: ProjectChipsContext,
): void {
  const section = list.createDiv({
    cls: 'claudian-history-section claudian-history-section--projects claudian-ari-projects',
  });
  const header = section.createDiv({
    cls: 'claudian-history-header claudian-session-section-header',
  });
  header.createSpan({
    cls: 'claudian-history-section-label',
    text: t('chat.projects.section'),
  });
  const actions = header.createDiv({ cls: 'claudian-session-header-actions' });
  const newButton = actions.createDiv({ cls: 'claudian-session-header-btn claudian-project-new-btn' });
  newButton.setAttribute('role', 'button');
  newButton.setAttribute('tabindex', '0');
  newButton.setAttribute('aria-label', t('chat.projects.new'));
  newButton.setAttribute('title', t('chat.projects.new'));
  setIcon(newButton.createDiv({ cls: 'claudian-session-header-icon' }), 'plus');
  bindActivate(newButton, () => runProjectAction(() => context.projectActions.createProject()), false);

  if (sections.length === 0) return;
  const chips = section.createDiv({ cls: 'claudian-ari-chips' });
  for (const projectSection of sections) {
    const projectId = projectSection.projectId ?? '';
    const isActive = context.activeProjectId === projectId;
    const color = context.colorOf(projectId);
    const chip = chips.createDiv({
      cls: [
        'claudian-ari-chip',
        'claudian-ari-chip--project',
        isActive ? 'is-active' : '',
        context.isPinnedProject(projectId) ? 'is-pinned' : '',
      ].filter(Boolean).join(' '),
    });
    chip.setAttribute('data-project-id', projectId);
    chip.setAttribute('role', 'button');
    chip.setAttribute('tabindex', '0');
    chip.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    chip.setAttribute(
      'title',
      isActive ? 'Pokaż wszystkie sesje' : `Pokaż tylko: ${projectSection.label ?? ''}`,
    );
    if (color) chip.setCssProps({ '--ari-project-color': color });
    chip.createSpan({ cls: 'claudian-ari-chip-dot' });
    chip.createSpan({ cls: 'claudian-ari-chip-label', text: projectSection.label ?? '' });
    chip.createSpan({
      cls: 'claudian-ari-chip-count',
      text: String(projectSection.conversations.length),
    });
    bindActivate(chip, () => {
      context.onProjectFilterChange(isActive ? null : projectId);
    }, false);
    chip.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      showProjectChipMenu(chip, projectId, context, event);
    });
    makeDropTarget(
      chip,
      conversationId => runProjectAction(
        () => context.projectActions.moveToProject(conversationId, projectId),
      ),
      conversationId => context.projectIdOf?.(conversationId) === projectId,
    );
  }
}
