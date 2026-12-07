import {
  buildTitleExcerpt,
  buildTitleGenerationSystemPrompt,
  parseTitleGenerationResponse,
  resolveTitleGenerationLocale,
  TITLE_GENERATION_SYSTEM_PROMPT,
} from '@/core/prompt/titleGeneration';

describe('titleGeneration', () => {
  it('exports a non-empty default system prompt string', () => {
    expect(typeof TITLE_GENERATION_SYSTEM_PROMPT).toBe('string');
    expect(TITLE_GENERATION_SYSTEM_PROMPT.length).toBeGreaterThan(0);
  });

  it('includes the max character constraint', () => {
    expect(TITLE_GENERATION_SYSTEM_PROMPT).toContain('max 50 chars');
  });

  it('prefers action-led wording only when natural for the selected language', () => {
    expect(TITLE_GENERATION_SYSTEM_PROMPT).toContain('action-led wording when natural');
    expect(TITLE_GENERATION_SYSTEM_PROMPT).not.toContain('Start with a **strong verb**');
  });

  it('limits formatting and technical context without overclaiming', () => {
    expect(TITLE_GENERATION_SYSTEM_PROMPT).toContain(
      'No surrounding quotes or trailing punctuation',
    );
    expect(TITLE_GENERATION_SYSTEM_PROMPT).toContain(
      'relevant and confidently identifiable',
    );
  });

  it('instructs to return only the raw title text', () => {
    expect(TITLE_GENERATION_SYSTEM_PROMPT).toContain('ONLY the raw title text');
  });

  it('uses the i18n default language when no locale is provided', () => {
    expect(buildTitleGenerationSystemPrompt()).toContain('Write the title in English');
  });

  it('adds a language instruction for the selected locale', () => {
    expect(buildTitleGenerationSystemPrompt('ja')).toContain('Write the title in Japanese');
  });

  it('falls back to the i18n default language for an invalid stored locale', () => {
    expect(buildTitleGenerationSystemPrompt('invalid-locale')).toContain(
      'Write the title in English',
    );
  });

  it('uses the interface locale when no title locale is selected', () => {
    expect(resolveTitleGenerationLocale({
      locale: 'ja',
      titleGenerationLocale: '',
    })).toBe('ja');
  });

  it('prefers the independent title locale over the interface locale', () => {
    expect(resolveTitleGenerationLocale({
      locale: 'en',
      titleGenerationLocale: 'ja',
    })).toBe('ja');
  });

  describe('buildTitleExcerpt (fork ari)', () => {
    const msgs = [
      { role: 'user' as const, text: 'Cześć Ari, sprawdź dla mnie to' },
      { role: 'assistant' as const, text: 'Membrick to pamięć dla agentów' },
      { role: 'user' as const, text: '   ' },
      { role: 'user' as const, text: 'trzecie' },
      { role: 'assistant' as const, text: 'czwarte' },
    ];

    it('takes the opening messages for start and skips empty ones', () => {
      expect(buildTitleExcerpt(msgs, 'start', 2)).toBe(
        'User: Cześć Ari, sprawdź dla mnie to\n\nAssistant: Membrick to pamięć dla agentów',
      );
    });

    it('takes the last messages for recent', () => {
      expect(buildTitleExcerpt(msgs, 'recent', 2)).toBe('User: trzecie\n\nAssistant: czwarte');
    });

    it('clips one long message so it cannot crowd out the rest', () => {
      const long = buildTitleExcerpt([{ role: 'assistant', text: 'x'.repeat(1000) }], 'start');
      expect(long).toBe(`Assistant: ${'x'.repeat(400)}...`);
    });

    it('merges consecutive fragments of one side (a tool-using turn) into one message', () => {
      const turn = [
        { role: 'user' as const, text: 'sprawdź tytuły' },
        { role: 'assistant' as const, text: 'Sprawdzam.' },
        { role: 'assistant' as const, text: '' },
        { role: 'assistant' as const, text: 'Działa.' },
        { role: 'user' as const, text: 'dzięki' },
      ];
      expect(buildTitleExcerpt(turn, 'start', 2)).toBe(
        'User: sprawdź tytuły\n\nAssistant: Sprawdzam. Działa.',
      );
    });

    it('returns an empty string when there is nothing to title', () => {
      expect(buildTitleExcerpt([{ role: 'user', text: ' ' }], 'start')).toBe('');
    });
  });

  it('asks for the "Topic - action" structure with a plain hyphen', () => {
    expect(TITLE_GENERATION_SYSTEM_PROMPT).toContain('<Topic> - <what is being done>');
    expect(TITLE_GENERATION_SYSTEM_PROMPT).toContain('never an em or en dash');
  });

  it('fork ari: replaces em and en dashes in the model output with a plain hyphen', () => {
    expect(parseTitleGenerationResponse('Obsidian — komunikaty HTML Reader')).toBe('Obsidian - komunikaty HTML Reader');
    expect(parseTitleGenerationResponse('Ostoja–audyt renderu')).toBe('Ostoja - audyt renderu');
    expect(parseTitleGenerationResponse('Licznik migawki - CR3')).toBe('Licznik migawki - CR3');
  });

  it('uses the i18n default when both stored locales are invalid', () => {
    expect(resolveTitleGenerationLocale({
      locale: 'invalid-interface-locale',
      titleGenerationLocale: 'invalid-title-locale',
    })).toBe('en');
  });
});
