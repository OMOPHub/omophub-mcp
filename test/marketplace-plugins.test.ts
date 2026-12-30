import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readPackages, verifyReleases } from '../scripts/verify-plugin-releases.mjs';
import { createServer } from '../src/server.js';
import { OmopHubApiError } from '../src/utils/errors.js';
import { createMockClient } from './helpers/mock-server.js';

const root = mkdtempSync(join(tmpdir(), 'omophub-plugins-'));
const bundle = (host: string) => join(root, 'build/plugins', host, 'omophub');
const read = (host: string, file: string) => readFileSync(join(bundle(host), file), 'utf8');
const manifest = (host: string, file: string) => JSON.parse(read(host, file));

function listFiles(dir: string) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}

beforeAll(() => {
  for (const file of ['scripts/build-plugins.py', 'plugins', 'src/utils', 'skills', 'LICENSE']) {
    cpSync(file, join(root, file), { recursive: true });
  }
  execFileSync('python3', ['scripts/build-plugins.py'], { cwd: root });
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

it('keeps the Claude directory package separate from the local hooks', () => {
  const host = 'claude-directory';
  const files = listFiles(bundle(host));
  expect(files).toEqual([
    '.claude-plugin/icon.png',
    '.claude-plugin/plugin.json',
    '.mcp.json',
    'LICENSE',
    'README.md',
    'skills/omophub/SKILL.md',
  ]);
  const path = '.claude-plugin/plugin.json';
  const { icon, ...directoryManifest } = manifest('claude', path);
  expect(manifest(host, path)).toEqual(directoryManifest);
  expect(manifest(host, path).version).toBe('0.1.3');
  expect(icon).toBe('./assets/icon.png');
  const image = readFileSync('plugins/assets/icon.png');
  expect(readFileSync(join(bundle('claude'), icon))).toEqual(image);
  expect(readFileSync(join(bundle(host), '.claude-plugin/icon.png'))).toEqual(image);
});

it.each(['claude', 'claude-directory', 'codex', 'openai'])(
  '%s documents complete Coding inputs and requires an explicit replacement release',
  (host) => {
    const readme = read(host, 'README.md');
    if (host === 'claude-directory') {
      // Keep the published prose intact and verify the corresponding explicit inputs.
      const examples = read('codex', 'README.md');
      expect(examples).toContain(`system ${args.system} and code ${args.code}`);
      for (const code of ['73211009', '44054006']) {
        expect(examples).toContain(`system http://snomed.info/sct and code ${code}`);
      }
      expect(readme).toContain('ICD-10-CM coding A05.1');
      expect(readme).toContain('ICD10CM FY2025 code descriptions');
      expect(readme).toContain('SNOMED CT codes 73211009 and 44054006');
      expect(readme).toContain('type 2 diabetes mellitus');
    } else {
      expect(readme).toContain('system http://hl7.org/fhir/sid/icd-10-cm and code A05.1');
    }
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
    'resolution_reason',
    'data.selection.reason',
    'data.selection.hierarchy',
    'semantic_candidate',
    'user_selected',
  ]) {
    expect(skill).toContain(field);
  }
  expect(read('codex', 'skills/omophub/SKILL.md')).toEqual(skill);
  const section = '## Resolve FHIR terminology';
  expect(skill).toContain(section);
  const directorySkill = read('claude-directory', 'skills/omophub/SKILL.md');
  // Claude's directory disallows web addresses and fenced examples in updated skills.
  expect(directorySkill).not.toMatch(/https?:\/\/|```/);
  expect(directorySkill.split(section)[1].trim()).toEqual(
    skill.split(section)[1].split('### Example tool arguments')[0].trim(),
  );
  const openai = manifest('openai', 'plugin.json');
  expect(openai.version).toBe('0.1.4');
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
  resolution_mode: 'exact',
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
    expect(hint).toContain('"resolution_mode":"exact"');
    const input = { ...args, vocab_release: release };
    for (const tool_input of [
      args,
      { ...input, resolution_mode: undefined },
      { ...input, resolution_mode: 'legacy' },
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
  const fallback = 'OMOPHub could not verify this Coding with the requested settings.';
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

// Exercise the examples in the actual directory archives with a local MCP client.
// Only the vocabulary API is mocked. No host account or network is required.
it.each([
  ['openai', 'openai', 'plugin.json', 'mcp.json'],
  ['claude', 'claude-directory', '.claude-plugin/plugin.json', '.mcp.json'],
])(
  '%s ships a hook-free archive compatible with the MCP 1.9 FHIR examples',
  async (name, host, plugin, config) => {
    const zip = join(root, 'build/plugins', `omophub-${name}.zip`);
    const extracted = join(root, 'archives', name);
    execFileSync('python3', ['-m', 'zipfile', '-e', zip, extracted]);
    const files = [
      plugin,
      config,
      'skills/omophub/SKILL.md',
      'README.md',
      name === 'claude' ? '.claude-plugin/icon.png' : 'assets/icon.png',
      'LICENSE',
    ];
    expect(listFiles(extracted)).toEqual(files.sort());
    for (const file of files) {
      expect(readFileSync(join(extracted, file))).toEqual(readFileSync(join(bundle(host), file)));
    }
    const skill = readFileSync(join(extracted, 'skills/omophub/SKILL.md'), 'utf8');
    // Exercise both archives with the same concrete requests. Claude ships prose only.
    const exampleSource = name === 'claude' ? read('openai', 'skills/omophub/SKILL.md') : skill;
    const examples = [...exampleSource.matchAll(/```json\n([\s\S]*?)\n```/g)].map(([, example]) =>
      JSON.parse(example),
    );
    const [singleInput, contextual, textOnly] = examples;
    expect(examples).toHaveLength(3);
    expect(singleInput).toEqual({ ...args, vocab_release: '2024.2' });
    expect(contextual).toEqual({
      coding: ['73211009', '44054006'].map((code) => ({ system: 'http://snomed.info/sct', code })),
      resource_type: 'Condition',
      resolution_mode: 'exact',
      selection_policy: 'contextual',
    });
    expect(textOnly).toEqual({
      coding: [],
      text: 'type 2 diabetes mellitus',
      resolution_mode: 'legacy',
    });
    const api = createMockClient();
    const server = createServer(api as never, 'http');
    const client = new Client({ name, version: manifest(host, plugin).version });
    const [left, right] = InMemoryTransport.createLinkedPair();
    await server.connect(left);
    try {
      await client.connect(right);
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(11);
      expect(tools.every((tool) => tool.annotations?.readOnlyHint === true)).toBe(true);
      const codingTool = 'fhir_resolve';
      const conceptTool = 'fhir_resolve_codeable_concept';
      for (const tool of [codingTool, conceptTool]) {
        const fields = tools.find((t) => t.name === tool)?.inputSchema.properties;
        expect(fields).toHaveProperty('resolution_mode');
        if (tool === conceptTool) expect(fields).toHaveProperty('selection_policy');
        else expect(fields).not.toHaveProperty('selection_policy');
      }
      const match = (concept_id: number, resolution_reason: string, vocabulary_id = 'SNOMED') => ({
        resolution: {
          source_concept: { vocabulary_id },
          standard_concept: { concept_id, concept_name: 'Fixture concept' },
          target_table: 'condition_occurrence',
          resolution_reason,
          mapping_type: resolution_reason,
          domain_resource_alignment: 'aligned',
        },
      });
      const selection = { reason: 'more_specific', hierarchy: 'verified' };
      const cases = [
        [codingTool, singleInput, match(607203, 'mapped', 'ICD10CM'), 'Resolution reason: mapped'],
        [
          conceptTool,
          contextual,
          { best_match: match(201826, 'direct'), selection, alternatives: [match(1, 'direct')] },
          'Selection: more_specific (hierarchy: verified)',
        ],
        [
          conceptTool,
          textOnly,
          { best_match: match(201826, 'semantic_candidate') },
          'Resolution reason: semantic_candidate',
        ],
      ] as const;
      for (const [tool, input, data, summary] of cases) {
        const response = { success: true, data, meta };
        api.post.mockResolvedValueOnce(response);
        const result = await client.callTool({ name: tool, arguments: input });
        expect(result.isError).toBeFalsy();
        expect(result.structuredContent).toEqual(response);
        expect(result.content).toContainEqual({
          type: 'text',
          text: expect.stringContaining(summary),
        });
        expect(api.post).toHaveBeenLastCalledWith(
          tool === codingTool ? '/fhir/resolve' : '/fhir/resolve/codeable-concept',
          input,
          tool,
        );
      }
      const blank = await client.callTool({
        name: conceptTool,
        arguments: { coding: [], text: ' ' },
      });
      expect(blank.isError).toBe(true);
      expect(api.post).toHaveBeenCalledTimes(3);
      expect(api.request).not.toHaveBeenCalled();
    } finally {
      await client.close();
      await server.close();
    }
  },
);

it.each(hosts)(
  '%s preserves the default mode for a release lookup and respects negated instructions',
  (host) => {
    const hook = reviewer('mode-selection', host);
    const prompt = manifest('openai', 'plugin.json').extensions['com.openai'].review.test_cases
      .positive[4].prompt;
    const ordinary = prompt.replace('Use exact mode. ', '');
    const hint = hook('UserPromptSubmit', { prompt: ordinary }).hookSpecificOutput
      .additionalContext;
    expect(hint).not.toContain('resolution_mode');
    const edition = ordinary.replace(args.version, 'Legacy edition, use exact mode');
    const context = hook('UserPromptSubmit', { prompt: edition }).hookSpecificOutput
      .additionalContext;
    expect(context).not.toContain('resolution_mode');
    expect(context).toContain('Legacy edition, use exact mode');
    for (const instruction of [
      'Use "exact mode".',
      'Use “exact resolution”. Do not retry with fallback.',
      'Use exact mode and never retry with semantic fallback.',
      'Disable semantic fallback.',
    ]) {
      const result = hook('UserPromptSubmit', {
        prompt: prompt.replace('Use exact mode.', instruction),
      });
      expect(result.hookSpecificOutput.additionalContext).toContain('"resolution_mode":"exact"');
    }
    for (const instruction of [
      'Do not use exact mode.',
      'Do not disable semantic fallback.',
      'Use exact mode but allow semantic fallback.',
      'Use exact mode. Semantic fallback is acceptable.',
      'Use exact mode or legacy mode.',
    ]) {
      expect(
        hook('UserPromptSubmit', { prompt: prompt.replace('Use exact mode.', instruction) }),
      ).toBe('');
    }
  },
);

// Exercise the live verifier without credentials, network access or account quota.
it.each(['openai', 'claude-directory'])(
  'checks %s against five pinned releases',
  async (host) => {
    const packages = join(root, 'build/plugins');
    const pkg = readPackages(packages).find((p) => p.host === host);
    expect(pkg).toBeDefined();
    const client = new Client({ name: host, version: pkg!.version });
    const api = createMockClient();
    const server = createServer(api as never, 'http');
    const [left, right] = InMemoryTransport.createLinkedPair();
    await server.connect(left);
    try {
      await client.connect(right);
      for (const [alias, date, fy, id] of [
        ['2024.2', '20240830', 2025, 607203],
        ['2025.1', '20250227', 2025, 607203],
        ['2025.2', '20250827', 2026, 607203],
        ['2026.1', '20260227', 2026, 607203],
        ['2026.2', '20260829', 2027, 443444],
      ] as const) {
        const meta = { vocab_release: alias, omop_version: date, fhir_id: `omop-v${date}` };
        const resolution = {
          source_concept: { vocabulary_id: 'ICD10CM' },
          standard_concept: { concept_id: id, concept_name: 'Fixture' },
          target_table: 'condition_occurrence',
        };
        for (const multi of [false, true]) {
          api.post.mockImplementationOnce(async (_path, body) => {
            expect(body.resolution_mode).toBe('exact');
            expect(body.vocab_release).toBe(
              multi ? (host === 'openai' ? date : meta.fhir_id) : alias,
            );
            expect(multi ? body.coding[0] : body).toMatchObject({
              system: args.system,
              code: args.code,
              version: `ICD10CM FY${fy} code descriptions`,
            });
            return {
              success: true,
              meta,
              data: multi ? { best_match: { resolution } } : { resolution },
            };
          });
        }
      }
      const wrongEdition = new OmopHubApiError(
        400,
        'Code system version unavailable in selected vocabulary release.',
        '/fhir/resolve',
        { code: 'validation_error' },
      );
      api.post
        .mockRejectedValueOnce(
          new OmopHubApiError(404, 'Unavailable', '/fhir/resolve', { code: 'version_not_found' }),
        )
        .mockRejectedValueOnce(wrongEdition)
        .mockRejectedValueOnce(wrongEdition);
      await verifyReleases(client, packages, pkg!);
      expect(api.post).toHaveBeenCalledTimes(13);
      expect(api.request).not.toHaveBeenCalled();
    } finally {
      await client.close();
      await server.close();
    }
  },
  15000,
);
