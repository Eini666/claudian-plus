import { DEFAULT_LOCALE, getLocaleInfo } from '../../i18n/constants';
import type { Locale } from '../../i18n/types';

const MAX_TITLE_INPUT_LENGTH = 2400;
const MAX_TITLE_LENGTH = 50;
/** Per-message cap inside the excerpt, so one long reply cannot crowd out the rest. */
const MAX_EXCERPT_MESSAGE_LENGTH = 400;

// Fork (ari): tytuł z wycinka rozmowy, nie z samego pierwszego promptu. Pierwsza wiadomość
// rzadko mówi, o czym będzie sesja („Cześć Ari, sprawdź dla mnie to…”).
const TITLE_GENERATION_SYSTEM_PROMPT_BASE = `You are a specialist in summarizing what a conversation is about.

**Task**: Generate a **concise, descriptive title** (max 50 chars) for the conversation excerpt.

**Rules**:
1.  **Format**: Use sentence case when the target language has letter case. No surrounding quotes or trailing punctuation.
2.  **Structure**: \`<Topic> - <what is being done>\` (plain hyphen, never an em or en dash). Topic = the project, tool, repo or thing the work is about (a proper name when there is one). The second part prefers concise, action-led wording when natural for the selected language. Examples: "Ostoja - audyt renderu WebGL", "Membrick - ocena repo", "Lightshot kontra PrtScn".
3.  **Source**: Judge by what the conversation actually works on, not by greetings or the first sentence. When the topic changed, title the current topic.
4.  **Forbidden**: "Conversation with...", "Help me...", "Question about...", "I need...", the assistant's name.
5.  **Tech Context**: Include the primary programming language or framework only when it is relevant and confidently identifiable.`;

export interface TitleExcerptMessage {
  role: 'user' | 'assistant';
  text: string;
}

/**
 * Builds the conversation excerpt for the title model.
 * `start` = first exchanges (what the session set out to do),
 * `recent` = last exchanges (where the topic drifted to).
 */
export function buildTitleExcerpt(
  messages: readonly TitleExcerptMessage[],
  window: 'start' | 'recent',
  maxMessages = 6,
): string {
  // Kolejne kawałki tej samej strony (tura z narzędziami = kilka wiadomości asystenta)
  // sklejamy w jedną, żeby limit liczył wymiany, a nie fragmenty.
  const usable: TitleExcerptMessage[] = [];
  for (const m of messages) {
    const text = m.text.trim();
    if (!text) continue;
    const last = usable[usable.length - 1];
    if (last && last.role === m.role) {
      last.text = `${last.text} ${text}`;
    } else {
      usable.push({ role: m.role, text });
    }
  }
  const picked = window === 'start'
    ? usable.slice(0, maxMessages)
    : usable.slice(-maxMessages);
  return picked
    .map((m) => {
      const text = m.text.trim().replace(/\s+/g, ' ');
      const clipped = text.length > MAX_EXCERPT_MESSAGE_LENGTH
        ? `${text.slice(0, MAX_EXCERPT_MESSAGE_LENGTH)}...`
        : text;
      return `${m.role === 'user' ? 'User' : 'Assistant'}: ${clipped}`;
    })
    .join('\n\n');
}

interface TitleGenerationLocaleSettings {
  locale?: string;
  titleGenerationLocale?: string;
}

export function resolveTitleGenerationLocale(
  settings: TitleGenerationLocaleSettings,
): Locale {
  const titleLocale = getLocaleInfo(settings.titleGenerationLocale ?? '');
  if (titleLocale) {
    return titleLocale.code;
  }

  return getLocaleInfo(settings.locale ?? '')?.code ?? DEFAULT_LOCALE;
}

export function buildTitleGenerationSystemPrompt(locale: string = DEFAULT_LOCALE): string {
  const localeInfo = getLocaleInfo(locale) ?? getLocaleInfo(DEFAULT_LOCALE);
  const language = localeInfo?.englishName ?? 'English';

  return `${TITLE_GENERATION_SYSTEM_PROMPT_BASE}
5.  **Language**: Write the title in ${language}. Apply the format and structure rules naturally for that language.

**Output**: Return ONLY the raw title text.`;
}

export const TITLE_GENERATION_SYSTEM_PROMPT = buildTitleGenerationSystemPrompt();

export function buildTitleGenerationPrompt(userMessage: string): string {
  const truncated = userMessage.length > MAX_TITLE_INPUT_LENGTH
    ? `${userMessage.slice(0, MAX_TITLE_INPUT_LENGTH)}...`
    : userMessage;
  return `Conversation excerpt:\n"""\n${truncated}\n"""\n\nGenerate a title for this conversation:`;
}

export function parseTitleGenerationResponse(responseText: string): string | null {
  const trimmed = responseText.trim();
  if (!trimmed) {
    return null;
  }

  let title = trimmed;
  if (
    (title.startsWith('"') && title.endsWith('"'))
    || (title.startsWith("'") && title.endsWith("'"))
  ) {
    title = title.slice(1, -1);
  }

  title = title.replace(/[.!?:;,]+$/, '');
  // Fork (ari): modele wstawiają pauzę/półpauzę mimo instrukcji — zwykły myślnik w kodzie.
  title = title.replace(/\s*[—–]\s*/g, ' - ');

  if (title.length > MAX_TITLE_LENGTH) {
    title = `${title.slice(0, MAX_TITLE_LENGTH - 3)}...`;
  }

  return title || null;
}
