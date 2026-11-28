import { readFileSync } from 'node:fs';
import path from 'node:path';

describe('Persistent sidebar surface pager styles', () => {
  it('keeps the session surface bounded so its nested lists can scroll', () => {
    const css = readFileSync(path.resolve('src/style/components/history.css'), 'utf8');

    expect(css).toMatch(
      /\.claudian-session-surface(?:,\s*\.claudian-collab-surface)?\s*{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*min-height:\s*0;[^}]*overflow:\s*hidden;/,
    );
  });

  // Bez Collaba (ARCH-002) kolumna nie ma przelacznika Sesje/Collab ani pagera.
  it('keeps the sidebar without the removed Collab switcher and without clipping content', () => {
    const css = readFileSync(path.resolve('src/style/components/history.css'), 'utf8');

    expect(css).not.toContain('claudian-sidebar-surface-switcher');
    expect(css).not.toContain('claudian-sidebar-surface-button');
    expect(css).not.toContain('claudian-collab-surface');
    expect(css).not.toMatch(
      /\.claudian-session-sidebar:has\([^}]*clip-path:/,
    );
  });

  it('uses one geometry for waiting and error status badges', () => {
    const css = readFileSync(path.resolve('src/style/components/history.css'), 'utf8');

    expect(css).toMatch(
      /\.claudian-session-status-indicator\s*\{[^}]*display:\s*flex;[^}]*flex:\s*0 0 14px;[^}]*width:\s*14px;[^}]*height:\s*14px;/,
    );
    expect(css).toMatch(
      /\.claudian-session-status-indicator--action-required\s*\{[^}]*color:\s*var\(--color-orange\);/,
    );
    expect(css).toMatch(
      /\.claudian-session-status-indicator--error\s*\{[^}]*color:\s*var\(--text-error\);/,
    );
  });
});

describe('Single-pane history action styles', () => {
  it('keeps row actions borderless and transparent while using color for interaction', () => {
    const css = readFileSync(path.resolve('src/style/components/history.css'), 'utf8');

    expect(css).toMatch(
      /\.claudian-history-menu \.claudian-history-item-actions \.claudian-action-btn\s*{[^}]*background:\s*transparent;[^}]*border:\s*none;[^}]*box-shadow:\s*none;[^}]*color:\s*var\(--text-muted\);/,
    );
    expect(css).toMatch(
      /\.claudian-history-menu \.claudian-history-item-actions \.claudian-action-btn:hover,[\s\S]*?\.claudian-history-menu \.claudian-history-item-actions \.claudian-action-btn:focus-visible\s*{[^}]*background:\s*transparent;[^}]*box-shadow:\s*none;[^}]*color:\s*var\(--text-normal\);/,
    );
  });
});
