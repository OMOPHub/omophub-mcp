// Run from the repository root with node --import tsx. Never reads a key or contacts the API.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const fromRepo = createRequire(resolve('package.json'));
const { Client } = fromRepo('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = fromRepo('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = await import(pathToFileURL(resolve('src/server.ts')));
const snapshot = new URL('./tools.json', import.meta.url);
const names = ['get_concept', 'get_concept_by_code', 'map_concept'];
const fixture = JSON.parse(readFileSync('test/fixtures/concept-response.json'));
const source = { ...fixture.data, concept_id: 45571656, vocabulary_id: 'ICD10CM',
  concept_code: 'E11.9', concept_name: 'Type 2 diabetes mellitus without complications',
  standard_concept: null };
const calls = [];
let denyMapping = false;
const api = {
  async request(path, params, tool) {
    calls.push([path, tool]);
    if (path === '/concepts/201826') return fixture;
    if (path === '/concepts/by-code/ICD10CM/E11.9') return { ...fixture, data: source };
    if (path === '/concepts/45571656/mappings' && params.target_vocabulary === 'SNOMED') {
      if (denyMapping) return { success: false };
      return { ...fixture, data: { source_concept: source, total_mappings: 1,
        mappings: [{ ...fixture.data, relationship_id: 'Maps to' }] } };
    }
    throw new Error('Unexpected request');
  },
};
const server = createServer(api, 'http');
const client = new Client({ name: 'copilot-local-test', version: '0.1.0' });
const [a,b] = InMemoryTransport.createLinkedPair();
await server.connect(a);
await client.connect(b);
try {
  const { tools } = await client.listTools();
  const selected = names.map(name => {
    const t = tools.find(t => t.name === name);
    assert.ok(t?.annotations?.readOnlyHint && !t.annotations.destructiveHint);
    assert.ok(t.description && t.inputSchema.type === 'object');
    return { name, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations };
  });
  const call = (name, args) => client.callTool({ name, arguments: args });
  const lookup = await call(names[0], { concept_id: 201826 });
  assert.equal(lookup.structuredContent.concept_id, 201826);
  assert.match(JSON.stringify(lookup.structuredContent), /Type 2 diabetes mellitus/);
  assert.match(JSON.stringify(lookup.structuredContent), /SNOMED/);
  assert.deepEqual(calls.splice(0), [['/concepts/201826', names[0]]]);
  const code = { vocabulary_id: 'ICD10CM', concept_code: 'E11.9' };
  const exact = await call(names[1], code);
  assert.deepEqual(exact.structuredContent.concepts, [source]);
  assert.deepEqual(calls.splice(0), [['/concepts/by-code/ICD10CM/E11.9', names[1]]]);
  for (const fail of [false, true]) {
    denyMapping = fail;
    const mapped = await call(names[2], { ...code, target_vocabularies: 'SNOMED' });
    assert.deepEqual(calls.splice(0), [['/concepts/by-code/ICD10CM/E11.9', names[1]],
      ['/concepts/45571656/mappings', names[2]]]);
    if (fail) {
      assert.equal(mapped.isError, true);
      assert.doesNotMatch(JSON.stringify(mapped), /44054006|201826/);
    } else {
      for (const field of ['Maps to', '44054006', '201826'])
        assert.ok(JSON.stringify(mapped.structuredContent).includes(field), field);
    }
  }
  if (process.argv.includes('--update')) writeFileSync(snapshot, JSON.stringify(selected, null, 2) + '\n');
  assert.deepEqual(JSON.parse(readFileSync(snapshot)), selected);
  console.log('PASS 3 pinned tools. Mock API calls 1 / 1 / 2. Failed mapping withheld target.');
} finally {
  await client.close();
  await server.close();
}
