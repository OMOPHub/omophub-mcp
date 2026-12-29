import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, it, onTestFinished } from 'vitest';
import { createServer } from '../src/server.js';
import concept from './fixtures/concept-response.json';
import hierarchy from './fixtures/hierarchy-response.json';
import mappings from './fixtures/mappings-response.json';
import relationships from './fixtures/relationships-response.json';
import search from './fixtures/search-response.json';
import semantic from './fixtures/semantic-search-response.json';
import similar from './fixtures/similar-response.json';
import { createMockClient } from './helpers/mock-server.js';

const concept_id = String(concept.data.concept_id);
const path = `/concepts/${concept_id}`;

async function connect() {
  const api = createMockClient();
  const server = createServer(api as never, 'http');
  const client = new Client({ name: 'numeric-arguments', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  onTestFinished(async () => {
    await client.close();
    await server.close();
  });
  await server.connect(left);
  await client.connect(right);
  return { api, client };
}

it('accepts digit strings for concept lookups, mappings and overview limits', async () => {
  const { api, client } = await connect();
  api.request
    .mockResolvedValueOnce(concept)
    .mockResolvedValueOnce(mappings)
    .mockResolvedValueOnce(concept)
    .mockResolvedValueOnce(hierarchy)
    .mockResolvedValueOnce(relationships);
  for (const name of ['get_concept', 'map_concept']) {
    const result = await client.callTool({ name, arguments: { concept_id } });
    expect(result.isError, name).toBeFalsy();
  }
  const result = await client.callTool({
    name: 'explore_concept',
    arguments: { concept_id, hierarchy_levels: '5', mappings_page_size: '200' },
  });
  expect(result.isError).toBeFalsy();
  expect(api.request.mock.calls).toEqual([
    [path, undefined, 'get_concept'],
    [`${path}/mappings`, { page: 1, page_size: 100 }, 'map_concept'],
    [path, {}, 'explore_concept'],
    [`${path}/hierarchy`, { max_levels: 5 }, 'explore_concept'],
    [
      `${path}/relationships`,
      { relationship_ids: 'Maps to,Mapped from', page_size: 200 },
      'explore_concept',
    ],
  ]);
});

it('forwards numeric search arguments and preserves zero and fractional thresholds', async () => {
  const { api, client } = await connect();
  api.request.mockResolvedValue(semantic);
  api.post.mockResolvedValue(similar);
  for (const threshold of ['0', '0.75', '1.0', 0.25]) {
    const search = await client.callTool({
      name: 'semantic_search',
      arguments: { query: 'heart attack', threshold, page_size: '100' },
    });
    expect(search.isError).toBeFalsy();
    expect(api.request).toHaveBeenLastCalledWith(
      '/search/semantic',
      { query: 'heart attack', threshold: Number(threshold), page_size: 100 },
      'semantic_search',
    );
    const matches = await client.callTool({
      name: 'find_similar_concepts',
      arguments: { concept_id, similarity_threshold: threshold, page: '2', page_size: '1000' },
    });
    expect(matches.isError).toBeFalsy();
    expect(api.post).toHaveBeenLastCalledWith(
      '/search/similar',
      expect.objectContaining({
        concept_id: Number(concept_id),
        similarity_threshold: Number(threshold),
        page: 2,
        page_size: 1000,
      }),
      'find_similar_concepts',
    );
  }
});

it.each(['explore_concept', 'get_hierarchy'])(
  '%s rejects URL and path strings before making any API request',
  async (name) => {
    const { api, client } = await connect();
    for (const concept_id of ['https://example.test', '//example.test', '123/456', '123?x=1']) {
      const result = await client.callTool({ name, arguments: { concept_id } });
      expect(result.isError, concept_id).toBe(true);
    }
    expect(api.request).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  },
);

it('rejects invalid numbers before any API calls', async () => {
  const { api, client } = await connect();
  const id = { concept_id: concept.data.concept_id };
  const query = { query: 'heart attack' };
  for (const [name, base, field, invalid] of [
    ['search_concepts', query, 'page', [1.5, '10001']],
    ['search_concepts', query, 'page_size', [0, '101', 1.5]],
    ['get_hierarchy', {}, 'concept_id', ['0', '2147483648', 1.5]],
    ['get_hierarchy', id, 'max_levels', ['0', '21', 1.5]],
    ['get_hierarchy', id, 'max_results', ['0', '201', 1.5]],
    ['get_concept', {}, 'concept_id', ['0', '1.5', '2147483648', '9007199254740992']],
    ['map_concept', {}, 'concept_id', ['-1', '1e2', true]],
    ['explore_concept', {}, 'concept_id', ['2147483648', 1.5]],
    ['explore_concept', id, 'hierarchy_levels', ['0', '6', '1.5']],
    ['explore_concept', id, 'mappings_page_size', ['201', 1.5]],
    ['find_similar_concepts', {}, 'concept_id', ['0', '1.5', '9007199254740992']],
    ['find_similar_concepts', id, 'page', ['0', '2.5', '9007199254740992']],
    ['find_similar_concepts', id, 'page_size', ['1001', '1e2']],
    ['semantic_search', query, 'page_size', ['101', '1.5']],
    [
      'semantic_search',
      query,
      'threshold',
      ['', '  ', '1.01', '1.00000000000000001', '0x1', '1e-1', false],
    ],
    ['find_similar_concepts', id, 'similarity_threshold', ['-0.1', 'NaN', 'Infinity', 1.01]],
  ] as const) {
    for (const value of invalid) {
      const result = await client.callTool({ name, arguments: { ...base, [field]: value } });
      expect(result.isError, `${name} ${field}=${value}`).toBe(true);
    }
  }
  expect(api.request).not.toHaveBeenCalled();
  expect(api.post).not.toHaveBeenCalled();
});

it('keeps numeric bounds visible to clients in tools/list', async () => {
  const { client } = await connect();
  const { tools } = await client.listTools();
  const properties = (name: string) =>
    tools.find((tool) => tool.name === name)?.inputSchema.properties;
  const threshold = { type: 'number', minimum: 0, maximum: 1 };
  expect(properties('search_concepts')).toMatchObject({
    page: { type: 'integer', minimum: 1, maximum: 10000 },
    page_size: { type: 'integer', minimum: 1, maximum: 100 },
  });
  expect(properties('get_hierarchy')).toMatchObject({
    concept_id: { type: 'integer', minimum: 1, maximum: 2147483647 },
    max_levels: { type: 'integer', minimum: 1, maximum: 20 },
    max_results: { type: 'integer', minimum: 1, maximum: 200 },
  });
  expect(properties('find_similar_concepts')).toMatchObject({
    similarity_threshold: threshold,
    page: { type: 'integer', minimum: 1 },
    page_size: { type: 'integer', minimum: 1, maximum: 1000 },
  });
  expect(properties('semantic_search')).toMatchObject({
    threshold,
    page_size: { type: 'integer', minimum: 1, maximum: 100 },
  });
  expect(properties('explore_concept')).toMatchObject({
    concept_id: { type: 'integer', minimum: 1, maximum: 2147483647 },
    hierarchy_levels: { type: 'integer', minimum: 1, maximum: 5 },
    mappings_page_size: { type: 'integer', minimum: 1, maximum: 200 },
  });
});

it('accepts the basic search and hierarchy limits as digit strings', async () => {
  const { api, client } = await connect();
  api.request.mockResolvedValueOnce(search).mockResolvedValueOnce(hierarchy);
  const result = await client.callTool({
    name: 'search_concepts',
    arguments: { query: 'test', page: '10000', page_size: '100' },
  });
  expect(result.isError).toBeFalsy();
  expect(api.request).toHaveBeenLastCalledWith(
    '/search/concepts',
    { query: 'test', page: 10000, page_size: 100 },
    'search_concepts',
  );
  const tree = await client.callTool({
    name: 'get_hierarchy',
    arguments: { concept_id, direction: 'down', max_levels: '20', max_results: '200' },
  });
  expect(tree.isError).toBeFalsy();
  expect(api.request).toHaveBeenLastCalledWith(
    `${path}/descendants`,
    { max_levels: 20, page_size: 200 },
    'get_hierarchy',
  );
});
