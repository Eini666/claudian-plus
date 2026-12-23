/**
 * Claudian - File Link Utilities
 *
 * Detects Obsidian wikilinks [[path/to/file]] in rendered content and makes
 * them clickable to open the file in Obsidian.
 */

import type { App } from 'obsidian';
import { Notice } from 'obsidian';

import { annotateVaultLinks, openAbsolutePath, openInBrowser, openUrl } from './linkActions';
import { isBackslashEscaped, transformMarkdownSegments } from './markdownSegments';
import { getVaultFileByPath } from './obsidianCompat';

/**
 * Regex pattern to match Obsidian wikilinks in text content.
 *
 * Matches:
 * - Standard wikilinks: [[note]] or [[folder/note]]
 * - Wikilinks with display text: [[note|display text]]
 * - Wikilinks with headings: [[note#heading]]
 * - Wikilinks with block references: [[note^block]]
 *
 * Does NOT match image embeds ![[image.png]] (those are handled separately).
 */
const WIKILINK_PATTERN_SOURCE = '(?<!!)\\[\\[([^\\]|#^]+)(?:#[^\\]|]+)?(?:\\^[^\\]|]+)?(?:\\|[^\\]]+)?\\]\\]';

/** Creates a fresh regex instance to avoid global state issues */
function createWikilinkPattern(): RegExp {
  return new RegExp(WIKILINK_PATTERN_SOURCE, 'g');
}

interface WikilinkMatch {
  index: number;
  fullMatch: string;
  linkPath: string;
  linkTarget: string;
  displayText: string;
}

function buildWikilinkMatch(
  fullMatch: string,
  linkPath: string,
  index: number
): WikilinkMatch {
  // Pierwszy `|` oddziela sciezke; dalsze naleza do tekstu (upstream e2470807).
  const pipeIndex = fullMatch.indexOf('|');
  const displayText = pipeIndex > 0 ? fullMatch.slice(pipeIndex + 1, -2) : linkPath;

  return {
    index,
    fullMatch,
    linkPath,
    linkTarget: extractLinkTarget(fullMatch),
    displayText,
  };
}

export function extractLinkTarget(fullMatch: string): string {
  const inner = fullMatch.slice(2, -2);
  const pipeIndex = inner.indexOf('|');
  return pipeIndex >= 0 ? inner.slice(0, pipeIndex) : inner;
}

/**
 * Finds all wikilinks in text that exist in the vault.
 * Sorted by index descending for end-to-start processing.
 */
function findWikilinks(app: App, text: string): WikilinkMatch[] {
  const pattern = createWikilinkPattern();
  const matches: WikilinkMatch[] = [];

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const fullMatch = match[0];
    const linkPath = match[1];

    if (!fileExistsInVault(app, linkPath)) continue;

    matches.push(buildWikilinkMatch(fullMatch, linkPath, match.index));
  }

  return matches.sort((a, b) => b.index - a.index);
}

function fileExistsInVault(app: App, linkPath: string): boolean {
  const file = app.metadataCache.getFirstLinkpathDest(linkPath, '');
  if (file) {
    return true;
  }

  const directFile = getVaultFileByPath(app, linkPath);
  if (directFile) {
    return true;
  }

  if (!linkPath.endsWith('.md')) {
    const withExt = getVaultFileByPath(app, linkPath + '.md');
    if (withExt) {
      return true;
    }
  }

  return false;
}

function extractLinkPathFromTarget(linkTarget: string): string {
  const subpathIndex = linkTarget.search(/[#^]/);
  return subpathIndex >= 0 ? linkTarget.slice(0, subpathIndex) : linkTarget;
}

/**
 * Creates a link element for a wikilink.
 * Click handling is done via event delegation in registerFileLinkHandler.
 */
function createWikilink(
  parent: HTMLElement,
  linkTarget: string,
  displayText: string
): HTMLElement {
  return parent.createEl('a', {
    cls: 'claudian-file-link internal-link',
    text: displayText,
    attr: {
      'data-href': linkTarget,
      href: linkTarget,
    },
  });
}

function repairEmptyInternalLink(app: App, link: HTMLAnchorElement): void {
  if ((link.textContent || '').trim()) return;

  const linkTarget = link.dataset.href || link.getAttribute('data-href') || link.getAttribute('href');
  if (!linkTarget) return;

  const linkPath = extractLinkPathFromTarget(linkTarget);
  if (!linkPath || !fileExistsInVault(app, linkPath)) return;

  link.classList.add('claudian-file-link');
  if (!link.dataset.href) {
    link.setAttribute('data-href', linkTarget);
  }
  link.textContent = linkTarget;
}

/**
 * Registers a delegated click handler for file links on a container.
 * Should be called once on the messages container.
 * Handles both our custom .claudian-file-link and Obsidian's .internal-link.
 */
export function registerFileLinkHandler(
  app: App,
  container: HTMLElement,
): () => void {
  const handler = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    // Handle both our links and Obsidian's internal links
    const link = target.closest(
      '.claudian-path-link, .claudian-url-link, .claudian-file-link, .internal-link, .external-link'
    ) as HTMLAnchorElement;

    if (link) {
      event.preventDefault();
      if (link.classList?.contains('claudian-path-link')) {
        if (link.dataset.path) openAbsolutePath(app, link.dataset.path);
        return;
      }
      // Adresy z `kodu` i linki markdown: wbudowana przegladarka; Ctrl+klik → systemowa.
      if (link.classList?.contains('claudian-url-link') || link.classList?.contains('external-link')) {
        const url = link.getAttribute('href');
        if (url) {
          if (event.ctrlKey || event.metaKey) openUrl(url);
          else void openInBrowser(app, url);
        }
        return;
      }
      // Nierozwiazany link Obsidian otworzylby jako NOWY pusty plik.
      if (link.classList?.contains('is-unresolved')) {
        new Notice(`Nie ma w tym vaulcie: ${link.dataset.href || link.getAttribute('href')}`);
        return;
      }
      const linkTarget = link.dataset.href || link.getAttribute('href');
      if (linkTarget) {
        void app.workspace.openLinkText(linkTarget, '', 'tab');
      }
    }
  };
  container.addEventListener('click', handler);
  return () => container.removeEventListener('click', handler);
}

function buildFragmentWithLinks(parent: HTMLElement, text: string, matches: WikilinkMatch[]): DocumentFragment {
  const ownerDocument = parent.ownerDocument;
  const fragment = ownerDocument.defaultView?.createFragment() ?? createFragment();
  let currentIndex = text.length;

  for (const { index, fullMatch, linkTarget, displayText } of matches) {
    const endIndex = index + fullMatch.length;

    if (endIndex < currentIndex) {
      fragment.insertBefore(
        ownerDocument.createTextNode(text.slice(endIndex, currentIndex)),
        fragment.firstChild
      );
    }

    fragment.insertBefore(createWikilink(parent, linkTarget, displayText), fragment.firstChild);
    currentIndex = index;
  }

  if (currentIndex > 0) {
    fragment.insertBefore(
      ownerDocument.createTextNode(text.slice(0, currentIndex)),
      fragment.firstChild
    );
  }

  return fragment;
}

function processTextNode(app: App, node: Text): boolean {
  const text = node.textContent;
  if (!text || !text.includes('[[')) return false;

  const matches = findWikilinks(app, text);
  if (matches.length === 0) return false;

  const parent = node.parentElement;
  if (!parent) return false;

  node.parentNode?.replaceChild(buildFragmentWithLinks(parent, text, matches), node);
  return true;
}

/**
 * Call after MarkdownRenderer.renderMarkdown().
 * Catches wikilinks that remain as raw text after rendering, especially inline code spans.
 */
export function processFileLinks(app: App, container: HTMLElement): void {
  if (!app || !container) return;

  // Repair resolved internal links that rendered as empty anchors.
  container.querySelectorAll('a.internal-link').forEach((linkEl) => {
    repairEmptyInternalLink(app, linkEl as HTMLAnchorElement);
  });

  // Wikilinks in inline code aren't rendered by Obsidian's MarkdownRenderer
  container.querySelectorAll('code').forEach((codeEl) => {
    // `code` juz wewnatrz linku nie dostaje drugiego linku w srodku (upstream 25605d57).
    if (codeEl.closest('pre, a, .claudian-file-link, .internal-link')) return;

    const text = codeEl.textContent;
    if (!text || !text.includes('[[')) return;

    const matches = findWikilinks(app, text);
    if (matches.length === 0) return;

    codeEl.textContent = '';
    codeEl.appendChild(buildFragmentWithLinks(codeEl, text, matches));
  });

  const walker = container.ownerDocument.createTreeWalker(
    container,
    NodeFilter.SHOW_TEXT,
    {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;

        const tagName = parent.tagName.toUpperCase();
        if (tagName === 'PRE' || tagName === 'CODE' || tagName === 'A') {
          return NodeFilter.FILTER_REJECT;
        }

        if (parent.closest('pre, code, a, .claudian-file-link, .internal-link')) {
          return NodeFilter.FILTER_REJECT;
        }

        return NodeFilter.FILTER_ACCEPT;
      },
    }
  );

  // Modifying DOM while walking causes issues, so collect first
  const textNodes: Text[] = [];
  let node: Node | null;
  while ((node = walker.nextNode())) {
    textNodes.push(node as Text);
  }

  for (const textNode of textNodes) {
    processTextNode(app, textNode);
  }

  annotateVaultLinks(app, container);
}

// upstream 376e76bf (#2329): wikilink aliases inside Markdown tables.

/**
 * A GFM table delimiter row containing a pipe, optionally inside blockquotes or list indentation.
 * Each whitespace run has one owner so a near-miss line backtracks linearly.
 */
const TABLE_DELIMITER_ROW = /^(?=[^\n]*\|)[ \t>]*(?:\|[ \t]*)?:?-+:?(?:[ \t]*\|[ \t]*:?-+:?)*(?:[ \t]*\|)?[ \t]*$/m;

/** Escapes only the alias separator; Obsidian would show later escaped pipes in a prose alias. */
function escapeAliasPipe(wikilink: string): string {
  const pipeIndex = wikilink.indexOf('|');
  if (pipeIndex < 0 || isBackslashEscaped(wikilink, pipeIndex)) return wikilink;
  return `${wikilink.slice(0, pipeIndex)}\\${wikilink.slice(pipeIndex)}`;
}

/**
 * Call before MarkdownRenderer.render(), after image embeds become HTML.
 * Obsidian splits table cells on a wikilink's alias pipe; `\|` keeps the link intact.
 * Outside tables Obsidian renders `[[a\|b]]` like `[[a|b]]`, so links are escaped
 * message-wide and the table check only skips messages that cannot need it.
 */
export function escapeWikilinkPipesForTables(markdown: string): string {
  if (!markdown.includes('[[') || !TABLE_DELIMITER_ROW.test(markdown)) {
    return markdown;
  }

  return transformMarkdownSegments(markdown, { wikilink: escapeAliasPipe });
}
