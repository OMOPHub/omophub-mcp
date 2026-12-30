// The same checks run against an in-memory MCP server in CI and the hosted server with --live.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const endpoint = 'https://mcp.omophub.com/mcp';
const single = 'fhir_resolve';
const multi = 'fhir_resolve_codeable_concept';
const releases = [
  ['2024.2', '20240830', 2025, 607203],
  ['2025.1', '20250227', 2025, 607203],
  ['2025.2', '20250827', 2026, 607203],
  ['2026.1', '20260227', 2026, 607203],
  ['2026.2', '20260829', 2027, 443444],
];

export function readPackages(root) {
  const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));
  const openai = read('openai/omophub/plugin.json');
  const claude = read('claude-directory/omophub/.claude-plugin/plugin.json');
  const example = openai.extensions['com.openai'].review.test_cases.positive.find(
    (item) => item.tools_triggered === single,
  )?.prompt;
  assert.match(example, /Use exact mode/i);
  assert.equal(claude.version, read('claude/omophub/.claude-plugin/plugin.json').version);
  for (const file of [
    'openai/omophub/mcp.json',
    'claude-directory/omophub/.mcp.json',
    'claude/omophub/.mcp.json',
  ]) {
    assert.equal(read(file).mcpServers.omophub.url, endpoint);
  }
  return [
    { host: 'openai', version: openai.version },
    { host: 'claude-directory', version: claude.version, example },
  ];
}

// The directory package has no hooks. Exercise the companion native plugin in isolation.
function claudeHook(root, config, event, name, fields) {
  const script = join(root, 'claude/omophub/hooks/claude-coding.mjs');
  const stdout = execFileSync(process.execPath, [script], {
    env: { CLAUDE_CONFIG_DIR: config },
    encoding: 'utf8',
    input: JSON.stringify({
      hook_event_name: event,
      session_id: 'check',
      tool_name: `mcp__plugin_omophub_omophub__${name}`,
      ...fields,
    }),
  });
  return stdout && JSON.parse(stdout);
}

export async function verifyReleases(client, root, { host, example }, delayMs = 0) {
  const { tools } = await client.listTools();
  for (const name of [single, multi]) {
    const tool = tools.find((t) => t.name === name);
    assert(tool?.annotations?.readOnlyHint, `Missing read-only ${name}`);
    const inputs = tool.inputSchema.properties;
    assert(inputs.resolution_mode.enum.includes('exact'));
    assert(
      inputs.vocab_release &&
        (name === single ? inputs.version : inputs.coding.items.properties.version),
    );
    if (name === multi) assert(inputs.selection_policy.enum.includes('contextual'));
    for (const field of ['vocab_release', 'omop_version', 'fhir_id'])
      assert(tool.outputSchema.properties.meta.properties[field]);
  }
  const source = { system: 'http://hl7.org/fhir/sid/icd-10-cm', code: 'A05.1' };
  const config = mkdtempSync(join(tmpdir(), 'omophub-claude-'));
  const hook = claudeHook.bind(null, root, config);
  const isClaude = host === 'claude-directory';
  async function call(name, args) {
    if (delayMs) await wait(delayMs);
    return client.callTool({ name, arguments: args });
  }
  try {
    for (const [alias, date, fy, expected] of releases) {
      const id = 'omop-v' + date;
      const coding = { ...source, version: `ICD10CM FY${fy} code descriptions` };
      const requests = [
        [single, { ...coding, resource_type: 'Condition', vocab_release: alias }],
        [
          multi,
          { coding: [coding], resource_type: 'Condition', vocab_release: isClaude ? id : date },
        ],
      ];
      for (const [name, input] of requests) {
        const args = { ...input, resolution_mode: 'exact' };
        if (isClaude && name === single) {
          const prompt = example.replace('2024.2', alias).replace('FY2025', 'FY' + fy);
          const hint = hook('UserPromptSubmit', name, { prompt }).hookSpecificOutput
            .additionalContext;
          assert(hint.includes(alias) && hint.includes(coding.version));
          assert(hint.includes('"resolution_mode":"exact"'));
          assert.equal(hook('PreToolUse', name, { tool_input: args }), '');
        }
        const result = await call(name, args);
        assert(
          !result.isError && result.structuredContent?.success,
          `${host} ${alias} ${name} failed`,
        );
        const { meta, data } = result.structuredContent;
        const resolution = (name === single ? data : data.best_match).resolution;
        assert.deepEqual([meta.vocab_release, meta.omop_version, meta.fhir_id], [alias, date, id]);
        assert.equal(resolution.standard_concept.concept_id, expected);
        assert.equal(resolution.target_table, 'condition_occurrence');
        assert(result.content[0].text.includes(`OMOP release ${alias} (${date}, ${id})`));
        if (isClaude && name === single) {
          const output = hook('PostToolUse', name, {
            tool_response: JSON.stringify(result.structuredContent),
          });
          const reply = output.hookSpecificOutput.additionalContext;
          for (const value of [alias, date, id, String(expected), 'condition_occurrence'])
            assert(reply.includes(value));
          assert.equal(hook('Stop', name, { last_assistant_message: reply }), '');
        }
      }
    }
    const wrong = { ...source, version: 'wrong-edition' };
    for (const [name, args, status, field, code] of [
      [single, { ...source, vocab_release: '19990101' }, 404, 'vocab_release', 'VERSION_NOT_FOUND'],
      [single, { ...wrong, vocab_release: '2024.2' }, 400, 'version', 'INVALID_INPUT'],
      [
        multi,
        { coding: [wrong], vocab_release: '2024.2' },
        400,
        'coding[].version',
        'INVALID_INPUT',
      ],
    ]) {
      const result = await call(name, { ...args, resolution_mode: 'exact' });
      assert.equal(result.isError, true, `${host} ${name} accepted an invalid ${field}`);
      const details = JSON.parse(result.content[1].text);
      assert.deepEqual([details.status, details.field, details.error_code], [status, field, code]);
      if (isClaude) {
        const error = result.content.map((b) => b.text).join('\n');
        const output = hook('PostToolUseFailure', name, { error });
        assert(output.hookSpecificOutput.additionalContext.includes(field));
      }
    }
  } finally {
    rmSync(config, { recursive: true, force: true });
  }
}

async function live() {
  assert.deepEqual(process.argv.slice(2), ['--live'], 'Pass --live to make 26 hosted tool calls');
  const key = process.env.OMOPHUB_API_KEY?.trim();
  assert(key, 'Set OMOPHUB_API_KEY for live verification');
  delete process.env.OMOPHUB_API_KEY;
  const root = fileURLToPath(new URL('../build/plugins/', import.meta.url));
  for (const pkg of readPackages(root)) {
    const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
      fetch: (url, init) => fetch(url, { ...init, redirect: 'error' }),
    });
    const client = new Client({ name: `omophub-${pkg.host}-package-check`, version: pkg.version });
    try {
      await client.connect(transport);
      console.log(pkg.host, pkg.version, 'hosted MCP', client.getServerVersion().version);
      await verifyReleases(client, root, pkg, 3200);
      console.log('PASS', pkg.host, 'five releases and three error cases');
    } finally {
      try {
        if (transport.sessionId) await transport.terminateSession();
      } finally {
        await client.close();
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await live();
