/**
 * Bramka testów przed wdrożeniem (audyt ENG-002): pełny Jest, porównanie porażek z listą znanych.
 *
 * Na Windows część testów pada zawsze (ścieżki POSIX — ENG-004), więc „zielono” nie istnieje.
 * Liczy się różnica: nowa porażka = STOP, naprawiona = informacja, żeby skrócić listę.
 * Porównanie po pojedynczym teście, nie po pliku — nowa porażka w „znanym” pliku też zatrzymuje.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PLIK_BAZY = 'scripts/znane-porazki-testow.json';

/** Czysta funkcja: co nowego padło, co przestało padać. */
export function porownajPorazki(baza, aktualne) {
  const znane = new Set(baza);
  const teraz = new Set(aktualne);
  return {
    nowe: [...teraz].filter(id => !znane.has(id)).sort(),
    naprawione: [...znane].filter(id => !teraz.has(id)).sort(),
  };
}

/** Pełny Jest; zwraca identyfikatory padniętych testów `plik › pełna nazwa`. */
export function uruchomTesty(repoRoot) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'claudian-gate-'));
  const wynik = path.join(dir, 'jest.json');
  try {
    spawnSync(process.execPath, ['scripts/run-jest.js', '--forceExit', '--json', `--outputFile=${wynik}`], {
      cwd: repoRoot,
      stdio: 'ignore',
    });
    let raport;
    try {
      raport = JSON.parse(readFileSync(wynik, 'utf8'));
    } catch {
      throw new Error('Jest nie zapisał raportu — testy nie wystartowały.');
    }
    const porazki = [];
    for (const plik of raport.testResults) {
      const rel = path.relative(repoRoot, plik.name).replace(/\\/g, '/');
      // Plik, który nie załadował się wcale (błąd importu), nie ma asercji — liczy się jako całość.
      if (plik.status === 'failed' && plik.assertionResults.length === 0) porazki.push(`${rel} › (plik nie wystartował)`);
      for (const test of plik.assertionResults) {
        if (test.status === 'failed') porazki.push(`${rel} › ${test.fullName}`);
      }
    }
    return porazki.sort();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function czytajBaze(repoRoot) {
  return JSON.parse(readFileSync(path.join(repoRoot, PLIK_BAZY), 'utf8'));
}

export function zapiszBaze(repoRoot, porazki) {
  writeFileSync(path.join(repoRoot, PLIK_BAZY), `${JSON.stringify(porazki, null, 2)}\n`, 'utf8');
}
