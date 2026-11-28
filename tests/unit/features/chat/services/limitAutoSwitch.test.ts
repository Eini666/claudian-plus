import { chooseLimitAction, continuationText } from '@/features/chat/services/limitAutoSwitch';
import type { PanelAccount } from '@/utils/accountsPanel';

function konto(name: string, active: boolean, session: number | null, weekly = 0, error?: string): PanelAccount {
  return {
    name,
    email: `${name}@example.com`,
    active,
    usage: {
      session: session === null ? null : { pct: session, resetsAt: null },
      weekly: { pct: weekly, resetsAt: null },
      ...(error ? { error } : {}),
    },
  };
}

describe('chooseLimitAction', () => {
  it('przelacza na wolne konto, gdy aktywne wyczerpane', () => {
    const action = chooseLimitAction([konto('a', true, 100), konto('b', false, 26)]);
    expect(action).toEqual({ kind: 'switch', account: expect.objectContaining({ name: 'b' }) });
  });

  it('wybiera konto z najmniejszym zuzyciem', () => {
    const action = chooseLimitAction([konto('a', true, 100), konto('b', false, 60), konto('c', false, 10)]);
    expect(action).toEqual({ kind: 'switch', account: expect.objectContaining({ name: 'c' }) });
  });

  it('przelacza nawet przy nieaktualnym odczycie aktywnego konta', () => {
    // 18.11: panel pokazywal 55%, a CLI juz odmawialo — wolne konto ma pierwszenstwo
    const action = chooseLimitAction([konto('a', true, 55), konto('b', false, 26)]);
    expect(action).toEqual({ kind: 'switch', account: expect.objectContaining({ name: 'b' }) });
  });

  it('tylko restartuje, gdy panel juz przelaczyl konto', () => {
    expect(chooseLimitAction([konto('a', false, 100), konto('b', true, 26)])).toEqual({ kind: 'restart' });
  });

  it('nic nie robi, gdy wszystkie konta sa pelne', () => {
    expect(chooseLimitAction([konto('a', true, 100), konto('b', false, 95)])).toEqual({ kind: 'none' });
  });

  it('nie przelacza na konto z limitem tygodniowym ponad progiem', () => {
    expect(chooseLimitAction([konto('a', true, 100), konto('b', false, 10, 92)])).toEqual({ kind: 'none' });
  });

  it('nie przelacza w ciemno na konto bez odczytu albo z bledem', () => {
    expect(chooseLimitAction([konto('a', true, 100), konto('b', false, null)])).toEqual({ kind: 'none' });
    expect(chooseLimitAction([konto('a', true, 100), konto('b', false, 5, 0, '429')])).toEqual({ kind: 'none' });
  });

  it('nie restartuje pojedynczego konta bez pewnosci, ze panel przelaczyl', () => {
    expect(chooseLimitAction([konto('a', true, 40)])).toEqual({ kind: 'none' });
  });
});

describe('continuationText', () => {
  it('wznawia ture, gdy trwa', () => {
    expect(continuationText(true, true)).toMatch(/wznawiam turę/);
  });

  it('budzi model dla agentow w tle, gdy tura sie skonczyla', () => {
    // 19.11: 8 weryfikatorow stalo 80 min na 429, a bezczynna karta niczego nie wyslala
    expect(continuationText(false, true)).toMatch(/SendMessage/);
  });

  it('nic nie wysyla, gdy karta bezczynna i bez agentow', () => {
    expect(continuationText(false, false)).toBeNull();
  });
});
