import assert from 'node:assert/strict';
import test from 'node:test';

import { porownajPorazki } from './test-gate.mjs';

test('nowa porażka w znanym pliku zatrzymuje, naprawiona jest raportowana', () => {
  const baza = ['a.test.ts › stary', 'b.test.ts › znany'];
  const aktualne = ['a.test.ts › stary', 'a.test.ts › nowy'];
  assert.deepEqual(porownajPorazki(baza, aktualne), {
    nowe: ['a.test.ts › nowy'],
    naprawione: ['b.test.ts › znany'],
  });
});

test('brak różnic = pusto po obu stronach', () => {
  assert.deepEqual(porownajPorazki(['x'], ['x']), { nowe: [], naprawione: [] });
});
