import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';

const root = mkdtempSync(join(tmpdir(), 'omophub-plugins-'));
const bundle = (host: string) => join(root, 'build/plugins', host, 'omophub');
const read = (host: string, file: string) => readFileSync(join(bundle(host), file), 'utf8');
const manifest = (host: string, file: string) => JSON.parse(read(host, file));

beforeAll(() => {
  for (const file of ['scripts/build-plugins.py', 'plugins', 'src/utils', 'skills', 'LICENSE']) {
    cpSync(file, join(root, file), { recursive: true });
  }
  execFileSync('python3', ['scripts/build-plugins.py'], { cwd: root });
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

it('keeps the Claude directory package separate from the local hooks', () => {
  const host = 'claude-directory';
  const files = readdirSync(bundle(host), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      relative(bundle(host), join(entry.parentPath, entry.name)).split(sep).join('/'),
    );
  expect(files.sort()).toEqual([
    '.claude-plugin/plugin.json',
    '.mcp.json',
    'LICENSE',
    'README.md',
    'assets/icon.png',
    'skills/omophub/SKILL.md',
  ]);
  const path = '.claude-plugin/plugin.json';
  expect(manifest(host, path)).toEqual(manifest('claude', path));
  expect(manifest(host, path).version).toBe('0.1.2');
  const icon = manifest(host, path).icon;
  expect(icon).toBe('./assets/icon.png');
  for (const target of [host, 'claude']) {
    expect(readFileSync(join(bundle(target), icon))).toEqual(
      readFileSync('plugins/assets/icon.png'),
    );
  }
});

it.each(['claude', 'claude-directory', 'codex', 'openai'])(
  '%s documents complete Coding inputs and requires an explicit replacement release',
  (host) => {
    const readme = read(host, 'README.md');
    expect(readme).toContain('system http://hl7.org/fhir/sid/icd-10-cm and code A05.1');
    expect(readme).toContain('ask the user which available release to use');
    const skill = read(host, 'skills/omophub/SKILL.md');
    const [general, fhir] = skill.split('## Resolve FHIR terminology');
    expect(general).toContain('pass `on_monthly_limit: "return_source"`');
    expect(general).toContain('Respect restricted vocabulary access');
    expect(fhir).toContain('only if the tool identifies it');
  },
);

it('aligns native Codex with the OpenAI release and preserves local entry points', () => {
  const codex = manifest('codex', '.codex-plugin/plugin.json');
  const openai = manifest('openai', 'plugin.json');
  expect(codex).toMatchObject({
    version: openai.version,
    description: openai.description,
    author: { name: 'OMOPHub' },
    hooks: './hooks/hooks.json',
    skills: './skills/',
    mcpServers: './.mcp.json',
  });
  const { category, ...shared } = openai.extensions['com.openai'].interface;
  expect(codex.interface).toEqual(shared);
  expect(manifest('codex', '.mcp.json').mcpServers.omophub.scopes).toEqual(['vocabulary:read']);
});

it('ships the same FHIR selector and reporting guidance in all bundles', () => {
  const skill = read('openai', 'skills/omophub/SKILL.md');
  expect(read('claude', 'skills/omophub/SKILL.md')).toEqual(skill);
  for (const field of [
    'vocab_release',
    'Coding.version',
    'coding[].version',
    'meta.vocab_release',
    'meta.omop_version',
    'meta.fhir_id',
  ]) {
    expect(skill).toContain(field);
  }
  expect(read('codex', 'skills/omophub/SKILL.md')).toEqual(skill);
  const section = '## Resolve FHIR terminology';
  expect(skill).toContain(section);
  expect(read('claude-directory', 'skills/omophub/SKILL.md').split(section)[1]).toEqual(
    skill.split(section)[1],
  );
  const openai = manifest('openai', 'plugin.json');
  expect(openai.version).toBe('0.1.3');
  const cases = openai.extensions['com.openai'].review.test_cases;
  expect(cases.positive).toHaveLength(5);
  expect(cases.negative).toHaveLength(3);
  expect(cases.positive).toContainEqual(
    expect.objectContaining({
      tools_triggered: 'fhir_resolve',
      prompt: expect.stringContaining('2024.2'),
      expected_behavior: expect.stringContaining('607203'),
    }),
  );
  for (const [host, file] of [
    ['openai', 'mcp.json'],
    ['claude', '.mcp.json'],
    ['claude-directory', '.mcp.json'],
    ['codex', '.mcp.json'],
  ]) {
    expect(manifest(host, file).mcpServers.omophub.url).toBe('https://mcp.omophub.com/mcp');
  }
});

const single = 'mcp__plugin_omophub_omophub__fhir_resolve';
const args = {
  system: 'http://hl7.org/fhir/sid/icd-10-cm',
  code: 'A05.1',
  resource_type: 'Condition',
  version: 'ICD10CM FY2025 code descriptions',
};
const meta = { vocab_release: '2024.2', omop_version: '20240830', fhir_id: 'omop-v20240830' };
const hosts = ['codex', 'claude'] as const;
function reviewer(session_id: string, host: (typeof hosts)[number] = 'claude') {
  const singleTool = host === 'codex' ? 'mcp__omophub__fhir_resolve' : single;
  return (hook_event_name: string, fields: Record<string, unknown>, tool_name = singleTool) => {
    const script =
      host === 'claude'
        ? 'claude-coding.mjs'
        : hook_event_name === 'UserPromptSubmit'
          ? 'check-prompt.mjs'
          : 'check-coding.mjs';
    const groups = manifest(host, 'hooks/hooks.json').hooks[hook_event_name];
    expect(
      groups.some(
        (g: { matcher?: string; hooks: { command: string }[] }) =>
          (!g.matcher || new RegExp(g.matcher).test(tool_name)) &&
          g.hooks.some((h) => h.command.endsWith(`/hooks/${script}"`)),
      ),
    ).toBe(true);
    const out = execFileSync(process.execPath, [join(bundle(host), 'hooks', script)], {
      env: { ...process.env, CLAUDE_CONFIG_DIR: root, CODEX_HOME: root },
      encoding: 'utf8',
      input: JSON.stringify({ session_id, turn_id: 'one', hook_event_name, tool_name, ...fields }),
    });
    return out && JSON.parse(out);
  };
}

it.each(hosts.flatMap((host) => Object.values(meta).map((release) => ({ host, release }))))(
  '$host preserves the selector $release separately from Coding.version',
  ({ host, release }) => {
    const hook = reviewer(release, host);
    const prompt = manifest('openai', 'plugin.json').extensions[
      'com.openai'
    ].review.test_cases.positive[4].prompt.replace('2024.2', release);
    const hint = hook('UserPromptSubmit', { prompt }).hookSpecificOutput.additionalContext;
    expect(hint).toContain(release);
    expect(hint).toContain(args.version);
    const input = { ...args, vocab_release: release, resolution_mode: 'exact' };
    for (const tool_input of [
      args,
      { ...input, version: release },
      { ...input, vocab_release: '2026.2' },
    ]) {
      expect(hook('PreToolUse', { tool_input }).hookSpecificOutput.permissionDecision).toBe('deny');
    }
    expect(hook('PreToolUse', { tool_input: input })).toBe('');
    const resolution = {
      standard_concept: { concept_id: 607203 },
      target_table: 'condition_occurrence',
    };
    const result = { success: true, meta, data: { resolution } };
    const output = hook('PostToolUse', {
      tool_response: host === 'claude' ? JSON.stringify(result) : { structuredContent: result },
    });
    const answer = output.hookSpecificOutput.additionalContext;
    for (const field of Object.values(meta)) expect(answer).toContain(field);
    expect(
      hook('Stop', { last_assistant_message: '607203 condition_occurrence 2026.2' }).decision,
    ).toBe('block');
    expect(hook('Stop', { last_assistant_message: answer })).toBe('');
  },
);

it.each([
  [400, 'INVALID_INPUT', 'version', single],
  [400, 'INVALID_INPUT', 'coding[].version', `${single}_codeable_concept`],
  [404, 'VERSION_NOT_FOUND', 'vocab_release', single],
  [410, 'VERSION_ARCHIVED', 'vocab_release', `${single}_codeable_concept`],
] as const)(
  'reports FHIR error %i for %s on %s without guessing a different release',
  (status, error_code, field, tool) => {
    const hook = reviewer(field + status);
    const details = JSON.stringify({ error_code, status, field });
    const failure = hook(
      'PostToolUseFailure',
      { error: `Untrusted display text\n${details}` },
      tool,
    );
    const answer = failure.hookSpecificOutput.additionalContext;
    expect(answer).toContain(field);
    expect(answer).toContain(String(status));
    expect(answer).not.toContain('Untrusted display text');
    const envelope = { isError: true, content: [{ type: 'text', text: details }] };
    const post = hook('PostToolUse', { tool_response: JSON.stringify(envelope) }, tool);
    expect(post.hookSpecificOutput.additionalContext).toContain(field);
  },
);

it.each([
  ['codex', 'PostToolUse'],
  ['claude', 'PostToolUse'],
  ['claude', 'PostToolUseFailure'],
] as const)('%s preserves a pinned lookup failure across %s', (host, event) => {
  const hook = reviewer(`release-error-${host}-${event}`, host);
  const prompt = manifest('openai', 'plugin.json').extensions['com.openai'].review.test_cases
    .positive[4].prompt;
  hook('UserPromptSubmit', { prompt });
  const tool_input = { ...args, vocab_release: '2024.2' };
  expect(hook('PreToolUse', { tool_input })).toBe('');
  const text = JSON.stringify({
    status: 410,
    error_code: 'VERSION_ARCHIVED',
    field: 'vocab_release',
  });
  const envelope = { isError: true, content: [{ type: 'text', text }] };
  const errorEvent =
    event === 'PostToolUseFailure'
      ? { error: `Untrusted display text\n${text}` }
      : { tool_response: host === 'claude' ? JSON.stringify(envelope) : envelope };
  const result = hook(event, errorEvent).hookSpecificOutput;
  expect(result.hookEventName).toBe(event);
  expect(result.additionalContext).toContain('410');
  expect(result.additionalContext).not.toContain('Untrusted display text');
  expect(hook('PreToolUse', { tool_input: args })?.hookSpecificOutput?.permissionDecision).toBe(
    'deny',
  );
  const stop = hook('Stop', { last_assistant_message: '607203 condition_occurrence' });
  expect(stop.decision).toBe('block');
  expect(stop.reason).toContain('410');
  const correction = stop.reason.split('\n').at(-1);
  expect(hook('Stop', { last_assistant_message: correction })).toBe('');
  hook('UserPromptSubmit', { prompt });
  expect(hook('PreToolUse', { tool_input })).toBe('');
});

it.each([
  [400, 'INVALID_INPUT', 'version'],
  [404, 'VERSION_NOT_FOUND', 'vocab_release'],
  [410, 'VERSION_ARCHIVED', 'vocab_release'],
] as const)('reports native Codex HTTP %i without a default retry', (status, error_code, field) => {
  const hook = reviewer(`codex-error${status}`, 'codex');
  const prompt = manifest('openai', 'plugin.json').extensions['com.openai'].review.test_cases
    .positive[4].prompt;
  hook('UserPromptSubmit', { prompt });
  const tool_input = { ...args, vocab_release: '2024.2' };
  expect(hook('PreToolUse', { tool_input })).toBe('');
  const text = JSON.stringify({ status, error_code, field });
  const result = hook('PostToolUse', {
    tool_response: { isError: true, content: [{ type: 'text', text }] },
  });
  const answer = result.hookSpecificOutput.additionalContext;
  expect(answer).toContain(String(status));
  expect(answer).toContain(field);
  expect(hook('PreToolUse', { tool_input: args }).hookSpecificOutput.permissionDecision).toBe(
    'deny',
  );
  expect(hook('Stop', { last_assistant_message: '607203 condition_occurrence' }).decision).toBe(
    'block',
  );
});

it('does not silently shorten an unfamiliar release to a known alias', () => {
  const hook = reviewer('ambiguous', 'codex');
  expect(
    hook('UserPromptSubmit', {
      prompt:
        'Resolve a Coding with system urn:example and code A05.1 using OMOP release 2024.2.1.',
    }),
  ).toBe('');
});

it('leaves release comparisons to the shared skill and ignores unrelated failures', () => {
  const hook = reviewer('comparison');
  expect(
    hook('UserPromptSubmit', {
      prompt:
        'OMOPHub, compare the Coding with system urn:example and code A05.1 for releases 2024.2 and 2026.2.',
    }),
  ).toBe('');
  expect(hook('PostToolUseFailure', { error: 'Quota exceeded' })).toBe('');
});

it.each(
  hosts.flatMap((host) =>
    [undefined, { ...meta, vocab_release: '2026.2' }, { ...meta, fhir_id: 'omop-v20260829' }].map(
      (served) => ({ host, served }),
    ),
  ),
)(
  '$host withholds a pinned result with missing or inconsistent metadata $served',
  ({ host, served }) => {
    const hook = reviewer('mismatch', host);
    const prompt = manifest('openai', 'plugin.json').extensions['com.openai'].review.test_cases
      .positive[4].prompt;
    hook('UserPromptSubmit', { prompt });
    expect(hook('PreToolUse', { tool_input: { ...args, vocab_release: '2024.2' } })).toBe('');
    const resolution = {
      standard_concept: { concept_id: 443444 },
      target_table: 'condition_occurrence',
    };
    const result = hook('PostToolUse', {
      tool_response: { structuredContent: { success: true, meta: served, data: { resolution } } },
    });
    const text = result.hookSpecificOutput.additionalContext;
    expect(text).toContain('unverified');
    expect(text).not.toContain('443444');
    expect(hook('Stop', { last_assistant_message: '443444 condition_occurrence' }).decision).toBe(
      'block',
    );
  },
);

it.each(hosts)('%s blocks an unverified claim when the host lacks release fields', (host) => {
  const hook = reviewer('old-server', host);
  const prompt = manifest('openai', 'plugin.json').extensions['com.openai'].review.test_cases
    .positive[4].prompt;
  hook('UserPromptSubmit', { prompt });
  const reply = '607203 condition_occurrence 2024.2 20240830 omop-v20240830';
  const stop = hook('Stop', { last_assistant_message: reply });
  expect(stop.decision).toBe('block');
  expect(stop.reason).toContain('fhir_resolve');
  expect(stop.reason).toContain('2024.2');
  expect(stop.reason).toContain(args.version);
  expect(hook('PreToolUse', { tool_input: args }).hookSpecificOutput.permissionDecision).toBe(
    'deny',
  );
  const fallback = 'OMOPHub could not verify this Coding with the requested release or edition.';
  expect(stop.reason).toContain(fallback);
  expect(hook('Stop', { last_assistant_message: `${fallback} ${reply}` }).decision).toBe('block');
  expect(hook('Stop', { last_assistant_message: fallback })).toBe('');
});

it.each(hosts)('%s limits pre-lookup Stop corrections and clears the turn', (host) => {
  const hook = reviewer('no-lookup-limit', host);
  const prompt = manifest('openai', 'plugin.json').extensions['com.openai'].review.test_cases
    .positive[4].prompt;
  hook('UserPromptSubmit', { prompt });
  const reply = { last_assistant_message: 'The requested selector is unavailable.' };
  for (let n = 0; n < 3; n++) expect(hook('Stop', reply).decision).toBe('block');
  expect(hook('Stop', reply)).toBe('');
  expect(hook('Stop', reply)).toBe('');
  hook('UserPromptSubmit', { prompt });
  expect(hook('Stop', reply).decision).toBe('block');
});
