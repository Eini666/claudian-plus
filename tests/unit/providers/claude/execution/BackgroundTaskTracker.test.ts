import {
  BackgroundTaskTracker,
  FINISHED_TASK_TTL_MS,
  taskKindOf,
} from '@/providers/claude/execution/BackgroundTaskTracker';

const sys = (subtype: string, fields: Record<string, unknown> = {}) => ({ type: 'system', subtype, ...fields });

describe('BackgroundTaskTracker', () => {
  it('sklada agenta w tle z startu, postepu i powiadomienia', () => {
    const t = new BackgroundTaskTracker();
    t.apply(sys('task_started', {
      task_id: 'a1', task_type: 'local_agent', subagent_type: 'e2e-runner',
      description: 'testy Ostoi', is_backgrounded: true,
    }), 1000);
    t.apply(sys('task_progress', {
      task_id: 'a1', description: 'testy Ostoi', summary: 'Przebieg 2/3',
      last_tool_name: 'Bash', usage: { total_tokens: 41000, tool_uses: 17, duration_ms: 5000 },
    }), 2000);

    expect(t.snapshot(2000).tasks).toEqual([{
      id: 'a1', kind: 'agent', description: 'testy Ostoi', agentType: 'e2e-runner', parentId: undefined,
      status: 'running', startedAt: 1000, endedAt: undefined,
      summary: 'Przebieg 2/3', lastTool: 'Bash', tokens: 41000, toolUses: 17,
    }]);

    t.apply(sys('task_notification', { task_id: 'a1', status: 'failed', summary: '2 porażki', output_file: 'x' }), 3000);
    expect(t.snapshot(3000).tasks[0]).toMatchObject({ status: 'failed', endedAt: 3000, summary: '2 porażki' });

    // Zakonczone znika po TTL
    expect(t.snapshot(3000 + FINISHED_TASK_TTL_MS + 1).tasks).toEqual([]);
  });

  it('nie nadpisuje nazwy zadania biezaca czynnoscia z postepu', () => {
    const t = new BackgroundTaskTracker();
    t.apply(sys('task_started', { task_id: 'a', task_type: 'local_agent', description: 'Test pigułki', is_backgrounded: true }), 0);
    t.apply(sys('task_progress', { task_id: 'a', description: 'Running Sleep 60', usage: {} }), 1);
    expect(t.snapshot(1).tasks[0]).toMatchObject({ description: 'Test pigułki', summary: 'Running Sleep 60' });

    t.apply(sys('task_progress', { task_id: 'a', description: 'Running Read', summary: 'Liczy linie', usage: {} }), 2);
    expect(t.snapshot(2).tasks[0]).toMatchObject({ description: 'Test pigułki', summary: 'Liczy linie' });
  });

  it('pomija agenta pierwszoplanowego i zadania ambient, ale pokazuje dziecko agenta w tle', () => {
    const t = new BackgroundTaskTracker();
    t.apply(sys('task_started', { task_id: 'fg', task_type: 'local_agent', description: 'fg', is_backgrounded: false }), 0);
    t.apply(sys('task_started', { task_id: 'amb', task_type: 'monitor', description: 'watch', ambient: true }), 0);
    t.apply(sys('task_started', { task_id: 'p', task_type: 'local_agent', description: 'rodzic', is_backgrounded: true }), 0);
    t.apply(sys('task_started', { task_id: 'c', task_type: 'local_agent', description: 'dziecko', is_backgrounded: false, parent_task_id: 'p' }), 0);

    expect(t.snapshot(0).tasks.map(x => x.id)).toEqual(['p', 'c']);

    // Przeniesienie do tla odslania agenta
    t.apply(sys('task_updated', { task_id: 'fg', patch: { is_backgrounded: true } }), 1);
    expect(t.snapshot(1).tasks.map(x => x.id)).toContain('fg');
  });

  it('background_tasks_changed dopisuje nieznane i konczy zaginione', () => {
    const t = new BackgroundTaskTracker();
    t.apply(sys('task_started', { task_id: 's1', task_type: 'local_bash', description: 'npm run dev', is_backgrounded: true }), 0);
    t.apply(sys('background_tasks_changed', {
      tasks: [{ task_id: 'm1', task_type: 'monitor', description: 'build.log' }],
    }), 10);

    const tasks = t.snapshot(10).tasks;
    expect(tasks.find(x => x.id === 's1')).toMatchObject({ status: 'completed', endedAt: 10 });
    expect(tasks.find(x => x.id === 'm1')).toMatchObject({ kind: 'monitor', status: 'running', startedAt: 10 });
  });

  it('task_updated mapuje killed na stopped', () => {
    const t = new BackgroundTaskTracker();
    t.apply(sys('task_started', { task_id: 'x', task_type: 'local_bash', description: 'sleep' }), 0);
    t.apply(sys('task_updated', { task_id: 'x', patch: { status: 'killed', end_time: 5 } }), 9);
    expect(t.snapshot(9).tasks[0]).toMatchObject({ status: 'stopped', endedAt: 5 });
  });

  it('trzyma wybudzenia z hooka Stop i czysci wszystko', () => {
    const t = new BackgroundTaskTracker();
    t.setWakeups([
      { id: 'c1', schedule: '*/30 * * * *', recurring: true, prompt: 'sprawdź build.log' },
      { schedule: 'bez id' },
    ]);
    expect(t.snapshot(0).wakeups).toEqual([
      { id: 'c1', schedule: '*/30 * * * *', recurring: true, prompt: 'sprawdź build.log' },
    ]);
    t.clear();
    expect(t.snapshot(0)).toEqual({ tasks: [], wakeups: [] });
  });

  it('ignoruje wiadomosci spoza zadan', () => {
    const t = new BackgroundTaskTracker();
    expect(t.apply({ type: 'assistant' }, 0)).toBe(false);
    expect(t.apply(sys('task_progress', { task_id: 'nieznane' }), 0)).toBe(false);
  });

  it('rozpoznaje rodzaj zadania', () => {
    expect(taskKindOf('local_agent')).toBe('agent');
    expect(taskKindOf('local_bash')).toBe('shell');
    expect(taskKindOf('local_workflow')).toBe('workflow');
    expect(taskKindOf('mcp_task')).toBe('mcp');
    expect(taskKindOf(undefined)).toBe('other');
  });
});
