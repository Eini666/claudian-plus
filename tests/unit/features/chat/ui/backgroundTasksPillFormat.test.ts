import { describeSchedule, formatElapsed, formatTokens } from '@/features/chat/ui/BackgroundTasksPill';

describe('formatowanie pigulki zadan', () => {
  it('opisuje cron po ludzku', () => {
    expect(describeSchedule({ schedule: '*/30 * * * *', recurring: true })).toBe('co 30 min');
    expect(describeSchedule({ schedule: '0 */2 * * *', recurring: true })).toBe('co 2 h');
    expect(describeSchedule({ schedule: '5 * * * *', recurring: true })).toBe('co godzinę (:05)');
    expect(describeSchedule({ schedule: '30 9 * * *', recurring: true })).toBe('codziennie 09:30');
    expect(describeSchedule({ schedule: '30 21 6 12 *', recurring: false })).toBe('raz · 06.12 21:30');
    expect(describeSchedule({ schedule: '0 9 * * 1-5', recurring: true })).toBe('0 9 * * 1-5');
  });

  it('formatuje czas i tokeny', () => {
    expect(formatElapsed(192_000)).toBe('3:12');
    expect(formatElapsed(3_725_000)).toBe('1:02:05');
    expect(formatElapsed(-5)).toBe('0:00');
    expect(formatTokens(41_400)).toBe('41k');
    expect(formatTokens(800)).toBe('800');
  });
});
