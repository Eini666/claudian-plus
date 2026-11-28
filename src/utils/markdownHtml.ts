import { escapeHtml } from './html';
import { isBackslashEscaped, splitMarkdown, transformMarkdownSegments } from './markdownSegments';

/**
 * Escapes message-authored raw HTML before Obsidian's MarkdownRenderer sees it.
 *
 * This runs *before* trusted HTML injection points such as image embeds, so
 * user text like `<meta-name>` renders as plain text while intentional plugin
 * markup can still be inserted afterward.
 */
export function escapeRawHtmlTags(markdown: string): string {
  if (!markdown.includes('<')) {
    return markdown;
  }

  return transformMarkdownSegments(markdown, { rawHtml: escapeHtml });
}

/**
 * Zdalny obraz w odpowiedzi modelu ladowalby sie sam, bez klikniecia — model po wstrzyknieciu
 * promptu moglby wyniesc dane w adresie obrazka (audyt SEC-004). Zamieniamy go na link przed
 * renderem: zadne zadanie nie wychodzi, dopoki uzytkownik nie kliknie.
 * Splitter oddaje `![alt]` i `(adres)` jako dwa sasiednie segmenty — stad przejscie parami.
 */
// shortcut: tylko skladnia inline `![alt](url)`; obrazy referencyjne `![a][ref]` przechodza — dodac, gdyby model ich uzywal.
export function linkRemoteImages(markdown: string): string {
  if (!/!\[[^\]\n]*\]\(\s*<?https?:/i.test(markdown)) {
    return markdown;
  }

  const segments = splitMarkdown(markdown);
  for (let index = 0; index + 1 < segments.length; index += 1) {
    const label = segments[index];
    const destination = segments[index + 1];
    if (!label.transformable || destination.transformable || destination.fence || destination.wikilink) continue;
    if (!/^\(\s*<?https?:\/\//i.test(destination.text)) continue;
    const image = /!\[([^\]\n]*)\]$/.exec(label.text);
    if (!image || isBackslashEscaped(label.text, image.index)) continue;
    label.text = `${label.text.slice(0, image.index)}[${`🖼 ${image[1]}`.trimEnd()}]`;
  }
  return segments.map(segment => segment.text).join('');
}
