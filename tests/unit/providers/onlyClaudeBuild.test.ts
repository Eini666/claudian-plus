import type * as Providers from '@/providers';

type ProvidersModule = typeof Providers;

/**
 * Bundel (esbuild `define: CLAUDIAN_ONLY_CLAUDE`) rejestruje wylacznie Claude'a — ARCH-003.
 * W Jescie stalej nie ma, wiec tu podstawiamy ja jako globalna przed zaladowaniem modulu.
 */
describe('build tylko z dostawca Claude', () => {
  afterEach(() => {
    delete (globalThis as { CLAUDIAN_ONLY_CLAUDE?: boolean }).CLAUDIAN_ONLY_CLAUDE;
  });

  it('z flaga buildu rejestruje tylko claude', () => {
    (globalThis as { CLAUDIAN_ONLY_CLAUDE?: boolean }).CLAUDIAN_ONLY_CLAUDE = true;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- swiezy modul z ustawiona flaga
      const { BUILT_IN_PROVIDER_MODULES } = require('@/providers') as ProvidersModule;
      expect(BUILT_IN_PROVIDER_MODULES.map(module => module.id)).toEqual(['claude']);
    });
  });

  it('bez flagi (testy, dev) widzi wszystkich dostawcow', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- swiezy modul bez flagi
      const { BUILT_IN_PROVIDER_MODULES } = require('@/providers') as ProvidersModule;
      expect(BUILT_IN_PROVIDER_MODULES.map(module => module.id)).toContain('codex');
    });
  });
});
