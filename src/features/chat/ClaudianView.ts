import type { EventRef, ViewStateResult, WorkspaceLeaf } from 'obsidian';
import { ItemView, Menu, Notice, Scope, setIcon, TFile } from 'obsidian';

import {
  decodeTabWorkspaceViewState,
  resolveTabRestorePlan,
  TAB_WORKSPACE_VIEW_STATE_KEY,
  TAB_WORKSPACE_VIEW_STATE_VERSION,
  type TabWorkspaceViewState,
} from '../../core/bootstrap/tabManagerState';
import { StartupProfiler } from '../../core/performance/StartupProfiler';
import { getHiddenProviderCommandSet } from '../../core/providers/commands/hiddenCommands';
import {
  getProviderSettingsSnapshotWithModel,
  resolveConversationModel,
} from '../../core/providers/conversationModel';
import { ProviderRegistry } from '../../core/providers/ProviderRegistry';
import { type AppTabManagerState, DEFAULT_CHAT_PROVIDER_ID, type ProviderId } from '../../core/providers/types';
import { type ConversationMeta, VIEW_TYPE_CLAUDIAN } from '../../core/types';
import { t } from '../../i18n/i18n';
import { confirm } from '../../shared/modals/ConfirmModal';
import { pickProject, promptProjectName } from '../../shared/modals/ProjectPickerModal';
import {
  cancelScheduledAnimationFrame,
  scheduleAnimationFrame,
  type ScheduledAnimationFrame,
} from '../../utils/animationFrame';
import type {
  FeatureHost,
  FeatureTabManagerHost,
  TabWorkspaceStateDeliveryRegistration,
} from '../FeatureHost';
import { dopiskGlosowki, jestPozaDomem, komunikatZmianyTrybu } from '../telegram/voiceInstructions';
import type { HistoryConversationStatus } from './controllers/ConversationController';
import { ConversationFindBar } from './controllers/ConversationFindBar';
import { folderMostu, odbierzWiadomosc } from './services/ariTelefon';
import { MentionCacheCoordinator } from './services/MentionCacheCoordinator';
import { TabStatePersistenceCoordinator } from './services/TabStatePersistenceCoordinator';
import { ProjectActions } from './session-manager/ProjectActions';
import { getObsidianLanguage } from './session-manager/ProvisionalNoteNames';
import { renderSessionGroupToggleIcon } from './session-manager/SessionManagerIcons';
import { getTabProviderId } from './tabs/providerResolution';
import { TabBar } from './tabs/TabBar';
import { sendTabInputMessageFromExplicitEnterShortcut } from './tabs/TabInputEvents';
import { commitProvisionalTab } from './tabs/TabLifecycle';
import { TabManager } from './tabs/TabManager';
import { togglePlanMode } from './tabs/TabProviderState';
import type { AssembledTabRuntime, TabId } from './tabs/types';
import { ConversationStatusStrip } from './ui/ConversationStatusStrip';
import { recalculateUsageForModel } from './utils/usageInfo';

type LoadableView = {
  containerEl?: HTMLElement;
  load: () => Promise<void> | void;
};

type SessionSearchScrollState = {
  pinnedScrollTop: number;
  sessionScrollTop: number;
};

const WIDE_SESSION_LAYOUT_MIN_WIDTH = 600;
const MIN_CHAT_PANEL_WIDTH = 320;
const MIN_SESSION_SIDEBAR_WIDTH = 180;
const SESSION_RESIZER_WIDTH = 5;
const SESSION_RESIZE_KEYBOARD_STEP = 16;
const ARI_COLLAPSED_SECTIONS_KEY = 'claudian-ari-collapsed-sections';

export class ClaudianView extends ItemView {
  private plugin: FeatureHost;

  // Tab management
  private tabManager: TabManager | null = null;
  private mentionCacheCoordinator: MentionCacheCoordinator | null = null;
  private tabBar: TabBar | null = null;
  private tabBarContainerEl: HTMLElement | null = null;
  private chatPanelEl: HTMLElement | null = null;
  private tabContentEl: HTMLElement | null = null;
  private navRowContent: HTMLElement | null = null;
  private inputFooterEl: HTMLElement | null = null;
  private inputNavRowHostEl: HTMLElement | null = null;
  private activeInputSlotEl: HTMLElement | null = null;
  private activeInputTabId: TabId | null = null;

  // DOM Elements
  private viewContainerEl: HTMLElement | null = null;
  private findBar: ConversationFindBar | null = null;
  private newTabButtonEl: HTMLElement | null = null;
  private sessionNewButtonEl: HTMLElement | null = null;
  private sessionSearchFieldEl: HTMLElement | null = null;
  private sessionSearchInputEl: HTMLInputElement | null = null;
  private sessionSearchDismissCleanup: (() => void) | null = null;
  private sessionGroupToggleButtonEl: HTMLElement | null = null;

  // History elements
  private historyDropdown: HTMLElement | null = null;
  private historyRenderAbortController: AbortController | null = null;
  private sessionSidebarEl: HTMLElement | null = null;
  /** Fork (ari): pasek stanu bieżącej rozmowy nad listą sesji. */
  private statusStrip: ConversationStatusStrip | null = null;
  /** Fork (ari): rząd nad paskiem stanu — etykieta Sessions i ikony New / Search / Archive. */
  private ariNavEl: HTMLElement | null = null;
  private ariTabActionsEl: HTMLElement | null = null;
  /** Zwinięte sekcje listy sesji: 'pinned' | 'projects'; czytane leniwie z localStorage vaulta. */
  private ariCollapsedSectionsCache: Set<string> | null = null;
  private sidebarSurfaceTrackEl: HTMLElement | null = null;
  private sessionSurfaceEl: HTMLElement | null = null;
  private sessionSidebarResizerEl: HTMLElement | null = null;
  private sessionSidebarRenderAbortController: AbortController | null = null;
  private sessionSidebarResizeObserver: ResizeObserver | null = null;
  private sessionSidebarResizeCleanup: (() => void) | null = null;
  private sessionSidebarWidth: number | null = null;
  private isWideSessionLayout = false;
  private requestedWideSessionLayout = false;
  private sessionLayoutRequestRevision = 0;
  private pendingProvisionalTabCleanup: Promise<void> | null = null;
  private pendingSessionLayoutTransition: Promise<void> | null = null;
  private isArchiveSessionView = false;
  private isSessionSearchActive = false;
  private isSessionSearchComposing = false;
  private sessionSearchQuery = '';
  private sessionSearchRestoreState: SessionSearchScrollState | null = null;
  private searchCollapsedSessionGroupKeys?: Set<string> = new Set<string>();
  private collapsedSessionGroupKeys?: Set<string> = new Set<string>();
  private projectActions?: ProjectActions;
  private sessionGroupKeys?: Set<string> = new Set<string>();

  // Event refs for cleanup
  private eventRefs: EventRef[] = [];

  // Debouncing for tab bar updates
  private pendingTabBarUpdate: ScheduledAnimationFrame | null = null;
  private tabStatePersistence: TabStatePersistenceCoordinator | null = null;
  private hasTabWorkspaceViewState = false;
  private pendingTabWorkspaceState: AppTabManagerState | null = null;
  private finalizedTabWorkspaceState: AppTabManagerState | null = null;
  private tabWorkspaceStateDelivery: TabWorkspaceStateDeliveryRegistration | null = null;
  private initializedTabWorkspaceLifecycleRevision = -1;
  private tabWorkspaceInitialization: {
    lifecycleRevision: number;
    promise: Promise<void>;
  } | null = null;
  private shutdownSnapshotPromise: Promise<void> | null = null;
  private viewLifecycleRevision = 0;
  private viewShutdownStarted = false;
  private telefonInterval?: number;
  private ostatniTrybPozaDomem?: boolean;

  constructor(leaf: WorkspaceLeaf, plugin: FeatureHost) {
    super(leaf);
    this.plugin = plugin;

    // Hover Editor compatibility: Define load as an instance method that can't be
    // overwritten by prototype patching. Hover Editor patches ClaudianView.prototype.load
    // after our class is defined, but instance methods take precedence over prototype methods.
    const prototype = Object.getPrototypeOf(this) as LoadableView;
    const originalLoad = prototype.load.bind(this);
    Object.defineProperty(this, 'load', {
      value: async () => {
        // Ensure containerEl exists before any patched load code tries to use it
        if (!this.containerEl) {
          (this as LoadableView).containerEl = createDiv({ cls: 'view-content' });
        }
        // Wrap in try-catch to prevent Hover Editor errors from breaking our view
        try {
          return await originalLoad();
        } catch {
          // Hover Editor may throw if its DOM setup fails - continue anyway
        }
      },
      writable: false,
      configurable: false,
    });
  }

  getViewType(): string {
    return VIEW_TYPE_CLAUDIAN;
  }

  getDisplayText(): string {
    return 'Claudian';
  }

  getIcon(): string {
    return 'bot';
  }

  getState(): Record<string, unknown> {
    const state = this.pendingTabWorkspaceState
      ?? this.captureTabWorkspaceState(this.tabManager)
      ?? this.finalizedTabWorkspaceState;
    if (!state) return {};

    const tabWorkspace: TabWorkspaceViewState = {
      version: TAB_WORKSPACE_VIEW_STATE_VERSION,
      ...state,
    };
    return { [TAB_WORKSPACE_VIEW_STATE_KEY]: tabWorkspace };
  }

  async setState(state: unknown, _result: ViewStateResult): Promise<void> {
    const record = state && typeof state === 'object' && !Array.isArray(state)
      ? state as Record<string, unknown>
      : null;
    const hasTabWorkspaceViewState = record !== null
      && TAB_WORKSPACE_VIEW_STATE_KEY in record;
    this.hasTabWorkspaceViewState = hasTabWorkspaceViewState;
    this.pendingTabWorkspaceState = null;

    if (hasTabWorkspaceViewState && record) {
      this.pendingTabWorkspaceState = decodeTabWorkspaceViewState(
        record[TAB_WORKSPACE_VIEW_STATE_KEY],
      );
    }

    const registration = this.plugin.registerTabWorkspaceStateDelivery(
      this,
      this.hasTabWorkspaceViewState,
    );
    this.tabWorkspaceStateDelivery = registration;
    const lifecycleRevision = this.viewLifecycleRevision ?? 0;

    if (this.initializedTabWorkspaceLifecycleRevision === lifecycleRevision) return;

    if (registration.declarationsReady) {
      await this.initializeTabWorkspace(lifecycleRevision);
      return;
    }

    void registration.waitUntilDeclarationsReady
      .then(() => this.initializeTabWorkspace(lifecycleRevision))
      .catch(() => undefined);
  }

  /** Refreshes model-dependent UI across all tabs (used after settings/env changes). */
  refreshModelSelector(changedProviderId?: ProviderId): void {
    this.tabManager?.reconcileProviderAvailability();
    for (const tab of this.tabManager?.getAllTabs() ?? []) {
      const providerId = getTabProviderId(tab, this.plugin);
      if (
        changedProviderId
        && tab.conversationId !== null
        && providerId !== changedProviderId
      ) {
        continue;
      }
      const conversation = tab.conversationId
        ? this.plugin.getConversationSync(tab.conversationId)
        : null;
      const modelOverride = conversation
        ? resolveConversationModel(this.plugin.settings, providerId, conversation).model
        : tab.conversationId === null
        ? tab.draftModel
        : null;
      const providerSettings = getProviderSettingsSnapshotWithModel(
        this.plugin.settings,
        providerId,
        modelOverride,
      );
      const model = providerSettings.model;
      const uiConfig = ProviderRegistry.getChatUIConfig(providerId);
      const capabilities = ProviderRegistry.getCapabilities(providerId);
      const contextWindow = uiConfig.getContextWindowSize(
        model,
        providerSettings.customContextLimits,
        providerSettings,
      );

      if (tab.state.usage) {
        tab.state.usage = recalculateUsageForModel(tab.state.usage, model, contextWindow);
      }

      tab.ui.modelSelector.updateDisplay();
      tab.ui.modelSelector.renderOptions();
      tab.ui.modeSelector.updateDisplay();
      tab.ui.modeSelector.renderOptions();
      tab.ui.thinkingBudgetSelector.updateDisplay();
      tab.ui.permissionToggle.updateDisplay();
      tab.ui.serviceTierToggle.updateDisplay();
      tab.dom.inputWrapper.toggleClass(
        'claudian-input-plan-mode',
        providerSettings.permissionMode === 'plan' && capabilities.supportsPlanMode,
      );
    }

    if (!changedProviderId) {
      this.tabManager?.primeProviderExecution();
    }
  }

  invalidateProviderCommandCaches(providerIds?: ProviderId[]): void {
    this.tabManager?.invalidateProviderCommandCaches(providerIds);
  }

  invalidateProviderResources(providerIds: ProviderId[], generation: number): void {
    this.tabManager?.invalidateProviderResources(providerIds, generation);
  }

  /** Updates provider-scoped hidden commands on all tabs after settings changes. */
  updateHiddenProviderCommands(): void {
    for (const tab of this.tabManager?.getAllTabs() ?? []) {
      tab.ui.composerDropdown.setHiddenCommands(
        getHiddenProviderCommandSet(this.plugin.settings, getTabProviderId(tab, this.plugin)),
      );
    }
  }

  async onOpen() {
    const span = StartupProfiler.start('view-open');
    try {
      await this.onOpenImpl();
    } finally {
      StartupProfiler.finish(span);
    }
  }

  private async onOpenImpl() {
    const previousLifecycleWasClosing = this.viewShutdownStarted === true;
    const shutdownSnapshotPromise = previousLifecycleWasClosing
      ? this.shutdownSnapshotPromise
      : null;
    this.viewShutdownStarted = false;
    if (!previousLifecycleWasClosing) {
      this.finalizedTabWorkspaceState = null;
    }
    const lifecycleRevision = (this.viewLifecycleRevision ?? 0) + 1;
    this.viewLifecycleRevision = lifecycleRevision;

    // Guard: Hover Editor and similar plugins may call onOpen before DOM is ready.
    // containerEl must exist before we can access contentEl or create elements.
    if (!this.containerEl) {
      return;
    }

    // Use contentEl (standard Obsidian API) as primary target.
    // Hover Editor and other plugins may modify the DOM structure,
    // so we need fallbacks to handle non-standard scenarios.
    let container: HTMLElement | null =
      this.contentEl ?? (this.containerEl.children[1] as HTMLElement | null);

    if (!container) {
      // Last resort: create our own container inside containerEl
      container = this.containerEl.createDiv();
    }

    this.viewContainerEl = container;
    this.viewContainerEl.empty();
    this.viewContainerEl.addClass('claudian-container');

    this.buildViewLayout();
    if (!this.tabContentEl) return;
    // Wiadomość „Ari, …" z telefonu idzie do aktywnej karty jak wpisana przy biurku;
    // gdy Ari pracuje, `sendMessage` wstawia ją do kolejki. Prefiks mówi Ari, że użytkownik
    // jest poza domem i odpowiedź ma pójść też głosówką.
    // Most wyłączony = brak odpytywania; włączenie działa po ponownym otwarciu widoku.
    if (this.telefonInterval === undefined && folderMostu(this.plugin.settings)) {
      this.telefonInterval = this.registerInterval(window.setInterval(() => {
        void this.wyslijZTelefonu();
        void this.powiadomOZmianieTrybu();
      }, 5000));
    }
    this.initializeSessionSidebarLayout();
    this.navRowContent = this.buildNavRowContent();
    this.attachNavRowContentToInputFooter();

    let tabStatePersistence = this.tabStatePersistence;
    if (!previousLifecycleWasClosing || !tabStatePersistence) {
      if (!previousLifecycleWasClosing) {
        tabStatePersistence?.dispose();
      }
      tabStatePersistence = new TabStatePersistenceCoordinator(
        async () => {
          this.plugin.app.workspace.requestSaveLayout();
          const save = this.plugin.app.workspace.requestSaveLayout.run();
          if (save) await save;
        },
      );
    }
    this.tabStatePersistence = tabStatePersistence;
    try {
      if (shutdownSnapshotPromise) {
        await shutdownSnapshotPromise;
      }
      await tabStatePersistence.flush();
    } catch {
      // Persistence failures are reported at the storage boundary; reopening must continue.
    }
    if (
      !this.isViewLifecycleCurrent(lifecycleRevision)
      || this.tabStatePersistence !== tabStatePersistence
    ) return;

    const isTabWorkspaceInitialized = (): boolean => (
      this.initializedTabWorkspaceLifecycleRevision === lifecycleRevision
    );
    const refreshActiveTabPresentationIfInitialized = (): void => {
      if (!isTabWorkspaceInitialized()) return;
      this.updateTabBar();
      this.notifyConversationNavigationChanged();
      this.updateInputLocation();
      this.syncProviderBrandColor();
    };
    const tabManager = new TabManager(
      this.plugin,
      this.tabContentEl,
      this,
      {
        shouldForkToNewTab: () => this.isWideSessionLayout,
        onTabCreated: () => {
          refreshActiveTabPresentationIfInitialized();
          this.persistTabWorkspaceState(tabManager, tabStatePersistence);
        },
        onActiveTabChanged: () => {
          refreshActiveTabPresentationIfInitialized();
        },
        onActiveTabCommitted: () => {
          this.persistTabWorkspaceState(tabManager, tabStatePersistence);
        },
        onTabSwitched: refreshActiveTabPresentationIfInitialized,
        onTabClosed: () => {
          if (isTabWorkspaceInitialized()) {
            this.updateTabBar();
            this.notifyConversationNavigationChanged();
            this.updateInputLocation();
          }
          this.persistTabWorkspaceState(tabManager, tabStatePersistence);
        },
        onTabStreamingChanged: () => {
          if (isTabWorkspaceInitialized()) {
            this.updateTabBar();
            this.notifyConversationNavigationChanged();
          }
        },
        onTabRewindingChanged: () => {
          if (isTabWorkspaceInitialized()) this.updateTabBar();
        },
        onTabTitleChanged: () => {
          if (isTabWorkspaceInitialized()) this.updateTabBar();
        },
        onTabWorkChanged: () => {
          if (isTabWorkspaceInitialized()) {
            this.updateTabBar();
            this.notifyConversationNavigationChanged();
          }
        },
        onTabAttentionChanged: () => {
          if (isTabWorkspaceInitialized()) {
            this.updateTabBar();
            this.notifyConversationNavigationChanged();
          }
        },
        onTabConversationChanged: () => {
          if (
            this.tabManager === tabManager
            && this.isViewLifecycleCurrent(lifecycleRevision)
            && isTabWorkspaceInitialized()
          ) {
            this.updateTabBar();
            this.notifyConversationNavigationChanged();
            this.syncProviderBrandColor();
          }
          this.persistTabWorkspaceState(tabManager, tabStatePersistence);
        },
        onTabDraftChanged: () => {
          this.persistTabWorkspaceState(tabManager, tabStatePersistence);
        },
        onTabProviderChanged: () => {
          if (isTabWorkspaceInitialized()) {
            this.updateTabBar();
            this.syncProviderBrandColor();
          }
        },
      }
    );
    this.tabManager = tabManager;
    this.mentionCacheCoordinator = new MentionCacheCoordinator(
      () => tabManager.getAllTabs().map(tab => ({
        fileContextManager: tab.ui.fileContextManager,
      })),
    );

    this.wireEventHandlers();
    const reopeningState = previousLifecycleWasClosing
      ? this.finalizedTabWorkspaceState
      : null;
    if (reopeningState) {
      await this.initializeTabWorkspace(lifecycleRevision, reopeningState);
      return;
    }

    const stateDelivery = this.tabWorkspaceStateDelivery;
    if (!stateDelivery) return;
    if (stateDelivery.declarationsReady) {
      await this.initializeTabWorkspace(lifecycleRevision);
      return;
    }
    void stateDelivery.waitUntilDeclarationsReady
      .then(() => this.initializeTabWorkspace(lifecycleRevision))
      .catch(() => undefined);
  }

  /** Fork (ari): dane paska stanu z aktywnej karty; null = brak rozmowy, pasek schowany. */
  private getStatusStripSource() {
    const tab = this.tabManager?.getActiveTab();
    const conversationId = tab?.conversationId;
    if (!tab || !conversationId) return null;
    const meta = this.plugin.getConversationList().find(item => item.id === conversationId);
    return {
      title: meta?.title || 'Nowa rozmowa',
      usage: tab.state?.usage ?? null,
      messages: tab.state?.messages ?? [],
      backgroundWork: tab.executionCoordinator?.backgroundWork ?? null,
    };
  }

  private openStripFile(path: string): void {
    const normalized = path.replace(/\\/g, '/');
    const adapter = this.app.vault.adapter as { getBasePath?: () => string };
    const base = adapter.getBasePath?.().replace(/\\/g, '/');
    const relative = base && normalized.toLowerCase().startsWith(`${base.toLowerCase()}/`)
      ? normalized.slice(base.length + 1)
      : null;
    if (!relative) {
      new Notice(`Plik poza vaultem: ${path}`);
      return;
    }
    void this.app.workspace.openLinkText(relative, '', 'tab');
  }

  async onClose() {
    this.viewShutdownStarted = true;
    this.statusStrip?.destroy();
    this.statusStrip = null;
    this.findBar?.destroy();
    this.findBar = null;
    const lifecycleRevision = (this.viewLifecycleRevision ?? 0) + 1;
    this.viewLifecycleRevision = lifecycleRevision;
    const tabManager = this.tabManager;
    const mentionCacheCoordinator = this.mentionCacheCoordinator;
    const tabBar = this.tabBar;
    const scope = this.scope;
    const tabStatePersistence = this.tabStatePersistence;
    tabManager?.beginShutdown();
    this.sessionLayoutRequestRevision += 1;
    this.clearSessionSearchDismissHandlers();
    this.cancelHistoryRendering();
    this.cancelSessionSidebarRendering();
    this.disconnectSessionSidebarLayoutObserver();
    this.stopSessionSidebarResize();
    if (this.pendingTabBarUpdate !== null) {
      cancelScheduledAnimationFrame(this.pendingTabBarUpdate);
      this.pendingTabBarUpdate = null;
    }

    for (const ref of this.eventRefs) {
      this.plugin.app.vault.offref(ref);
    }
    this.eventRefs = [];
    this.restoreActiveInputToTabContent();

    const shutdownSnapshotPromise = this.ensureShutdownSnapshot(
      tabManager,
      tabStatePersistence,
      tabBar,
    );
    try {
      await shutdownSnapshotPromise;
      const ownsCloseLifecycle = this.viewShutdownStarted === true
        && this.viewLifecycleRevision === lifecycleRevision;
      if (ownsCloseLifecycle) {
        tabStatePersistence?.dispose();
        if (this.tabStatePersistence === tabStatePersistence) {
          this.tabStatePersistence = null;
        }
      }
      if (this.tabManager === tabManager) this.tabManager = null;
      try {
        await tabManager?.destroy();
      } finally {
        if (this.tabManager === tabManager) this.tabManager = null;
        if (this.mentionCacheCoordinator === mentionCacheCoordinator) {
          this.mentionCacheCoordinator = null;
        }
        tabBar?.destroy();
        if (this.tabBar === tabBar) this.tabBar = null;
        if (this.scope === scope) this.scope = null;
      }
    } finally {
      if (this.shutdownSnapshotPromise === shutdownSnapshotPromise) {
        this.shutdownSnapshotPromise = null;
      }
    }
  }

  async prepareForPluginUnload(): Promise<void> {
    const tabManager = this.tabManager;
    tabManager?.beginShutdown();
    await this.ensureShutdownSnapshot(tabManager, this.tabStatePersistence);
  }

  private ensureShutdownSnapshot(
    tabManager: TabManager | null,
    tabStatePersistence: TabStatePersistenceCoordinator | null,
    tabBar: Pick<TabBar, 'getExpandedTitleTabIds'> | null = this.tabBar,
  ): Promise<void> {
    if (this.shutdownSnapshotPromise) return this.shutdownSnapshotPromise;
    const shutdownSnapshotPromise = this.captureShutdownSnapshot(
      tabManager,
      tabStatePersistence,
      tabBar,
    );
    this.shutdownSnapshotPromise = shutdownSnapshotPromise;
    return shutdownSnapshotPromise;
  }

  private async captureShutdownSnapshot(
    tabManager: TabManager | null,
    tabStatePersistence: TabStatePersistenceCoordinator | null,
    tabBar: Pick<TabBar, 'getExpandedTitleTabIds'> | null = this.tabBar,
  ): Promise<void> {
    try {
      await tabManager?.drainForShutdownSnapshot();
    } catch {
      // Teardown reports drain failures; identity persistence must still be attempted.
    }
    try {
      await this.flushTabWorkspaceState(tabManager, tabStatePersistence);
    } catch {
      // The storage boundary reports persistence failures. Teardown must still complete.
    } finally {
      this.finalizedTabWorkspaceState = this.pendingTabWorkspaceState
        ?? this.captureTabWorkspaceState(tabManager, tabBar);
      tabManager?.sealShutdownSnapshot();
    }
  }

  // ============================================
  // UI Building
  // ============================================

  private buildViewLayout(): void {
    if (!this.viewContainerEl) return;

    this.chatPanelEl = this.viewContainerEl.createDiv({ cls: 'claudian-chat-panel' });
    this.findBar = new ConversationFindBar(
      this.chatPanelEl,
      () => this.tabManager?.getActiveTab()?.dom.messagesEl ?? null,
    );
    this.tabContentEl = this.chatPanelEl.createDiv({ cls: 'claudian-tab-content-container' });
    this.buildInputFooter();

    this.sessionSidebarResizerEl = this.viewContainerEl.createDiv({
      cls: 'claudian-session-resizer',
    });
    this.sessionSidebarResizerEl.setAttribute('role', 'separator');
    this.sessionSidebarResizerEl.setAttribute('aria-label', 'Resize conversation sessions');
    this.sessionSidebarResizerEl.setAttribute('aria-orientation', 'vertical');
    this.sessionSidebarResizerEl.setAttribute('tabindex', '0');
    this.sessionSidebarResizerEl.addEventListener('pointerdown', (event) => {
      this.startSessionSidebarResize(event);
    });
    this.sessionSidebarResizerEl.addEventListener('keydown', (event) => {
      this.handleSessionSidebarResizeKeydown(event);
    });

    this.sessionSidebarEl = this.viewContainerEl.createDiv({ cls: 'claudian-session-sidebar' });
    this.sidebarSurfaceTrackEl = this.sessionSidebarEl.createDiv({
      cls: 'claudian-sidebar-surface-track',
    });
    this.sessionSurfaceEl = this.sidebarSurfaceTrackEl.createDiv({
      cls: 'claudian-session-surface',
    });
    // Fork (ari): pasek żyje w powierzchni sesji; po każdym przerysowaniu wraca na górę.
    this.statusStrip?.destroy();
    this.statusStrip = new ConversationStatusStrip(
      this.sessionSurfaceEl,
      () => this.getStatusStripSource(),
      path => this.openStripFile(path),
    );
    this.ariNavEl?.remove();
    const nav = this.sessionSurfaceEl.createDiv({ cls: 'claudian-ari-tabs' });
    nav.createDiv({ cls: 'claudian-ari-tab is-active', text: 'Sessions' });
    // New / Search / Archive jako ikony (wypełnia buildSessionHeaderActions).
    this.ariTabActionsEl = nav.createDiv({ cls: 'claudian-ari-tab-actions' });
    this.ariNavEl = nav;
  }

  /** Lista sesji przerysowuje powierzchnię — rząd z ikonami i pasek stanu wracają na górę. */
  private attachAriSidebarChrome(surface: HTMLElement): void {
    this.statusStrip?.attachTo(surface);
    if (this.ariNavEl) surface.insertBefore(this.ariNavEl, surface.firstChild);
    this.applyAriSectionCollapse(surface);
  }

  private get ariCollapsedSections(): Set<string> {
    if (!this.ariCollapsedSectionsCache) {
      const stored: unknown = this.plugin?.app?.loadLocalStorage?.(ARI_COLLAPSED_SECTIONS_KEY);
      this.ariCollapsedSectionsCache = new Set(
        Array.isArray(stored) ? stored.filter((key): key is string => typeof key === 'string') : [],
      );
    }
    return this.ariCollapsedSectionsCache;
  }

  /** Fork (ari): Pinned i Projekty zwijane kliknięciem w nagłówek; stan przeżywa przerysowanie. */
  private applyAriSectionCollapse(surface: HTMLElement): void {
    const sections: Array<[string, string]> = [
      ['pinned', '.claudian-history-section--pinned'],
      ['projects', '.claudian-ari-projects'],
    ];
    for (const [key, selector] of sections) {
      const section = surface.querySelector<HTMLElement>(selector);
      const header = section?.querySelector<HTMLElement>(':scope > .claudian-history-header');
      if (!section || !header) continue;
      section.addClass('claudian-ari-collapsible');
      section.toggleClass('is-collapsed', this.ariCollapsedSections.has(key));
      header.addEventListener('click', (event) => {
        if ((event.target as HTMLElement | null)?.closest('.claudian-session-header-actions')) return;
        const collapsed = !this.ariCollapsedSections.has(key);
        if (collapsed) this.ariCollapsedSections.add(key);
        else this.ariCollapsedSections.delete(key);
        section.toggleClass('is-collapsed', collapsed);
        this.plugin?.app?.saveLocalStorage?.(ARI_COLLAPSED_SECTIONS_KEY, [...this.ariCollapsedSections]);
      });
    }
  }

  /**
   * Builds the active tab nav row content.
   * The wrapper is moved to the active tab's nav row on tab switches.
   */
  private buildNavRowContent(): HTMLElement {
    const wrapper = this.containerEl.createDiv({ cls: 'claudian-input-nav-content' });

    this.tabBarContainerEl = wrapper.createDiv({ cls: 'claudian-tab-bar-container' });
    this.tabBar = new TabBar(this.tabBarContainerEl, {
      onTabClick: (tabId) => this.handleTabClick(tabId),
      onTabClose: (tabId) => {
        void this.handleTabClose(tabId);
      },
      onNewTab: () => this.requestNewTab(),
      onTitleExpansionChanged: () => this.persistTabWorkspaceState(),
    });

    const navActionsEl = wrapper.createDiv({ cls: 'claudian-input-nav-actions' });

    this.newTabButtonEl = navActionsEl.createEl('button', {
      cls: 'claudian-input-nav-btn claudian-new-tab-btn',
      attr: { type: 'button' },
    });
    setIcon(this.newTabButtonEl, 'square-plus');
    this.newTabButtonEl.setAttribute('aria-label', 'New tab');
    this.newTabButtonEl.addEventListener('click', () => this.requestNewTab());

    const newBtn = navActionsEl.createEl('button', {
      cls: 'claudian-input-nav-btn claudian-new-conversation-btn',
      attr: { type: 'button' },
    });
    setIcon(newBtn, 'square-pen');
    newBtn.setAttribute('aria-label', 'New conversation');
    newBtn.addEventListener('click', () => this.requestNewConversation());

    // History dropdown
    const historyContainer = navActionsEl.createDiv({
      cls: 'claudian-history-container claudian-nav-dropup-container',
    });
    const historyBtn = historyContainer.createEl('button', {
      cls: 'claudian-input-nav-btn',
      attr: { type: 'button' },
    });
    setIcon(historyBtn, 'history');
    historyBtn.setAttribute('aria-label', 'Chat history');

    this.historyDropdown = historyContainer.createDiv({
      cls: 'claudian-history-menu claudian-nav-dropup-menu',
    });

    historyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleHistoryDropdown();
    });

    return wrapper;
  }

  private requestNewTab(): void {
    void this.createNewTab().catch(() => new Notice('Failed to create tab'));
  }

  private requestNewConversation(): void {
    void (async () => {
      await this.tabManager?.createNewConversation();
      this.updateHistoryDropdown();
    })().catch(() => new Notice('Failed to create conversation'));
  }

  private requestDualNew(): void {
    void this.activateOrCreateDraftTab()
      .catch(() => new Notice('Failed to start a new conversation'));
  }

  private async activateOrCreateDraftTab(): Promise<void> {
    // A reused draft drops its project: only the project row's + starts a project session (R9).
    const activeTab = this.tabManager?.getActiveTab();
    if (activeTab?.conversationId === null) {
      activeTab.state.draftProjectId = null;
      activeTab.dom.inputEl.focus();
      return;
    }

    const draftTab = this.findMostRecentUnboundTab();
    if (draftTab) {
      draftTab.state.draftProjectId = null;
      await this.tabManager?.switchToTab(draftTab.id);
      draftTab.dom.inputEl.focus();
      return;
    }

    await this.createNewTab();
  }

  async handleNewConversationCommand(): Promise<boolean> {
    if (!this.isWideSessionLayout) return false;
    await this.activateOrCreateDraftTab();
    return true;
  }

  async handleNewSessionPlan(
    planContent: string,
    isSourceLive: () => boolean = () => true,
  ): Promise<boolean> {
    if (!this.isWideSessionLayout) return false;
    if (!isSourceLive()) return true;

    const targetTab = await this.createNewTab();
    if (!targetTab) {
      throw new Error('New conversation input is unavailable');
    }
    if (!isSourceLive()) {
      if (
        targetTab.conversationId === null
        && targetTab.session.userOwnershipRevision === 0
      ) {
        await this.tabManager?.discardTab(targetTab.id);
      }
      return true;
    }
    const inputController = targetTab.controllers.inputController;
    if (!inputController) {
      throw new Error('New conversation input is unavailable');
    }
    void inputController.sendMessage({ content: planContent }).catch(() => {
      new Notice('Failed to start the approved plan in a new conversation');
    });
    return true;
  }

  isDualPaneMode(): boolean {
    return this.isWideSessionLayout;
  }

  refreshDualPaneLayout(): void {
    if (!this.viewContainerEl) return;
    this.updateSessionSidebarLayout(this.viewContainerEl.getBoundingClientRect().width);
  }

  private findMostRecentUnboundTab(): AssembledTabRuntime | null {
    const tabs = this.tabManager?.getAllTabs() ?? [];
    for (let index = tabs.length - 1; index >= 0; index -= 1) {
      if (tabs[index].conversationId === null) {
        return tabs[index];
      }
    }
    return null;
  }

  private buildInputFooter(): void {
    if (!this.chatPanelEl) return;

    this.inputFooterEl = this.chatPanelEl.createDiv({ cls: 'claudian-input-footer' });
    this.inputNavRowHostEl = this.inputFooterEl.createDiv({
      cls: 'claudian-input-nav-row claudian-view-input-nav-row',
    });
    this.activeInputSlotEl = this.inputFooterEl.createDiv({ cls: 'claudian-active-input-slot' });
  }

  private attachNavRowContentToInputFooter(): void {
    if (!this.inputNavRowHostEl || !this.navRowContent) return;

    this.tabBar?.captureScrollPosition();
    this.inputNavRowHostEl.appendChild(this.navRowContent);
    this.tabBar?.restoreScrollPosition();
  }

  private updateInputLocation(): void {
    const activeTab = this.tabManager?.getActiveTab();
    if (!this.activeInputSlotEl) return;

    if (!activeTab) {
      this.activeInputSlotEl.empty();
      this.activeInputTabId = null;
      return;
    }

    if (this.activeInputTabId && this.activeInputTabId !== activeTab.id) {
      const previousTab = this.tabManager?.getTab(this.activeInputTabId);
      if (previousTab) {
        previousTab.dom.contentEl.appendChild(previousTab.dom.inputComposerEl);
      }
    }

    if (this.activeInputTabId === activeTab.id) {
      if (activeTab.dom.inputComposerEl.parentElement !== this.activeInputSlotEl) {
        this.activeInputSlotEl.appendChild(activeTab.dom.inputComposerEl);
      }
      return;
    }

    this.activeInputSlotEl.empty();
    this.activeInputSlotEl.appendChild(activeTab.dom.inputComposerEl);
    this.activeInputTabId = activeTab.id;
  }

  private restoreActiveInputToTabContent(): void {
    if (!this.activeInputTabId) return;

    const activeInputTab = this.tabManager?.getTab(this.activeInputTabId);
    if (activeInputTab) {
      activeInputTab.dom.contentEl.appendChild(activeInputTab.dom.inputComposerEl);
    }
    this.activeInputSlotEl?.empty();
    this.activeInputTabId = null;
  }

  /** Refreshes tab controls after settings that affect tab availability change. */
  refreshTabControls(): void {
    this.updateTabBarVisibility();
  }

  // ============================================
  // Tab Management
  // ============================================

  private handleTabClick(tabId: TabId): void {
    const switched = this.tabManager?.switchToTab(tabId);
    if (switched) {
      void switched.catch(() => new Notice('Failed to switch tab'));
    }
  }

  private async handleTabClose(tabId: TabId): Promise<void> {
    try {
      const tab = this.tabManager?.getTab(tabId);
      // If streaming, treat close like user interrupt (force close cancels the stream)
      const force = tab?.state.isStreaming ?? false;
      await this.tabManager?.closeTab(tabId, force);
      this.updateTabBarVisibility();
    } catch {
      new Notice('Failed to close tab');
    }
  }

  /**
   * „Ari, nowy temat: …" z telefonu otwiera nową kartę (nowa sesja) i wysyła resztę tam;
   * każda inna wiadomość idzie do aktywnej karty. Gdy nowej karty nie da się otworzyć
   * (limit kart), wiadomość nie ginie — idzie do aktywnej z adnotacją.
   */
  private async wyslijZTelefonu(): Promise<void> {
    if (!this.tabManager?.getActiveTab()) return;
    // Ustawienia czytane przy każdym odczycie: wyłączenie mostu albo nowy folder działa od razu.
    const tresc = odbierzWiadomosc(this.plugin.settings);
    if (!tresc) return;

    const nowyTemat = /^\s*nowy\s+temat(?![\p{L}])[\s,.:;!?-]*/iu;
    let tab = this.tabManager.getActiveTab();
    let reszta = tresc;
    if (nowyTemat.test(tresc)) {
      reszta = tresc.replace(nowyTemat, '').trim();
      const nowa = await this.createNewTab();
      if (nowa) {
        tab = nowa;
      } else {
        reszta = `(nie udało się otworzyć nowej karty) ${reszta}`;
      }
    }
    if (tab && reszta) {
      // Tylko gdy bot wbudowany dziala (tryb zewnetrzny: instrukcje daje wlasny program/hook).
      const dopisek = this.plugin.telegramBridge.klient.dziala ? dopiskGlosowki(this.plugin.settings) : null;
      const content = `[Telegram] ${reszta}`;
      // Dymek pokazuje sama wiadomosc; instrukcja glosowki jedzie tylko do modelu.
      await tab.controllers.inputController.sendMessage(dopisek
        ? { content, turnRequestOverride: { text: `${content}\n\n${dopisek}` } }
        : { content });
    }
  }

  /**
   * Przelaczenie „w domu / poza domem" (toolbar, bot, dowolny program) → wiadomosc do aktywnej
   * karty i do kart, ktore pracuja: tura w toku albo agenci w tle.
   */
  private async powiadomOZmianieTrybu(): Promise<void> {
    if (!this.tabManager || !this.plugin.telegramBridge.klient.dziala) return;
    const teraz = jestPozaDomem(this.plugin.settings);
    const tekst = komunikatZmianyTrybu(this.ostatniTrybPozaDomem, teraz, this.plugin.settings);
    this.ostatniTrybPozaDomem = teraz;
    if (!tekst) return;
    const content = teraz ? '[Tryb poza domem]' : '[Tryb domowy]';
    const aktywna = this.tabManager.getActiveTab();
    for (const tab of this.tabManager.getAllTabs()) {
      // Aktywna karta zawsze: zmiana trybu nie restartuje procesu, wiec ciepla bezczynna
      // karta nie dostalaby nowej sekcji promptu (19.11).
      const pracuje = tab.state.isStreaming || tab.services.subagentManager.hasActiveAsyncSubagents();
      if (tab !== aktywna && !pracuje) continue;
      await tab.controllers.inputController.sendMessage({ content, turnRequestOverride: { text: tekst } });
    }
  }

  async createNewTab(): Promise<AssembledTabRuntime | null> {
    const tab = await this.tabManager?.createTab();
    if (!tab) return null;
    this.updateTabBarVisibility();
    tab.dom.inputEl.focus();
    return tab;
  }

  private updateTabBar(): void {
    if (!this.tabManager || !this.tabBar) return;

    // Debounce tab bar updates using requestAnimationFrame
    if (this.pendingTabBarUpdate !== null) {
      cancelScheduledAnimationFrame(this.pendingTabBarUpdate);
    }

    this.pendingTabBarUpdate = scheduleAnimationFrame(() => {
      this.pendingTabBarUpdate = null;
      if (!this.tabManager || !this.tabBar) return;

      const items = this.tabManager.getTabBarItems();
      this.tabBar.update(items);
      this.updateTabBarVisibility();
    }, this.containerEl.ownerDocument.defaultView ?? null);
  }

  private updateTabBarVisibility(): void {
    if (!this.tabBarContainerEl || !this.tabManager) return;

    const tabCount = this.tabManager.getTabCount();
    const showTabBar = tabCount >= 2;

    this.tabBarContainerEl.toggleClass('claudian-hidden', !showTabBar);

    this.updateNewTabButtonVisibility();
  }

  private updateNewTabButtonVisibility(): void {
    if (!this.tabManager) return;

    const canCreateTab = this.tabManager.canCreateTab();
    this.setNewButtonAvailability(this.newTabButtonEl, canCreateTab);
    this.setNewButtonAvailability(
      this.sessionNewButtonEl,
      canCreateTab || this.findMostRecentUnboundTab() !== null,
    );
  }

  private setNewButtonAvailability(button: HTMLElement | null, isAvailable: boolean): void {
    if (!button) return;

    button.toggleClass('claudian-hidden', !isAvailable);
    if (isAvailable) {
      button.removeAttribute('aria-disabled');
      button.removeAttribute('aria-hidden');
      return;
    }

    button.setAttribute('aria-disabled', 'true');
    button.setAttribute('aria-hidden', 'true');
  }

  /** Sets `data-provider` on the root container so CSS brand color follows the active provider. */
  private syncProviderBrandColor(): void {
    if (!this.viewContainerEl) return;
    const activeTab = this.tabManager?.getActiveTab();
    const providerId = activeTab ? getTabProviderId(activeTab, this.plugin) : DEFAULT_CHAT_PROVIDER_ID;
    this.viewContainerEl.dataset.provider = providerId;
  }

  // ============================================
  // History Dropdown
  // ============================================

  private toggleHistoryDropdown(): void {
    if (!this.historyDropdown) return;

    const isVisible = this.historyDropdown.hasClass('visible');
    if (isVisible) {
      this.historyDropdown.removeClass('visible');
      this.cancelHistoryRendering();
    } else {
      this.historyDropdown.addClass('visible');
      this.renderHistoryDropdown();
    }
  }

  private historyDropdownDirty = true;
  private sessionSidebarDirty = true;
  private historySurfaceRendered = false;

  private updateHistoryDropdown(): void {
    this.historyDropdownDirty = true;
    this.sessionSidebarDirty = true;
    if (this.historyDropdown?.hasClass('visible')) {
      this.renderHistoryDropdown();
    }
    if (this.isWideSessionLayout) this.renderSessionSidebar();
  }

  private renderHistoryDropdown(): void {
    if (!this.historyDropdown || !this.historyDropdownDirty) return;

    this.cancelHistoryRendering();
    const abortController = new AbortController();
    this.historyRenderAbortController = abortController;

    const span = this.historySurfaceRendered ? null : StartupProfiler.start('history-list-render');
    this.historySurfaceRendered = true;

    try {
      this.renderHistorySurface(this.historyDropdown, abortController.signal);
      this.historyDropdownDirty = false;
    } finally {
      if (span) {
        StartupProfiler.finish(span);
      }
    }
  }

  private renderSessionSidebar(): void {
    const sessionSurfaceEl = this.sessionSurfaceEl ?? this.sessionSidebarEl;
    if (!sessionSurfaceEl || !this.sessionSidebarDirty || !this.isWideSessionLayout) return;
    if (this.isSessionSearchComposing) return;

    const previousSearchInput = this.sessionSearchInputEl;
    const shouldRestoreSearchFocus = previousSearchInput?.ownerDocument.activeElement
      === previousSearchInput;

    this.cancelSessionSidebarRendering();
    const abortController = new AbortController();
    this.sessionSidebarRenderAbortController = abortController;

    const span = this.historySurfaceRendered ? null : StartupProfiler.start('history-list-render');
    this.historySurfaceRendered = true;

    try {
      this.sessionNewButtonEl = null;
      this.sessionSearchFieldEl = null;
      this.sessionSearchInputEl = null;
      this.sessionGroupToggleButtonEl = null;
      this.renderHistorySurface(sessionSurfaceEl, abortController.signal, 'sessions');
      this.buildSessionHeaderActions(sessionSurfaceEl);
      this.attachAriSidebarChrome(sessionSurfaceEl);
      if (shouldRestoreSearchFocus) {
        this.focusSessionSearchInput();
      }
      this.sessionSidebarDirty = false;
    } finally {
      if (span) {
        StartupProfiler.finish(span);
      }
    }
  }

  private renderHistorySurface(
    container: HTMLElement,
    signal: AbortSignal,
    navigationMode: 'history' | 'sessions' = 'history',
  ): void {
    const activeTab = this.tabManager?.getActiveTab();
    const conversationController = activeTab?.controllers.conversationController;
    if (!conversationController) {
      container.empty();
      return;
    }

    const isArchiveView = this.isArchiveSessionView;
    conversationController.renderHistoryDropdown(container, {
      onSelectConversation: (id) => navigationMode === 'sessions'
        ? this.openSessionConversation(id)
        : this.openHistoryConversation(id),
      ...(navigationMode === 'history' && !isArchiveView
        ? {
            onOpenConversationInNewTab: (id: string, activate?: boolean) =>
              this.openHistoryConversationInNewTab(id, activate),
          }
        : {}),
      getConversationStatus: (id) => this.getHistoryConversationStatus(id),
      onRerender: () => this.updateHistoryDropdown(),
      showOpenStateLabels: navigationMode === 'history',
      showOpenStateActions: navigationMode === 'history' && !isArchiveView,
      preserveListState: true,
      showInlinePinAction: navigationMode === 'sessions',
      onRequestInlineRename: ({ beginRename, conversationId }) => {
        if (navigationMode === 'sessions' && this.isSessionSearchActive) {
          this.closeSessionSearch();
        }
        const restoreAndRename = () => {
          if (
            navigationMode === 'history'
            && (signal.aborted || this.historyDropdown !== container)
          ) return;
          const isTarget = (item: HTMLElement): boolean => (
            item.getAttribute('data-conversation-id') === conversationId
          );
          // Fork (ari): przypięta sesja jest pigułką, nie wierszem listy.
          const targetItem = Array.from(
            container.querySelectorAll<HTMLElement>('.claudian-history-item'),
          ).find(isTarget) ?? Array.from(
            container.querySelectorAll<HTMLElement>('.claudian-ari-chip--session'),
          ).find(isTarget);
          if (!targetItem) return;

          if (navigationMode === 'history') {
            container.addClass('visible');
          }
          beginRename(targetItem);
        };
        scheduleAnimationFrame(
          restoreAndRename,
          container.ownerDocument.defaultView,
        );
      },
      sessionScope: isArchiveView ? 'archived' : 'active',
      sessionActionMode: isArchiveView ? 'archived' : 'active',
      historyHeaderLabel: isArchiveView ? 'Archived' : 'Sessions',
      allowConversationSelection: !isArchiveView,
      onSetConversationPinned: (id: string, isPinned: boolean) => (
        this.setConversationPinned(id, isPinned)
      ),
      onSetConversationArchived: (id: string, isArchived: boolean) => (
        this.setConversationArchived(id, isArchived)
      ),
      onAssignConversationToDevice: async (id: string) => {
        await this.plugin.assignConversationToCurrentDevice(id);
      },
      ...(navigationMode === 'history'
        ? {
            onBeforeRestoreListState: (target: HTMLElement) => (
              this.buildHistoryArchiveNavigation(target)
            ),
          }
        : {}),
      ...(navigationMode === 'sessions'
        ? {
            organization: this.getSessionManagerOrganization(),
            sort: this.getSessionManagerSort(),
            language: getObsidianLanguage(this.plugin.settings.locale),
            contentExists: (contentPath: string) => this.contentExists(contentPath),
            contentIsNote: (contentPath: string) => this.contentIsNote(contentPath),
            searchQuery: this.isSessionSearchActive ? this.sessionSearchQuery : undefined,
            showMetadataPopover: true,
            showOpenStateActions: false,
            showAttentionState: !isArchiveView,
            showPinnedSection: !isArchiveView,
            pinnedLinkedContentPaths: new Set(
              this.plugin.settings.pinnedLinkedContentPaths ?? [],
            ),
            showArchivedSection: isArchiveView,
            collapsedGroupKeys: this.getDisplayedCollapsedSessionGroupKeys(),
            onGroupCollapseChange: (groupKey: string, collapsed: boolean) => {
              const collapsedGroupKeys = this.getDisplayedCollapsedSessionGroupKeys();
              if (collapsed) {
                collapsedGroupKeys.add(groupKey);
              } else {
                collapsedGroupKeys.delete(groupKey);
              }
              this.updateSessionGroupToggleButton();
            },
            onGroupKeysChange: (groupKeys: readonly string[]) => {
              this.sessionGroupKeys = new Set(groupKeys);
            },
            onSetLinkedContentPinned: (contentPath: string, isPinned: boolean) => (
              this.setLinkedContentPinned(contentPath, isPinned)
            ),
            onSetConversationsArchived: (ids: readonly string[]) => (
              this.archiveConversations(ids)
            ),
            onStartLinkedContentConversation: (contentPath: string) => (
              this.startLinkedContentConversation(contentPath)
            ),
            ...(!isArchiveView
              ? {
                  projects: this.plugin.getProjects(),
                  projectActions: this.getProjectActions(),
                }
              : {}),
            getProviderIcon: (conversation: ConversationMeta) => {
              try {
                return ProviderRegistry
                  .getChatUIConfig(conversation.providerId)
                  .getProviderIcon?.();
              } catch {
                return undefined;
              }
            },
            getModelLabel: (conversation: ConversationMeta) => (
              this.getConversationModelLabel(conversation)
            ),
          }
        : {}),
      signal,
    });
  }

  private buildSessionHeaderActions(container: HTMLElement): void {
    const header = container.querySelector<HTMLElement>('.claudian-session-list-header');
    const list = container.querySelector<HTMLElement>('.claudian-history-list');
    if (!header || !list) return;

    const newControl = container.createDiv({ cls: 'claudian-session-new-control' });
    newControl.setAttribute('role', 'button');
    newControl.setAttribute('tabindex', '0');
    newControl.setAttribute('aria-label', 'New');
    const newIcon = newControl.createSpan({ cls: 'claudian-session-new-icon' });
    setIcon(newIcon, 'square-pen');
    newControl.createSpan({ cls: 'claudian-session-new-label', text: 'New' });
    newControl.addEventListener('click', () => this.requestSessionNew());
    newControl.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      this.requestSessionNew();
    });
    container.insertBefore(newControl, list);
    this.sessionNewButtonEl = newControl;

    if (this.isSessionSearchActive) {
      const searchField = container.createDiv({ cls: 'claudian-session-search-field' });
      const searchIcon = searchField.createSpan({ cls: 'claudian-session-nav-icon' });
      setIcon(searchIcon, 'search');
      const searchInput = searchField.createEl('input', {
        cls: 'claudian-session-search-input',
        attr: {
          type: 'search',
          autocomplete: 'off',
          placeholder: this.isArchiveSessionView
            ? 'Search archived sessions'
            : 'Search sessions',
          'aria-label': this.isArchiveSessionView
            ? 'Search archived sessions'
            : 'Search sessions',
        },
      });
      searchInput.value = this.sessionSearchQuery;
      let committedCompositionValue: string | null = null;
      searchInput.addEventListener('compositionstart', () => {
        this.isSessionSearchComposing = true;
        committedCompositionValue = null;
      });
      searchInput.addEventListener('compositionend', () => {
        this.isSessionSearchComposing = false;
        committedCompositionValue = searchInput.value;
        this.updateSessionSearchQuery(searchInput.value);
        queueMicrotask(() => {
          committedCompositionValue = null;
        });
      });
      searchInput.addEventListener('input', (event) => {
        if (
          this.isSessionSearchComposing
          || (event as InputEvent | undefined)?.isComposing
        ) return;
        if (committedCompositionValue === searchInput.value) {
          committedCompositionValue = null;
          return;
        }
        committedCompositionValue = null;
        this.updateSessionSearchQuery(searchInput.value);
      });
      searchInput.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        if (this.isSessionSearchComposing || event.isComposing) {
          event.stopPropagation();
          return;
        }
        event.preventDefault();
        this.closeSessionSearch();
      });
      container.insertBefore(searchField, list);
      this.sessionSearchFieldEl = searchField;
      this.sessionSearchInputEl = searchInput;
    } else {
      const searchControl = container.createDiv({ cls: 'claudian-session-search-control' });
      searchControl.setAttribute('role', 'button');
      searchControl.setAttribute('tabindex', '0');
      searchControl.setAttribute('aria-label', 'Search');
      const searchIcon = searchControl.createSpan({ cls: 'claudian-session-nav-icon' });
      setIcon(searchIcon, 'search');
      searchControl.createSpan({ cls: 'claudian-session-nav-label', text: 'Search' });
      const activateSearch = (): void => this.activateSessionSearch();
      searchControl.addEventListener('click', activateSearch);
      searchControl.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        activateSearch();
      });
      container.insertBefore(searchControl, list);
    }

    const archiveControl = container.createDiv({ cls: 'claudian-session-archive-control' });
    archiveControl.setAttribute('role', 'button');
    archiveControl.setAttribute('tabindex', '0');
    const archiveLabel = this.isArchiveSessionView ? 'Sessions' : 'Archive';
    archiveControl.setAttribute('aria-label', archiveLabel);
    const archiveIcon = archiveControl.createSpan({ cls: 'claudian-session-nav-icon' });
    setIcon(archiveIcon, this.isArchiveSessionView ? 'arrow-left' : 'archive');
    archiveControl.createSpan({
      cls: 'claudian-session-nav-label',
      text: archiveLabel,
    });
    const toggleArchiveView = (): void => {
      this.setArchiveSessionView(!this.isArchiveSessionView);
    };
    archiveControl.addEventListener('click', toggleArchiveView);
    archiveControl.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      toggleArchiveView();
    });
    container.insertBefore(archiveControl, list);

    // Fork (ari): New / Search / Archive jako ikony w rzędzie nad paskiem stanu — nie zjadają
    // trzech wierszy nad listą. Otwarte pole wyszukiwania zostaje nad listą.
    if (this.ariTabActionsEl) {
      this.ariTabActionsEl.empty();
      const searchControl = container.querySelector<HTMLElement>('.claudian-session-search-control');
      for (const control of [newControl, searchControl, archiveControl]) {
        if (!control) continue;
        control.setAttribute('title', control.getAttribute('aria-label') ?? '');
        this.ariTabActionsEl.appendChild(control);
      }
    }

    this.sessionGroupToggleButtonEl = null;
    const actions = header.createDiv({ cls: 'claudian-session-header-actions' });
    const sessionGroupKeys = this.getSessionGroupKeys();
    if (
      this.getSessionManagerOrganization() === 'linked-content'
      && sessionGroupKeys.size > 0
    ) {
      const collapsedGroupKeys = this.getDisplayedCollapsedSessionGroupKeys();
      const allCollapsed = [...sessionGroupKeys].every(groupKey => (
        collapsedGroupKeys.has(groupKey)
      ));
      this.sessionGroupToggleButtonEl = this.createSessionHeaderAction(
        actions,
        icon => renderSessionGroupToggleIcon(
          icon,
          allCollapsed ? 'expand' : 'collapse',
        ),
        allCollapsed ? 'Expand all groups' : 'Collapse all groups',
        () => this.toggleAllSessionGroups(),
      );
    }
    const optionsButton = this.createSessionHeaderAction(
      actions,
      'ellipsis',
      'Session options',
      (event) => this.showSessionOptionsMenu(optionsButton, event),
    );

    this.updateNewTabButtonVisibility();
  }

  private showSessions(): void {
    this.renderSessionSidebar();
  }

  private requestSessionNew(): void {
    if (this.isArchiveSessionView) {
      this.setArchiveSessionView(false);
    }
    this.requestDualNew();
  }

  private async startLinkedContentConversation(contentPath: string): Promise<void> {
    if (!this.tabManager) {
      throw new Error('Chat tabs are unavailable');
    }
    if (this.isArchiveSessionView) {
      this.setArchiveSessionView(false);
    }

    await this.tabManager.waitForTabSwitchIdle();
    if (!this.contentExists(contentPath)) {
      throw new Error('Linked content is no longer available');
    }
    const initialTabId = this.tabManager.getActiveTabId();
    const initialSwitchRevision = this.tabManager.getTabSwitchRequestRevision();

    const shouldActivate = this.tabManager.getActiveTabId() === initialTabId
      && this.tabManager.getTabSwitchRequestRevision() === initialSwitchRevision;
    const tab = await this.tabManager.createTab(null, undefined, {
      activate: shouldActivate,
      lifecycleState: 'provisional',
    });
    if (!tab) {
      throw new Error('Failed to create a provisional chat tab');
    }

    try {
      if (!this.contentExists(contentPath)) {
        throw new Error('Linked content is no longer available');
      }
      tab.ui.linkedContentController.selectExplicit(contentPath);
      this.updateTabBarVisibility();
      if (this.tabManager.getActiveTabId() === tab.id) {
        tab.dom.inputEl.focus();
      }
    } catch (error) {
      await this.tabManager.closeTab(tab.id).catch(() => false);
      throw error;
    }
  }

  private getProjectActions(): ProjectActions {
    return this.projectActions ??= new ProjectActions({
      host: this.plugin,
      isConversationRunning: id => this.getHistoryConversationStatus(id).isRunning,
      archiveConversations: ids => this.archiveConversations(ids),
      openDraft: () => this.openProjectDraftTab(),
      promptName: initialName => promptProjectName(this.app, initialName),
      pickProject: projects => pickProject(this.app, projects),
      confirm: message => confirm(this.app, message, t('common.delete')),
      notify: (message) => {
        new Notice(message);
      },
    });
  }

  /** Same flow as startLinkedContentConversation: a provisional draft tab, focused when active. */
  private async openProjectDraftTab(): Promise<AssembledTabRuntime | null> {
    if (!this.tabManager) {
      throw new Error('Chat tabs are unavailable');
    }
    if (this.isArchiveSessionView) {
      this.setArchiveSessionView(false);
    }
    await this.tabManager.waitForTabSwitchIdle();
    const tab = await this.tabManager.createTab(null, undefined, {
      activate: true,
      lifecycleState: 'provisional',
    });
    if (!tab) return null;
    this.updateTabBarVisibility();
    if (this.tabManager.getActiveTabId() === tab.id) {
      tab.dom.inputEl.focus();
    }
    return tab;
  }

  private handleWorkspaceFileOpen(file: TFile | null): void {
    this.tabManager?.getActiveTab()?.ui.linkedContentController
      .handleActiveFileChanged(file, true);
  }

  private handleLinkedContentMetadataChanged(file: TFile | null): void {
    this.tabManager?.getActiveTab()?.ui.linkedContentController
      .handleActiveFileMetadataChanged(file);
  }

  handleLinkedContentRenamed(
    oldPath: string,
    newPath: string,
    includeDescendants: boolean,
  ): void {
    for (const tab of this.tabManager?.getAllTabs() ?? []) {
      tab.ui.linkedContentController.handleRenamed(
        oldPath,
        newPath,
        includeDescendants,
      );
    }
  }

  handleLinkedContentDeleted(path: string, includeDescendants: boolean): void {
    for (const tab of this.tabManager?.getAllTabs() ?? []) {
      tab.ui.linkedContentController.handleDeleted(path, includeDescendants);
    }
  }

  handleLinkedContentCreated(path: string): void {
    for (const tab of this.tabManager?.getAllTabs() ?? []) {
      tab.ui.linkedContentController.handleCreated(path);
    }
  }

  private activateSessionSearch(): void {
    if (this.isSessionSearchActive) {
      this.focusSessionSearchInput();
      return;
    }

    this.sessionSearchRestoreState = this.captureSessionSearchScrollState();
    this.isSessionSearchActive = true;
    this.isSessionSearchComposing = false;
    this.sessionSearchQuery = '';
    this.searchCollapsedSessionGroupKeys = new Set<string>();
    this.sessionSidebarDirty = true;
    this.renderSessionSidebar();
    this.focusSessionSearchInput();
    this.scheduleSessionSearchDismissHandlers();
  }

  private updateSessionSearchQuery(query: string): void {
    const wasFiltering = this.isSessionSearchFiltering();
    this.sessionSearchQuery = query;
    this.sessionSidebarDirty = true;
    this.renderSessionSidebar();
    if (wasFiltering && !this.isSessionSearchFiltering()) {
      this.restoreSessionSearchScrollState();
    }
    this.focusSessionSearchInput();
  }

  private closeSessionSearch(): void {
    if (!this.isSessionSearchActive) return;

    this.clearSessionSearchDismissHandlers();
    this.isSessionSearchActive = false;
    this.isSessionSearchComposing = false;
    this.sessionSearchQuery = '';
    this.sessionSearchFieldEl = null;
    this.sessionSearchInputEl = null;
    this.searchCollapsedSessionGroupKeys = new Set<string>();
    this.sessionSidebarDirty = true;
    this.renderSessionSidebar();
    this.restoreSessionSearchScrollState();
    this.sessionSearchRestoreState = null;
  }

  private focusSessionSearchInput(): void {
    const input = this.sessionSearchInputEl;
    if (!input) return;
    input.focus();
    input.setSelectionRange?.(input.value.length, input.value.length);
  }

  private scheduleSessionSearchDismissHandlers(): void {
    queueMicrotask(() => {
      if (!this.isSessionSearchActive || !this.sessionSearchInputEl) return;

      this.clearSessionSearchDismissHandlers();
      const ownerDocument = this.sessionSearchInputEl.ownerDocument;
      const ownerWindow = ownerDocument.defaultView;
      let pointerDownOutsideSearch = false;
      const isOutsideSearch = (event: Event): boolean => {
        const searchField = this.sessionSearchFieldEl;
        const target = event.target;
        return !searchField || !target || !searchField.contains(target as Node);
      };
      const handlePointerDown = (event: Event): void => {
        pointerDownOutsideSearch = isOutsideSearch(event);
      };
      const handleFocusIn = (event: Event): void => {
        if (!pointerDownOutsideSearch && isOutsideSearch(event)) {
          this.closeSessionSearch();
        }
      };
      const handleClick = (event: Event): void => {
        const shouldDismiss = isOutsideSearch(event);
        pointerDownOutsideSearch = false;
        if (shouldDismiss) {
          queueMicrotask(() => this.closeSessionSearch());
        }
      };
      const handlePointerCancel = (): void => {
        pointerDownOutsideSearch = false;
      };
      const handleKeyDown = (): void => {
        pointerDownOutsideSearch = false;
      };
      const handleWindowBlur = (): void => this.closeSessionSearch();

      ownerDocument.addEventListener('pointerdown', handlePointerDown, true);
      ownerDocument.addEventListener('pointercancel', handlePointerCancel, true);
      ownerDocument.addEventListener('keydown', handleKeyDown, true);
      ownerDocument.addEventListener('focusin', handleFocusIn, true);
      ownerDocument.addEventListener('click', handleClick, true);
      ownerWindow?.addEventListener?.('blur', handleWindowBlur);
      this.sessionSearchDismissCleanup = () => {
        ownerDocument.removeEventListener('pointerdown', handlePointerDown, true);
        ownerDocument.removeEventListener('pointercancel', handlePointerCancel, true);
        ownerDocument.removeEventListener('keydown', handleKeyDown, true);
        ownerDocument.removeEventListener('focusin', handleFocusIn, true);
        ownerDocument.removeEventListener('click', handleClick, true);
        ownerWindow?.removeEventListener?.('blur', handleWindowBlur);
      };
    });
  }

  private clearSessionSearchDismissHandlers(): void {
    this.sessionSearchDismissCleanup?.();
    this.sessionSearchDismissCleanup = null;
  }

  private captureSessionSearchScrollState(): SessionSearchScrollState {
    const list = this.sessionSidebarEl?.querySelector<HTMLElement>('.claudian-history-list');
    const sessionList = list?.querySelector<HTMLElement>('.claudian-session-list-items') ?? list;
    const pinnedSection = list?.querySelector<HTMLElement>('.claudian-history-section--pinned');
    const pinnedList = pinnedSection?.querySelector<HTMLElement>(
      '.claudian-history-section-items',
    );
    return {
      pinnedScrollTop: pinnedList?.scrollTop ?? 0,
      sessionScrollTop: sessionList?.scrollTop ?? 0,
    };
  }

  private restoreSessionSearchScrollState(): void {
    const state = this.sessionSearchRestoreState;
    if (!state) return;

    const list = this.sessionSidebarEl?.querySelector<HTMLElement>('.claudian-history-list');
    const sessionList = list?.querySelector<HTMLElement>('.claudian-session-list-items') ?? list;
    const pinnedSection = list?.querySelector<HTMLElement>('.claudian-history-section--pinned');
    const pinnedList = pinnedSection?.querySelector<HTMLElement>(
      '.claudian-history-section-items',
    );
    if (sessionList) sessionList.scrollTop = state.sessionScrollTop;
    if (pinnedList) pinnedList.scrollTop = state.pinnedScrollTop;
  }

  private isSessionSearchFiltering(): boolean {
    return this.isSessionSearchActive && this.sessionSearchQuery.trim().length > 0;
  }

  private setArchiveSessionView(isArchiveSessionView: boolean): void {
    if (this.isArchiveSessionView === isArchiveSessionView) return;
    this.clearSessionSearchDismissHandlers();
    this.isSessionSearchActive = false;
    this.isSessionSearchComposing = false;
    this.sessionSearchQuery = '';
    this.sessionSearchFieldEl = null;
    this.sessionSearchInputEl = null;
    this.sessionSearchRestoreState = null;
    this.searchCollapsedSessionGroupKeys = new Set<string>();
    this.isArchiveSessionView = isArchiveSessionView;
    this.historyDropdownDirty = true;
    this.sessionSidebarDirty = true;
    if (this.isWideSessionLayout) {
      this.renderSessionSidebar();
    } else if (this.historyDropdown?.hasClass('visible')) {
      this.renderHistoryDropdown();
    }
  }

  private buildHistoryArchiveNavigation(container: HTMLElement): void {
    const list = container.querySelector<HTMLElement>('.claudian-history-list');
    if (!list) return;

    const label = this.isArchiveSessionView ? 'Sessions' : 'Archive';
    const control = list.createDiv({ cls: 'claudian-history-archive-control' });
    control.setAttribute('role', 'button');
    control.setAttribute('tabindex', '0');
    control.setAttribute('aria-label', label);
    const icon = control.createSpan({ cls: 'claudian-session-nav-icon' });
    setIcon(icon, this.isArchiveSessionView ? 'arrow-left' : 'archive');
    control.createSpan({ cls: 'claudian-session-nav-label', text: label });
    const toggleArchiveView = (): void => {
      this.setArchiveSessionView(!this.isArchiveSessionView);
    };
    control.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleArchiveView();
    });
    control.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopPropagation();
      toggleArchiveView();
    });
    list.insertBefore(control, list.firstChild);
  }

  private async setConversationPinned(
    conversationId: string,
    isPinned: boolean,
  ): Promise<void> {
    await this.plugin.setConversationPinned(conversationId, isPinned);
    if (!isPinned) return;

    for (const tab of this.tabManager?.getAllTabs() ?? []) {
      if (tab.conversationId === conversationId) {
        commitProvisionalTab(tab);
      }
    }
  }

  private async setLinkedContentPinned(
    contentPath: string,
    isPinned: boolean,
  ): Promise<void> {
    await this.plugin.setLinkedContentPinned(contentPath, isPinned);
  }

  private getConversationModelLabel(conversation: ConversationMeta): string {
    const selectedModel = typeof conversation.selectedModel === 'string'
      ? conversation.selectedModel.trim()
      : '';
    if (!selectedModel) return '';

    try {
      return ProviderRegistry
        .getChatUIConfig(conversation.providerId)
        .getModelOptions(this.plugin.settings)
        .find(option => option.value === selectedModel)
        ?.label ?? selectedModel;
    } catch {
      return selectedModel;
    }
  }

  private async setConversationArchived(
    conversationId: string,
    isArchived: boolean,
  ): Promise<void> {
    if (!isArchived) {
      await this.plugin.setConversationArchived(conversationId, false);
      return;
    }

    const openTabs = this.getOpenConversationTabs(conversationId);
    if (openTabs.some(({ tab }) => tab.state.isStreaming)) {
      new Notice('Running sessions cannot be archived');
      return;
    }

    for (const { manager, tab } of openTabs) {
      const didClose = await manager.closeTab(tab.id);
      if (!didClose) {
        throw new Error('Failed to close the session before archiving');
      }
    }
    await this.plugin.setConversationArchived(conversationId, true);
  }

  private async archiveConversations(conversationIds: readonly string[]): Promise<void> {
    for (const conversationId of conversationIds) {
      await this.setConversationArchived(conversationId, true);
    }
  }

  private getOpenConversationTabs(conversationId: string): Array<{
    manager: FeatureTabManagerHost;
    tab: AssembledTabRuntime;
  }> {
    const managers = new Set(
      this.plugin.getAllViews()
        .map(view => view.getTabManager())
        .filter((manager): manager is NonNullable<typeof manager> => manager !== null),
    );
    if (this.tabManager) {
      managers.add(this.tabManager);
    }

    const openTabs: Array<{ manager: FeatureTabManagerHost; tab: AssembledTabRuntime }> = [];
    for (const manager of managers) {
      for (const tab of manager.getAllTabs()) {
        if (tab.conversationId === conversationId) {
          openTabs.push({ manager, tab });
        }
      }
    }
    return openTabs;
  }

  private retainPinnedProvisionalTabs(): void {
    for (const tab of this.tabManager?.getAllTabs() ?? []) {
      if (
        tab.conversationId
        && this.plugin.getConversationSync(tab.conversationId)?.isPinned
      ) {
        commitProvisionalTab(tab);
      }
    }
  }

  private createSessionHeaderAction(
    parent: HTMLElement,
    icon: string | ((container: HTMLElement) => void),
    label: string,
    action: (event?: MouseEvent) => void,
  ): HTMLElement {
    const control = parent.createDiv({ cls: 'claudian-session-header-btn' });
    control.setAttribute('role', 'button');
    control.setAttribute('tabindex', '0');
    control.setAttribute('aria-label', label);

    const iconEl = control.createDiv({ cls: 'claudian-session-header-icon' });
    if (typeof icon === 'string') {
      setIcon(iconEl, icon);
    } else {
      icon(iconEl);
    }

    control.addEventListener('click', (event) => action(event));
    control.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      action();
    });
    return control;
  }

  private getSessionManagerOrganization(): 'list' | 'linked-content' {
    return this.plugin.settings.sessionManagerOrganization === 'linked-content'
      ? 'linked-content'
      : 'list';
  }

  private getSessionManagerSort(): 'last-updated' | 'created' {
    const sort = this.plugin.settings.sessionManagerSort;
    return sort === 'created' ? sort : 'last-updated';
  }

  private getCollapsedSessionGroupKeys(): Set<string> {
    return this.collapsedSessionGroupKeys ??= new Set<string>();
  }

  private getDisplayedCollapsedSessionGroupKeys(): Set<string> {
    if (this.isSessionSearchFiltering()) {
      return this.searchCollapsedSessionGroupKeys ??= new Set<string>();
    }
    return this.getCollapsedSessionGroupKeys();
  }

  private getSessionGroupKeys(): Set<string> {
    return this.sessionGroupKeys ??= new Set<string>();
  }

  private updateSessionGroupToggleButton(): void {
    const button = this.sessionGroupToggleButtonEl;
    if (!button) return;

    const sessionGroupKeys = this.getSessionGroupKeys();
    const collapsedGroupKeys = this.getDisplayedCollapsedSessionGroupKeys();
    const allCollapsed = sessionGroupKeys.size > 0
      && [...sessionGroupKeys].every(groupKey => collapsedGroupKeys.has(groupKey));
    button.setAttribute(
      'aria-label',
      allCollapsed ? 'Expand all groups' : 'Collapse all groups',
    );
    const icon = button.querySelector<HTMLElement>('.claudian-session-header-icon');
    if (icon) {
      renderSessionGroupToggleIcon(
        icon,
        allCollapsed ? 'expand' : 'collapse',
      );
    }
  }

  private toggleAllSessionGroups(): void {
    const sessionGroupKeys = this.getSessionGroupKeys();
    if (sessionGroupKeys.size === 0) return;

    const collapsedGroupKeys = this.getDisplayedCollapsedSessionGroupKeys();
    const shouldExpand = [...sessionGroupKeys].every(groupKey => (
      collapsedGroupKeys.has(groupKey)
    ));
    for (const groupKey of sessionGroupKeys) {
      if (shouldExpand) {
        collapsedGroupKeys.delete(groupKey);
      } else {
        collapsedGroupKeys.add(groupKey);
      }
    }
    this.refreshSessionManagerPresentation();
  }

  private contentExists(contentPath: string): boolean {
    const { vault } = this.plugin.app;
    return typeof vault.getAbstractFileByPath !== 'function'
      || vault.getAbstractFileByPath(contentPath) !== null;
  }

  private contentIsNote(contentPath: string): boolean {
    const target = this.plugin.app.vault.getAbstractFileByPath(contentPath);
    return target instanceof TFile && target.extension.toLocaleLowerCase() === 'md';
  }

  private showSessionOptionsMenu(anchor: HTMLElement, event?: MouseEvent): void {
    const menu = new Menu().setUseNativeMenu(false);
    const organization = this.getSessionManagerOrganization();
    const sort = this.getSessionManagerSort();

    menu.addItem(item => item
      .setTitle('Organize sessions')
      .setIsLabel(true));
    menu.addItem(item => item
      .setTitle('In one list')
      .setChecked(organization === 'list')
      .onClick(() => this.setSessionManagerOrganization('list')));
    menu.addItem(item => item
      .setTitle('By linked content')
      .setChecked(organization === 'linked-content')
      .onClick(() => this.setSessionManagerOrganization('linked-content')));
    menu.addSeparator();
    menu.addItem(item => item
      .setTitle('Sort sessions by')
      .setIsLabel(true));
    menu.addItem(item => item
      .setTitle('Last activity')
      .setChecked(sort === 'last-updated')
      .onClick(() => this.setSessionManagerSort('last-updated')));
    menu.addItem(item => item
      .setTitle('Created')
      .setChecked(sort === 'created')
      .onClick(() => this.setSessionManagerSort('created')));

    if (event) {
      menu.showAtMouseEvent(event);
      return;
    }
    const rect = anchor.getBoundingClientRect();
    menu.showAtPosition({ x: rect.left, y: rect.bottom }, anchor.ownerDocument);
  }

  private setSessionManagerOrganization(
    organization: 'list' | 'linked-content',
  ): void {
    void this.plugin.mutateSettings((settings) => {
      settings.sessionManagerOrganization = organization;
    }).then(() => this.refreshSessionManagerPresentation())
      .catch(() => new Notice('Failed to update session organization'));
  }

  private setSessionManagerSort(sort: 'last-updated' | 'created'): void {
    void this.plugin.mutateSettings((settings) => {
      settings.sessionManagerSort = sort;
    }).then(() => this.refreshSessionManagerPresentation())
      .catch(() => new Notice('Failed to update session sorting'));
  }

  private refreshSessionManagerPresentation(): void {
    this.sessionSidebarDirty = true;
    this.renderSessionSidebar();
    for (const view of this.plugin.getAllViews()) {
      if (view !== this) {
        view.notifyConversationListChanged();
      }
    }
  }

  private startSessionSidebarLayoutObserver(): void {
    if (!this.viewContainerEl) return;

    const viewContainerEl = this.viewContainerEl;
    const ResizeObserverConstructor = viewContainerEl.ownerDocument.defaultView?.ResizeObserver;
    if (typeof ResizeObserverConstructor === 'function') {
      this.sessionSidebarResizeObserver = new ResizeObserverConstructor((entries) => {
        const entry = entries.at(-1);
        const width = entry?.contentRect.width ?? viewContainerEl.getBoundingClientRect().width;
        this.updateSessionSidebarLayout(width);
      });
      this.sessionSidebarResizeObserver.observe(viewContainerEl);
    }

    this.updateSessionSidebarLayout(viewContainerEl.getBoundingClientRect().width);
  }

  private initializeSessionSidebarLayout(): void {
    if (!this.viewContainerEl) return;

    this.requestedWideSessionLayout = false;
    this.isWideSessionLayout = false;
    this.viewContainerEl.removeClass('claudian-wide-session-layout');
    this.updateSessionSidebarLayout(
      this.viewContainerEl.getBoundingClientRect().width,
      { renderSidebar: false },
    );
  }

  private disconnectSessionSidebarLayoutObserver(): void {
    this.sessionSidebarResizeObserver?.disconnect();
    this.sessionSidebarResizeObserver = null;
  }

  private startSessionSidebarResize(event: PointerEvent): void {
    if (!this.isWideSessionLayout || event.button !== 0 || !this.sessionSidebarEl) return;

    event.preventDefault();
    this.stopSessionSidebarResize();

    const ownerDocument = (event.currentTarget as HTMLElement).ownerDocument;
    const startX = event.clientX;
    const startWidth = this.sessionSidebarWidth
      ?? this.sessionSidebarEl.getBoundingClientRect().width;

    const handlePointerMove = (moveEvent: PointerEvent): void => {
      const direction = this.plugin.settings.dualPaneSide === 'left' ? 1 : -1;
      this.setSessionSidebarWidth(startWidth + direction * (moveEvent.clientX - startX));
    };
    const handlePointerEnd = (): void => {
      this.stopSessionSidebarResize();
    };

    ownerDocument.addEventListener('pointermove', handlePointerMove);
    ownerDocument.addEventListener('pointerup', handlePointerEnd);
    ownerDocument.addEventListener('pointercancel', handlePointerEnd);
    this.viewContainerEl?.addClass('claudian-resizing-session-sidebar');
    this.sessionSidebarResizeCleanup = () => {
      ownerDocument.removeEventListener('pointermove', handlePointerMove);
      ownerDocument.removeEventListener('pointerup', handlePointerEnd);
      ownerDocument.removeEventListener('pointercancel', handlePointerEnd);
      this.viewContainerEl?.removeClass('claudian-resizing-session-sidebar');
    };
  }

  private stopSessionSidebarResize(): void {
    const cleanup = this.sessionSidebarResizeCleanup;
    this.sessionSidebarResizeCleanup = null;
    cleanup?.();
  }

  private handleSessionSidebarResizeKeydown(event: KeyboardEvent): void {
    if (!this.isWideSessionLayout || !this.sessionSidebarEl) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;

    event.preventDefault();
    const currentWidth = this.sessionSidebarWidth
      ?? this.sessionSidebarEl.getBoundingClientRect().width;
    const growsToward = this.plugin.settings.dualPaneSide === 'left'
      ? 'ArrowRight'
      : 'ArrowLeft';
    const delta = event.key === growsToward
      ? SESSION_RESIZE_KEYBOARD_STEP
      : -SESSION_RESIZE_KEYBOARD_STEP;
    this.setSessionSidebarWidth(currentWidth + delta);
  }

  private setSessionSidebarWidth(requestedWidth: number): void {
    if (!this.viewContainerEl) return;

    const totalWidth = this.viewContainerEl.getBoundingClientRect().width;
    const maxWidth = Math.max(
      MIN_SESSION_SIDEBAR_WIDTH,
      totalWidth - MIN_CHAT_PANEL_WIDTH - SESSION_RESIZER_WIDTH,
    );
    const width = Math.round(Math.min(
      Math.max(requestedWidth, MIN_SESSION_SIDEBAR_WIDTH),
      maxWidth,
    ));

    this.sessionSidebarWidth = width;
    this.viewContainerEl.style.setProperty('--claudian-session-sidebar-width', `${width}px`);
    this.sessionSidebarResizerEl?.setAttribute('aria-valuenow', String(width));
    this.sessionSidebarResizerEl?.setAttribute('aria-valuemin', String(MIN_SESSION_SIDEBAR_WIDTH));
    this.sessionSidebarResizerEl?.setAttribute('aria-valuemax', String(Math.round(maxWidth)));
  }

  private updateSessionSidebarLayout(
    width: number,
    options: { renderSidebar?: boolean } = {},
  ): void {
    if (!this.viewContainerEl) return;
    const renderSidebar = options.renderSidebar ?? true;

    const isLeft = this.plugin?.settings?.dualPaneSide === 'left';
    this.viewContainerEl.toggleClass('claudian-session-sidebar-left', isLeft);

    const isDualPaneEnabled = this.plugin?.settings?.enableDualPane ?? true;
    const shouldUseWideLayout = isDualPaneEnabled && width >= WIDE_SESSION_LAYOUT_MIN_WIDTH;
    if (shouldUseWideLayout === this.requestedWideSessionLayout) {
      if (shouldUseWideLayout && this.isWideSessionLayout) {
        if (this.sessionSidebarWidth !== null) {
          this.setSessionSidebarWidth(this.sessionSidebarWidth);
        }
        if (renderSidebar) this.renderSessionSidebar();
      }
      return;
    }

    this.requestedWideSessionLayout = shouldUseWideLayout;
    const requestRevision = ++this.sessionLayoutRequestRevision;

    if (shouldUseWideLayout) {
      if (!this.isWideSessionLayout) {
        this.isWideSessionLayout = true;
        this.viewContainerEl.addClass('claudian-wide-session-layout');
      }
      this.historyDropdown?.removeClass('visible');
      this.cancelHistoryRendering();
      if (renderSidebar) this.renderSessionSidebar();
      return;
    }

    if (!this.isWideSessionLayout) return;

    this.closeSessionSearch();
    this.stopSessionSidebarResize();
    this.cancelSessionSidebarRendering();
    this.retainPinnedProvisionalTabs();
    const cleanup = this.getProvisionalTabCleanup();
    const transition = this.completeSingleLayoutTransition(cleanup, requestRevision);
    this.pendingSessionLayoutTransition = transition;
    void transition.finally(() => {
      if (this.pendingSessionLayoutTransition === transition) {
        this.pendingSessionLayoutTransition = null;
      }
    });
  }

  private getProvisionalTabCleanup(): Promise<void> {
    if (this.pendingProvisionalTabCleanup) {
      return this.pendingProvisionalTabCleanup;
    }

    const cleanup = (this.tabManager?.discardProvisionalTabs() ?? Promise.resolve())
      .catch(() => {
        new Notice('Failed to close the provisional session preview');
      });
    this.pendingProvisionalTabCleanup = cleanup;
    void cleanup.finally(() => {
      if (this.pendingProvisionalTabCleanup === cleanup) {
        this.pendingProvisionalTabCleanup = null;
      }
    });
    return cleanup;
  }

  private async completeSingleLayoutTransition(
    cleanup: Promise<void>,
    requestRevision: number,
  ): Promise<void> {
    await cleanup;
    if (
      requestRevision !== this.sessionLayoutRequestRevision
      || this.requestedWideSessionLayout
      || !this.viewContainerEl
    ) return;

    this.isWideSessionLayout = false;
    this.viewContainerEl.removeClass('claudian-wide-session-layout');
  }

  private async openHistoryConversation(conversationId: string): Promise<void> {
    await this.tabManager?.openConversation(conversationId);
    this.historyDropdown?.removeClass('visible');
    this.cancelHistoryRendering();
  }

  private async openHistoryConversationInNewTab(
    conversationId: string,
    activate = true,
  ): Promise<void> {
    await this.tabManager?.openConversation(conversationId, {
      preferNewTab: true,
      activate,
    });
    this.historyDropdown?.removeClass('visible');
    this.cancelHistoryRendering();
  }

  private async openSessionConversation(
    conversationId: string,
    activate = true,
  ): Promise<void> {
    if (!this.tabManager) return;

    const localTab = this.findTabWithConversation(conversationId);
    const crossViewResult = localTab
      ? null
      : this.plugin.findConversationAcrossViews(conversationId);
    if (localTab || (crossViewResult && crossViewResult.view !== this)) {
      await this.tabManager.openConversation(conversationId);
      this.retainPinnedConversationTab(conversationId);
      return;
    }

    await this.tabManager.openConversation(conversationId, {
      preferNewTab: true,
      activate,
      provisional: true,
    });
    this.retainPinnedConversationTab(conversationId);
  }

  private retainPinnedConversationTab(conversationId: string): void {
    if (!this.plugin.getConversationSync(conversationId)?.isPinned) return;

    for (const tab of this.tabManager?.getAllTabs() ?? []) {
      if (tab.conversationId === conversationId) {
        commitProvisionalTab(tab);
      }
    }
  }

  private cancelHistoryRendering(): void {
    this.historyRenderAbortController?.abort();
    this.historyRenderAbortController = null;
    this.historyDropdownDirty = true;
  }

  private cancelSessionSidebarRendering(): void {
    this.sessionSidebarRenderAbortController?.abort();
    this.sessionSidebarRenderAbortController = null;
  }

  private getHistoryConversationStatus(conversationId: string): HistoryConversationStatus {
    const activeTab = this.tabManager?.getActiveTab();
    if (activeTab?.conversationId === conversationId) {
      return {
        attention: activeTab.state.attention,
        openState: 'current',
        isRunning: this.tabManager?.isTabWorking(activeTab.id) ?? false,
        location: 'current-view',
        tabIndex: this.getHistoryTabIndex(activeTab),
      };
    }

    const localTab = this.findTabWithConversation(conversationId);
    if (localTab) {
      return {
        attention: localTab.state.attention,
        openState: 'open',
        isRunning: this.tabManager?.isTabWorking(localTab.id) ?? false,
        location: 'current-view',
        tabIndex: this.getHistoryTabIndex(localTab),
      };
    }

    const crossViewResult = this.plugin.findConversationAcrossViews(conversationId);
    if (crossViewResult && crossViewResult.view !== this) {
      const crossViewManager = crossViewResult.view.getTabManager();
      const crossViewTab = crossViewManager?.getTab(crossViewResult.tabId);
      return {
        attention: crossViewTab?.state.attention,
        openState: 'open',
        isRunning: crossViewManager?.isTabWorking(crossViewResult.tabId) ?? false,
        location: 'other-view',
      };
    }

    return {
      openState: 'closed',
      isRunning: false,
      location: 'current-view',
    };
  }

  private findTabWithConversation(conversationId: string): AssembledTabRuntime | null {
    const tabs = this.tabManager?.getAllTabs() ?? [];
    return tabs.find(tab => tab.conversationId === conversationId) ?? null;
  }

  private getHistoryTabIndex(tab: AssembledTabRuntime): number | undefined {
    const index = this.tabManager?.getAllTabs().findIndex(candidate => candidate.id === tab.id) ?? -1;
    return index >= 0 ? index + 1 : undefined;
  }

  // ============================================
  // Event Wiring
  // ============================================

  private wireEventHandlers(): void {
    const activeDocument = this.containerEl.ownerDocument;

    // Document-level click to close dropdowns
    this.registerDomEvent(activeDocument, 'click', () => {
      this.historyDropdown?.removeClass('visible');
    });

    // View-level Shift+Tab to toggle plan mode (works from any focused element)
    this.registerDomEvent(this.containerEl, 'keydown', (e: KeyboardEvent) => {
      if (e.key === 'Tab' && e.shiftKey && !e.isComposing) {
        e.preventDefault();
        const activeTab = this.tabManager?.getActiveTab();
        if (!activeTab) return;
        const providerId = getTabProviderId(activeTab, this.plugin);
        if (!ProviderRegistry.getCapabilities(providerId).supportsPlanMode) return;
        commitProvisionalTab(activeTab);
        void togglePlanMode(activeTab, this.plugin);
      }
    });

    // View scopes are the Obsidian-owned boundary for main-area tab hotkeys.
    // Returning false consumes Escape before Obsidian uses it for pane navigation.
    this.scope = new Scope(this.app.scope);
    this.scope.register([], 'Escape', (e: KeyboardEvent) => {
      if (
        e.isComposing
        || this.isSessionSearchComposing
      ) return;
      const activeTab = this.tabManager?.getActiveTab();
      if (activeTab?.controllers.conversationController.cancelInlineRename()) return false;
      // Pasek szukania zamyka sie PRZED przerwaniem tury: użytkownik prosil, zeby Esc
      // nalezal do wyszukiwarki, a przerwanie mialo wlasny skrot (Ctrl+Q).
      if (this.findBar?.isOpen) {
        this.findBar.close();
        return false;
      }
      if (this.isSessionSearchActive) {
        this.closeSessionSearch();
        return false;
      }
      // Esc NIE przerywa juz tury (decyzja użytkownika, 15.09) — od tego jest Ctrl+Q.
      // Esc zamyka to, co otwarte: zmiane nazwy, pasek szukania, wyszukiwanie sesji.
      return false;
    });
    // Ctrl+Q przerywa biezaca ture — drugie wyjscie obok Escape, bo Esc obsluguje
    // teraz najpierw pasek szukania.
    this.scope.register(['Mod'], 'q', (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const activeTab = this.tabManager?.getActiveTab();
      if (!activeTab?.state.isStreaming) return;
      activeTab.controllers.inputController.cancelStreaming();
      return false;
    });
    // Ctrl+F szuka W ROZMOWIE. Zakres widoku jest wlasciwa granica: wyprzedza
    // wyszukiwanie w notatce tylko wtedy, gdy karta Claudiana jest aktywna.
    this.scope.register(['Mod'], 'f', (e: KeyboardEvent) => {
      if (e.isComposing) return;
      this.findBar?.open();
      return false;
    });
    this.scope.register(['Mod'], 'Enter', (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented) return;
      const activeTab = this.tabManager?.getActiveTab();
      if (!activeTab) return;
      if (sendTabInputMessageFromExplicitEnterShortcut(activeTab, e, { requireInputFocus: true })) {
        return false;
      }
    });

    this.eventRefs.push(
      this.plugin.app.vault.on('create', () => this.mentionCacheCoordinator?.markStructureDirty()),
      this.plugin.app.vault.on('delete', () => this.mentionCacheCoordinator?.markStructureDirty()),
      this.plugin.app.vault.on('rename', () => this.mentionCacheCoordinator?.markStructureDirty()),
      this.plugin.app.vault.on('modify', () => this.mentionCacheCoordinator?.markFilesDirty())
    );

    // File open event
    this.registerEvent(
      this.plugin.app.workspace.on('file-open', (file) => {
        this.handleWorkspaceFileOpen(file);
      })
    );
    this.registerEvent(
      this.plugin.app.metadataCache.on('changed', (file) => {
        this.handleLinkedContentMetadataChanged(file);
      })
    );
    this.registerEvent(
      this.plugin.app.metadataCache.on('resolve', (file) => {
        this.handleLinkedContentMetadataChanged(file);
      })
    );
    this.registerEvent(
      this.plugin.app.metadataCache.on('resolved', () => {
        this.handleLinkedContentMetadataChanged(null);
      })
    );

    // Click outside to close the unified composer dropdown.
    this.registerDomEvent(activeDocument, 'click', (e) => {
      const activeTab = this.tabManager?.getActiveTab();
      if (activeTab) {
        const dropdown = activeTab.ui.composerDropdown;
        if (!dropdown.containsElement(e.target as Node) && e.target !== activeTab.dom.inputEl) {
          dropdown.hide();
        }
      }
    });
  }

  // ============================================
  // Current tab persistence
  // ============================================

  private isViewLifecycleCurrent(revision: number): boolean {
    return this.viewShutdownStarted !== true
      && (this.viewLifecycleRevision ?? 0) === revision;
  }

  private async initializeTabWorkspace(
    lifecycleRevision: number,
    reopeningState?: AppTabManagerState,
  ): Promise<void> {
    if (
      !this.isViewLifecycleCurrent(lifecycleRevision)
      || !this.tabManager
      || this.initializedTabWorkspaceLifecycleRevision === lifecycleRevision
    ) return;

    const currentInitialization = this.tabWorkspaceInitialization;
    if (currentInitialization?.lifecycleRevision === lifecycleRevision) {
      await currentInitialization.promise;
      return;
    }

    const promise = (async () => {
      await this.restoreTabWorkspace(lifecycleRevision, reopeningState);
      if (!this.isViewLifecycleCurrent(lifecycleRevision)) return;

      this.initializedTabWorkspaceLifecycleRevision = lifecycleRevision;
      this.syncProviderBrandColor();
      this.updateInputLocation();
      this.updateTabBar();
      this.notifyConversationNavigationChanged();
      this.startSessionSidebarLayoutObserver();
    })();
    this.tabWorkspaceInitialization = { lifecycleRevision, promise };

    try {
      await promise;
    } finally {
      if (this.tabWorkspaceInitialization?.promise === promise) {
        this.tabWorkspaceInitialization = null;
      }
    }
  }

  private async restoreTabWorkspace(
    lifecycleRevision = this.viewLifecycleRevision ?? 0,
    reopeningState?: AppTabManagerState,
  ): Promise<void> {
    const tabManager = this.tabManager;
    if (!tabManager) return;

    let usedLegacyState = false;
    let persistedState = reopeningState
      ?? (this.hasTabWorkspaceViewState ? this.pendingTabWorkspaceState : null);
    if (reopeningState === undefined && !this.hasTabWorkspaceViewState) {
      persistedState = await this.plugin.claimLegacyTabManagerState();
      usedLegacyState = persistedState !== null;
    }
    if (
      !this.isViewLifecycleCurrent(lifecycleRevision)
      || this.tabManager !== tabManager
    ) return;

    const restorePlan = resolveTabRestorePlan(persistedState, {
      restoreTabsOnStartup: reopeningState === undefined
        ? this.plugin.settings.restoreTabsOnStartup
        : true,
      isDualPane: this.isWideSessionLayout,
    });
    this.pendingTabWorkspaceState = restorePlan;
    const conversationIds = Array.from(new Set(
      restorePlan.openTabs
        .map(({ conversationId }) => conversationId)
        .filter((id): id is string => id !== null),
    ));
    if (conversationIds.length > 0) {
      await this.plugin.ensureConversationMetadataLoaded(conversationIds);
    }
    if (
      !this.isViewLifecycleCurrent(lifecycleRevision)
      || this.tabManager !== tabManager
    ) return;

    await tabManager.restoreState(restorePlan);
    if (
      !this.isViewLifecycleCurrent(lifecycleRevision)
      || this.tabManager !== tabManager
    ) return;

    this.tabBar?.setExpandedTitleTabIds(restorePlan.expandedTitleTabIds ?? []);
    this.pendingTabWorkspaceState = null;

    if (usedLegacyState) {
      try {
        await this.flushTabWorkspaceState(tabManager, this.tabStatePersistence);
        await this.plugin.completeLegacyTabManagerStateMigration();
      } catch {
        // Keep the legacy snapshot available when view-state persistence fails.
      }
    } else {
      this.persistTabWorkspaceState(tabManager, this.tabStatePersistence);
    }
  }

  private persistTabWorkspaceState(
    tabManager: Pick<TabManager, 'getPersistedState'> | null = this.tabManager,
    persistence: Pick<TabStatePersistenceCoordinator, 'update'> | null = this.tabStatePersistence,
  ): void {
    if (!persistence || this.pendingTabWorkspaceState) return;
    const state = this.captureTabWorkspaceState(tabManager);
    if (!state) return;
    persistence.update(state);
  }

  private captureTabWorkspaceState(
    tabManager: Pick<TabManager, 'getPersistedState'> | null,
    tabBar: Pick<TabBar, 'getExpandedTitleTabIds'> | null = this.tabBar,
  ): AppTabManagerState | null {
    const state = tabManager?.getPersistedState();
    if (!state) return null;
    if (state.openTabs.length > 0 && state.activeTabId === null) return null;

    const openTabIds = new Set(state.openTabs.map(tab => tab.tabId));
    const expandedTitleTabIds = (tabBar?.getExpandedTitleTabIds() ?? [])
      .filter(tabId => openTabIds.has(tabId));
    return {
      ...state,
      ...(expandedTitleTabIds.length > 0 ? { expandedTitleTabIds } : {}),
    };
  }

  /** Flushes the open working set before view or plugin shutdown. */
  async flushTabWorkspaceState(
    tabManager: Pick<TabManager, 'getPersistedState'> | null = this.tabManager,
    persistence: Pick<TabStatePersistenceCoordinator, 'flush' | 'update'> | null = (
      this.tabStatePersistence
    ),
  ): Promise<void> {
    if (!persistence) return;
    const state = this.pendingTabWorkspaceState
      ?? this.captureTabWorkspaceState(tabManager);
    if (!state) return;
    persistence.update(state);
    await persistence.flush();
  }

  // ============================================
  // Public API
  // ============================================

  /** Gets the currently active tab. */
  getActiveTab(): AssembledTabRuntime | null {
    return this.tabManager?.getActiveTab() ?? null;
  }

  /** Focuses the active tab's composer. */
  focusActiveInput(): void {
    this.tabManager?.getActiveTab()?.dom.inputEl.focus();
  }

  /** Appends text to the active composer without sending it. */
  appendToActiveInput(text: string): boolean {
    const activeTab = this.tabManager?.getActiveTab();
    const inputEl = activeTab?.dom.inputEl;
    if (!inputEl || !text) return false;

    commitProvisionalTab(activeTab);

    const currentValue = inputEl.value;
    const separator = currentValue && !/\s$/.test(currentValue) ? ' ' : '';
    inputEl.value = `${currentValue}${separator}${text}`;

    const cursorPosition = inputEl.value.length;
    inputEl.selectionStart = cursorPosition;
    inputEl.selectionEnd = cursorPosition;

    const EventConstructor = inputEl.ownerDocument.defaultView?.Event ?? Event;
    inputEl.dispatchEvent(new EventConstructor('input', { bubbles: true }));
    inputEl.focus();
    return true;
  }

  notifyConversationListChanged(): void {
    this.updateHistoryDropdown();
  }

  private notifyConversationNavigationChanged(): void {
    this.updateHistoryDropdown();
    for (const view of this.plugin.getAllViews()) {
      if (view !== this) {
        view.notifyConversationListChanged();
      }
    }
  }

  /** Gets the tab manager. */
  getTabManager(): TabManager | null {
    return this.tabManager;
  }

  /** Gets shared view controls that should preserve active tab selection context. */
  getSharedSelectionFocusScopeEls(): HTMLElement[] {
    return [
      this.inputNavRowHostEl,
    ].filter((el): el is HTMLElement => el !== null);
  }
}
