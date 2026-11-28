import { ProviderRegistry } from '../core/providers/ProviderRegistry';
import { ProviderWorkspaceRegistry } from '../core/providers/ProviderWorkspaceRegistry';
import { claudeProviderRegistration } from './claude/registration';
import { codexProviderRegistration } from './codex/registration';
import { grokProviderRegistration } from './grok/registration';
import { opencodeProviderRegistration } from './opencode/registration';
import { piProviderRegistration } from './pi/registration';

let builtInProvidersRegistered = false;

/** Ustawiane przez esbuild (`esbuild.config.mjs`); w Jescie nie istnieje. */
declare const CLAUDIAN_ONLY_CLAUDE: boolean | undefined;

const ALL_PROVIDER_MODULES = [
  claudeProviderRegistration,
  codexProviderRegistration,
  grokProviderRegistration,
  opencodeProviderRegistration,
  piProviderRegistration,
] as const;

// Fork uzywa tylko Claude'a (audyt ARCH-003, 11.11.2026): bundel rejestruje jednego dostawce,
// a esbuild wycina reszte. Testy dalej widza wszystkich, bo kontrakty wspolne sa pisane pod nich.
export const BUILT_IN_PROVIDER_MODULES: readonly (typeof ALL_PROVIDER_MODULES)[number][] =
  typeof CLAUDIAN_ONLY_CLAUDE !== 'undefined' && CLAUDIAN_ONLY_CLAUDE
    ? [claudeProviderRegistration]
    : ALL_PROVIDER_MODULES;

export function registerBuiltInProviders(): void {
  if (builtInProvidersRegistered) {
    return;
  }

  for (const providerModule of BUILT_IN_PROVIDER_MODULES) {
    ProviderRegistry.register(providerModule.id, providerModule);
    ProviderWorkspaceRegistry.register(providerModule.id, providerModule.workspace);
  }
  builtInProvidersRegistered = true;
}

registerBuiltInProviders();
