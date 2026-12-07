import { createMockEl } from '@test/helpers/MockElement';
import { Menu } from 'obsidian';

import type { ConversationMeta, ProjectRecord } from '@/core/types';
import {
  ConversationController,
  type ConversationControllerDeps,
} from '@/features/chat/controllers/ConversationController';
import type { ProjectListActions } from '@/features/chat/session-manager/ProjectSections';
import { ChatState } from '@/features/chat/state/ChatState';
import { t } from '@/i18n/i18n';

type MockMenu = { items: Array<{ title: string; clickHandler: (() => void) | null }> };

function lastMenu(): MockMenu {
  return (Menu as unknown as { instances: MockMenu[] }).instances.at(-1)!;
}

function createController(conversations: Partial<ConversationMeta>[]): ConversationController {
  const deps = {
    plugin: {
      getConversationList: jest.fn().mockReturnValue(conversations),
      getConversationSync: jest.fn().mockReturnValue(null),
      settings: {},
    },
    state: new ChatState(),
    getExecutionCoordinator: () => null,
  } as unknown as ConversationControllerDeps;
  return new ConversationController(deps);
}

function createActions(): jest.Mocked<ProjectListActions> {
  return {
    createProject: jest.fn().mockResolvedValue(null),
    startProjectConversation: jest.fn().mockResolvedValue(undefined),
    renameProject: jest.fn().mockResolvedValue(undefined),
    setProjectPinned: jest.fn().mockResolvedValue(undefined),
    setProjectColor: jest.fn().mockResolvedValue(undefined),
    archiveProject: jest.fn().mockResolvedValue(undefined),
    deleteProject: jest.fn().mockResolvedValue(undefined),
    chooseProjectFor: jest.fn().mockResolvedValue(undefined),
    moveToProject: jest.fn().mockResolvedValue(undefined),
  };
}

const projectA: ProjectRecord = { id: 'a', name: 'Alpha', createdAt: 1 };
const projectB: ProjectRecord = { id: 'b', name: 'Beta', createdAt: 2 };

function titles(el: any): string[] {
  return el.querySelectorAll('.claudian-history-item-title')
    .map((title: { textContent: string }) => title.textContent);
}

function render(
  conversations: Partial<ConversationMeta>[],
  projects: ProjectRecord[],
  extra: Record<string, unknown> = {},
  controller: ConversationController = createController(conversations),
) {
  const container = createMockEl();
  const projectActions = createActions();
  const onGroupCollapseChange = jest.fn();
  const onRerender = jest.fn();
  controller.renderHistoryDropdown(container, {
    onSelectConversation: jest.fn(),
    onRerender,
    showPinnedSection: true,
    sessionScope: 'active',
    sessionActionMode: 'active',
    sort: 'last-updated',
    projects,
    projectActions,
    onGroupCollapseChange,
    ...extra,
  });
  return { container, projectActions, onGroupCollapseChange, onRerender };
}

// Fork (ari): projekty w panelu to pigułki-filtry (makieta mockup-prawy-panel-kolory.html).
function projectChip(container: any, projectId: string): any {
  return container.querySelectorAll('.claudian-ari-chip--project')
    .find((chip: any) => chip.getAttribute('data-project-id') === projectId);
}

function chipLabels(container: any): string[] {
  return container.querySelectorAll('.claudian-ari-chip--project')
    .map((chip: any) => chip.querySelector('.claudian-ari-chip-label').textContent);
}

function openChipMenu(container: any, projectId: string): string[] {
  projectChip(container, projectId).dispatchEvent({
    type: 'contextmenu', preventDefault: jest.fn(), stopPropagation: jest.fn(),
  });
  return lastMenu().items.map(item => item.title);
}

describe('Project sections on the session list', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (Menu as unknown as { instances: unknown[] }).instances.length = 0;
  });

  it('renders project chips between Pinned and Sessions; project sessions stay in the list', () => {
    const { container } = render([
      { id: 'a1', title: 'Alpha one', createdAt: 1, lastActivityAt: 5, projectId: 'a' },
      { id: 'b1', title: 'Beta one', createdAt: 1, lastActivityAt: 4, projectId: 'b' },
      { id: 'free', title: 'Free', createdAt: 1, lastActivityAt: 3 },
      { id: 'pin', title: 'Pinned', createdAt: 1, lastActivityAt: 2, isPinned: true },
    ], [projectA, projectB]);

    const list = container.querySelector('.claudian-history-list');
    const sectionClasses = list.children.map((child: any) => child.className);
    expect(sectionClasses).toEqual([
      'claudian-history-section claudian-history-section--pinned',
      'claudian-history-section claudian-history-section--projects claudian-ari-projects',
      'claudian-history-section claudian-history-section--sessions',
    ]);
    const projects = container.querySelector('.claudian-history-section--projects');
    expect(projects.querySelector('.claudian-history-section-label').textContent)
      .toBe(t('chat.projects.section'));
    expect(chipLabels(projects)).toEqual(['Alpha', 'Beta']);
    expect(titles(projects)).toEqual([]);
    expect(titles(container.querySelector('.claudian-history-section--sessions')))
      .toEqual(['Alpha one', 'Beta one', 'Free']);
    expect(titles(container.querySelector('.claudian-history-section--pinned'))).toEqual(['Pinned']);
    expect(projectChip(container, 'a').querySelector('.claudian-ari-chip-count').textContent)
      .toBe('1');
  });

  it('filters the session list by a project chip and clears the filter from the Sessions header', () => {
    const conversations = [
      { id: 'a1', title: 'Alpha one', createdAt: 1, lastActivityAt: 2, projectId: 'a' },
      { id: 'free', title: 'Free', createdAt: 1, lastActivityAt: 1 },
      { id: 'pin', title: 'Pinned', createdAt: 1, lastActivityAt: 0, isPinned: true },
    ];
    const controller = createController(conversations);
    const first = render(conversations, [projectA], {}, controller);
    projectChip(first.container, 'a').click();
    expect(first.onRerender).toHaveBeenCalledTimes(1);

    const filtered = render(conversations, [projectA], {}, controller);
    expect(titles(filtered.container.querySelector('.claudian-history-section--sessions')))
      .toEqual(['Alpha one']);
    expect(titles(filtered.container.querySelector('.claudian-history-section--pinned')))
      .toEqual(['Pinned']);
    expect(projectChip(filtered.container, 'a').getAttribute('aria-pressed')).toBe('true');
    const filterChip = filtered.container.querySelector('.claudian-ari-filter-chip');
    expect(filterChip.querySelector('.claudian-ari-chip-label').textContent).toBe('Alpha');

    filterChip.click();
    const cleared = render(conversations, [projectA], {}, controller);
    expect(titles(cleared.container.querySelector('.claudian-history-section--sessions')))
      .toEqual(['Alpha one', 'Free']);
    expect(cleared.container.querySelector('.claudian-ari-filter-chip')).toBeNull();
  });

  it('shows a pinned project first and marked in Projects, not in Pinned', () => {
    const { container } = render(
      [{ id: 'a1', title: 'Alpha one', createdAt: 1, lastActivityAt: 1, projectId: 'b' }],
      [projectA, { ...projectB, isPinned: true }],
    );

    expect(chipLabels(container.querySelector('.claudian-history-section--projects')))
      .toEqual(['Beta', 'Alpha']);
    expect(projectChip(container, 'b').hasClass('is-pinned')).toBe(true);
    expect(projectChip(container, 'a').hasClass('is-pinned')).toBe(false);
    expect(container.querySelector('.claudian-history-section--pinned')).toBeNull();
  });

  it('shows a project without sessions as a chip with count 0', () => {
    const { container } = render([], [projectA]);

    expect(projectChip(container, 'a').querySelector('.claudian-ari-chip-count').textContent)
      .toBe('0');
  });

  it('colors the chip and the project sessions with the project color', () => {
    const { container } = render(
      [{ id: 'a1', title: 'Alpha one', createdAt: 1, lastActivityAt: 1, projectId: 'a' }],
      [{ ...projectA, color: '#7cc47a' }],
    );

    expect(projectChip(container, 'a').style['--ari-project-color']).toBe('#7cc47a');
    const item = container.querySelectorAll('.claudian-history-item')
      .find((el: any) => el.getAttribute('data-conversation-id') === 'a1');
    expect(item.hasClass('claudian-history-item--project-color')).toBe(true);
  });

  it('keeps the New project button reachable with zero projects', () => {
    const { container, projectActions } = render(
      [{ id: 'free', title: 'Free', createdAt: 1, lastActivityAt: 1 }],
      [],
    );

    const button = container.querySelector('.claudian-project-new-btn');
    expect(button.getAttribute('aria-label')).toBe(t('chat.projects.new'));
    button.click();
    expect(projectActions.createProject).toHaveBeenCalledTimes(1);
  });

  it('starts a project session from the chip menu', () => {
    const { container, projectActions } = render([], [projectA]);

    openChipMenu(container, 'a');
    expect(lastMenu().items[0].title).toBe(t('chat.projects.newSession'));
    lastMenu().items[0].clickHandler?.();
    expect(projectActions.startProjectConversation).toHaveBeenCalledWith('a');
  });

  it('offers six chip menu items (with Kolor…) and Unpin for a pinned project', () => {
    const { container, projectActions } = render([], [projectA, { ...projectB, isPinned: true }]);

    expect(openChipMenu(container, 'a')).toEqual([
      t('chat.projects.newSession'),
      'Kolor…',
      t('chat.projects.pin'),
      t('chat.projects.rename'),
      t('chat.projects.archiveAll'),
      t('chat.projects.delete'),
    ]);
    lastMenu().items[4].clickHandler?.();
    expect(projectActions.archiveProject).toHaveBeenCalledWith('a');

    openChipMenu(container, 'b');
    expect(lastMenu().items[2].title).toBe(t('chat.projects.unpin'));
    lastMenu().items[2].clickHandler?.();
    expect(projectActions.setProjectPinned).toHaveBeenCalledWith('b', false);
  });

  it('shows a flat result list while searching', () => {
    const { container } = render(
      [{ id: 'a1', title: 'Alpha one', createdAt: 1, lastActivityAt: 1, projectId: 'a' }],
      [projectA],
      { searchQuery: 'alpha' },
    );

    expect(container.querySelector('.claudian-history-section--projects')).toBeNull();
    expect(titles(container.querySelector('.claudian-history-section--sessions'))).toEqual(['Alpha one']);
  });

  it('keeps a project session in its Linked content group; the project is a chip', () => {
    const { container } = render([
      {
        id: 'a1',
        title: 'Alpha note',
        createdAt: 1,
        lastActivityAt: 1,
        projectId: 'a',
        linkedContentPath: 'Notes/Plan.md',
      },
    ], [projectA], { organization: 'linked-content' });

    expect(titles(container.querySelector('.claudian-history-section--projects'))).toEqual([]);
    expect(chipLabels(container)).toEqual(['Alpha']);
    expect(titles(container.querySelector('.claudian-history-section--sessions'))).toEqual(['Alpha note']);
  });

  describe('conversation row menu', () => {
    function openRowMenu(container: any, conversationId: string): string[] {
      const item = container.querySelectorAll('.claudian-history-item')
        .find((el: any) => el.getAttribute('data-conversation-id') === conversationId);
      item.dispatchEvent({ type: 'contextmenu', preventDefault: jest.fn(), stopPropagation: jest.fn() });
      return lastMenu().items.map(menuItem => menuItem.title);
    }

    it('offers Remove from project only for a session in a live project', () => {
      const { container, projectActions } = render([
        { id: 'a1', title: 'Alpha one', createdAt: 1, lastActivityAt: 2, projectId: 'a' },
        { id: 'free', title: 'Free', createdAt: 1, lastActivityAt: 1 },
        { id: 'ghost', title: 'Ghost', createdAt: 1, lastActivityAt: 0, projectId: 'deleted' },
      ], [projectA]);

      expect(openRowMenu(container, 'a1')).toEqual(expect.arrayContaining([
        t('chat.projects.moveTo'),
        t('chat.projects.removeFrom'),
      ]));
      lastMenu().items.find(item => item.title === t('chat.projects.removeFrom'))?.clickHandler?.();
      expect(projectActions.moveToProject).toHaveBeenCalledWith('a1', null);

      const freeItems = openRowMenu(container, 'free');
      expect(freeItems).toContain(t('chat.projects.moveTo'));
      expect(freeItems).not.toContain(t('chat.projects.removeFrom'));
      lastMenu().items.find(item => item.title === t('chat.projects.moveTo'))?.clickHandler?.();
      expect(projectActions.chooseProjectFor).toHaveBeenCalledWith('free');

      expect(openRowMenu(container, 'ghost')).not.toContain(t('chat.projects.removeFrom'));
    });

    it('has no project items in the Archive view', () => {
      const { container } = render(
        [{ id: 'a1', title: 'Alpha one', createdAt: 1, lastActivityAt: 1, projectId: 'a', isArchived: true }],
        [projectA],
        {
          sessionScope: 'archived',
          sessionActionMode: 'archived',
          showPinnedSection: false,
          showArchivedSection: true,
        },
      );

      expect(container.querySelector('.claudian-history-section--projects')).toBeNull();
      const items = openRowMenu(container, 'a1');
      expect(items).not.toContain(t('chat.projects.moveTo'));
      expect(items).not.toContain(t('chat.projects.removeFrom'));
    });
  });
});
