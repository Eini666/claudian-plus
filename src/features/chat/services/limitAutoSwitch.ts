import { Notice } from 'obsidian';

import {
  accountShortLabel,
  fetchPanelAccounts,
  type PanelAccount,
  switchPanelAccount,
} from '../../../utils/accountsPanel';
import { bumpAccountGeneration } from '../../../utils/claudeAccount';
import type { FeatureHost } from '../../FeatureHost';
import type { AssembledTabRuntime } from '../tabs/types';

/**
 * Odmowa CLI z powodu limitu → przelacz konto i dokoncz ture na nowym.
 *
 * Auto-switch panelu odpytuje limity co 5 min przy niskim zuzyciu (wiecej = 429), wiec
 * gwaltowny skok (18.11: 55% → 100% w 6 min przy 9 agentach naraz) konczy limit, zanim
 * panel go zobaczy. Nawet gdy panel przelaczy konto chwile pozniej, tura w toku czeka
 * na reset na STARYM procesie — dlatego przerywamy ja i wysylamy kontynuacje, ktora
 * startuje swiezy proces (bumpAccountGeneration) z nowym tokenem i ta sama sesja.
 */

const THRESHOLD = 90;
// Jedna proba na karte w tym oknie: przy nieaktualnych liczbach panelu restart moglby
// trafic znow na wyczerpane konto, a bez hamulca petla przerwij-wyslij nie mialaby konca.
const COOLDOWN_MS = 10 * 60_000;
const CONTINUE_TEXT = 'Kontynuuj przerwaną pracę. Poprzednie konto wyczerpało limit sesji, '
  + 'przełączyłam konto i wznawiam turę.';
// 19.11: przy limicie CLI nie konczy agentow w tle bledem, tylko ponawia 429 co 30 s az do
// resetu okna (godziny). Gina dopiero z restartem procesu i wracaja jako `stopped` z ID —
// wtedy wznowienie przez SendMessage zachowuje ich postep.
const AGENTS_TEXT = 'Agenci w tle stanęli na limicie sesji. Przełączyłam konto — wznów ich '
  + 'przez SendMessage (ID przyjdą w powiadomieniu o zatrzymanych zadaniach).';

/** Co wyslac po przelaczeniu: wznowienie tury, pobudke dla agentow w tle albo nic. */
export function continuationText(isStreaming: boolean, hasBackgroundAgents: boolean): string | null {
  if (isStreaming) return CONTINUE_TEXT;
  return hasBackgroundAgents ? AGENTS_TEXT : null;
}

export type LimitAction =
  | { kind: 'switch'; account: PanelAccount }
  | { kind: 'restart' }
  | { kind: 'none' };

/** Brak odczytu traktujemy jak pelne konto — nie przelaczamy w ciemno. */
function usagePct(account: PanelAccount): number {
  if (account.usage?.error) return 100;
  const session = account.usage?.session?.pct;
  if (typeof session !== 'number') return 100;
  return Math.max(session, account.usage?.weekly?.pct ?? 0);
}

export function chooseLimitAction(accounts: PanelAccount[], threshold = THRESHOLD): LimitAction {
  const hasRoom = (a: PanelAccount): boolean => usagePct(a) < threshold;
  const other = accounts
    .filter(a => !a.active && hasRoom(a))
    .sort((a, b) => usagePct(a) - usagePct(b))[0];
  if (other) return { kind: 'switch', account: other };
  // Aktywne ma zapas, a pozostale sa pelne: panel juz przelaczyl, tylko proces tury ma stary token.
  const active = accounts.find(a => a.active);
  if (active && hasRoom(active) && accounts.some(a => !a.active && !hasRoom(a))) {
    return { kind: 'restart' };
  }
  return { kind: 'none' };
}

const lastAttempt = new WeakMap<AssembledTabRuntime, number>();

export async function switchAccountOnLimit(tab: AssembledTabRuntime, plugin: FeatureHost): Promise<void> {
  const settings = plugin.settings;
  const panelUrl = settings.accountsPanelUrl;
  if (settings.accountSwitcherEnabled !== true || !panelUrl) return;
  const now = Date.now();
  if (now - (lastAttempt.get(tab) ?? 0) < COOLDOWN_MS) return;
  lastAttempt.set(tab, now);

  const accounts = await fetchPanelAccounts(panelUrl);
  if (!accounts) return;
  const action = chooseLimitAction(accounts);
  if (action.kind === 'none') return;
  if (action.kind === 'switch') {
    try {
      await switchPanelAccount(panelUrl, action.account.name);
    } catch (error) {
      new Notice(`Limit sesji: nie przełączyło konta (${error instanceof Error ? error.message : String(error)})`);
      return;
    }
  }
  bumpAccountGeneration();
  const isStreaming = tab.state.isStreaming;
  const text = continuationText(isStreaming, tab.services.subagentManager.hasActiveAsyncSubagents());
  if (!text) return;

  const target = action.kind === 'switch' ? action.account : accounts.find(a => a.active);
  new Notice(`Limit sesji — wznawiam na koncie ${accountShortLabel(target?.email ?? null)}`);
  if (isStreaming) await tab.controllers.inputController.cancelStreamingAndWait();
  await tab.controllers.inputController.sendMessage({ content: text });
}
