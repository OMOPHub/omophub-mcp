import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OmopHubClient } from '../../src/client/api.js';
import { registerMappingTools } from '../../src/tools/mappings.js';
import { OmopHubApiError } from '../../src/utils/errors.js';
import mappingsResponse from '../fixtures/mappings-response.json';
import { createMockClient, createMockServer } from '../helpers/mock-server.js';

describe('map_concept', () => {
  const mockFetch = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch);
    mockFetch.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('maps target_vocabularies to target_vocabulary API param', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => mappingsResponse,
    });

    const client = new OmopHubClient('oh_key', 'https://api.test.com/v1');
    await client.request(
      '/concepts/201826/mappings',
      {
        target_vocabulary: 'ICD10CM',
      },
      'map_concept',
    );

    const [url] = mockFetch.mock.calls[0] as [string];
    const parsed = new URL(url);
    expect(parsed.pathname).toBe('/v1/concepts/201826/mappings');
    expect(parsed.searchParams.get('target_vocabulary')).toBe('ICD10CM');
  });

  it('returns mappings with correct structure', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => mappingsResponse,
    });

    const client = new OmopHubClient('oh_key', 'https://api.test.com/v1');
    const response = await client.request('/concepts/201826/mappings');

    expect(response.success).toBe(true);
    const data = response.data as typeof mappingsResponse.data;
    expect(data.mappings).toHaveLength(2);
    expect(data.source_concept.concept_id).toBe(201826);
  });

  it('handles empty mappings', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          source_concept: {
            concept_id: 999,
            concept_name: 'Test',
            vocabulary_id: 'Test',
            concept_code: '999',
            domain_id: 'Test',
            standard_concept: null,
            concept_class_id: 'Test',
          },
          mappings: [],
          total_mappings: 0,
        },
      }),
    });

    const client = new OmopHubClient('oh_key', 'https://api.test.com/v1');
    const response = await client.request('/concepts/999/mappings');

    const data = response.data as { mappings: unknown[]; total_mappings: number };
    expect(data.mappings).toHaveLength(0);
    expect(data.total_mappings).toBe(0);
  });

  describe('tool handler via mock server', () => {
    it('registers map_concept tool', () => {
      const server = createMockServer();
      const client = createMockClient();
      registerMappingTools(server as never, client as never);

      expect(server.registerTool).toHaveBeenCalledOnce();
      expect(server.tools.has('map_concept')).toBe(true);
    });

    it('calls API and returns formatted content on success', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.request.mockResolvedValueOnce(mappingsResponse);

      registerMappingTools(server as never, client as never);
      const handler = server.tools.get('map_concept')!;

      const result = await handler({ concept_id: 201826 });

      // Pagination is always sent. The handler receives the raw args here rather
      // than Zod-parsed ones, so the ?? defaults in the tool supply page 1 / 100.
      expect(client.request).toHaveBeenCalledWith(
        '/concepts/201826/mappings',
        { page: 1, page_size: 100 },
        'map_concept',
      );
      expect(result.content).toHaveLength(2);
      expect(result.isError).toBeUndefined();
    });

    it('maps target_vocabularies parameter to target_vocabulary', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.request.mockResolvedValueOnce(mappingsResponse);

      registerMappingTools(server as never, client as never);
      const handler = server.tools.get('map_concept')!;

      await handler({ concept_id: 201826, target_vocabularies: 'ICD10CM' });

      expect(client.request).toHaveBeenCalledWith(
        '/concepts/201826/mappings',
        { page: 1, page_size: 100, target_vocabulary: 'ICD10CM' },
        'map_concept',
      );
    });

    it('passes explicit page and page_size through', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.request.mockResolvedValueOnce(mappingsResponse);

      registerMappingTools(server as never, client as never);
      const handler = server.tools.get('map_concept')!;

      await handler({ concept_id: 201826, page: 4, page_size: 200 });

      expect(client.request).toHaveBeenCalledWith(
        '/concepts/201826/mappings',
        { page: 4, page_size: 200 },
        'map_concept',
      );
    });

    // Regression: when the server sends no meta.pagination (a response cached
    // before the API gained it), has_more used to default to false. Combined with
    // a real data.total_mappings that produced a self-contradictory response —
    // "1500 total, 2 returned, nothing more to fetch" — and a client that trusts
    // has_more stops 1498 rows short.
    it('derives has_more from the total when meta.pagination is absent', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.request.mockResolvedValueOnce({
        success: true,
        data: { ...mappingsResponse.data, total_mappings: 1500 },
        // deliberately no meta.pagination
      });

      registerMappingTools(server as never, client as never);
      const handler = server.tools.get('map_concept')!;

      const result = await handler({ concept_id: 201826 });

      const json = JSON.parse(result.content[1].text as string);
      expect(json.total_mappings).toBe(1500);
      expect(json.has_more).toBe(true);
      expect(json.returned_count).toBeLessThan(1500);

      // And the text must say so too, not just the JSON.
      expect(result.content[0].text as string).toContain('1500');
    });

    it('reports has_more false when the total matches what was returned', async () => {
      const server = createMockServer();
      const client = createMockClient();
      const rows = mappingsResponse.data.mappings.length;
      client.request.mockResolvedValueOnce({
        success: true,
        data: { ...mappingsResponse.data, total_mappings: rows },
      });

      registerMappingTools(server as never, client as never);
      const handler = server.tools.get('map_concept')!;

      const json = JSON.parse((await handler({ concept_id: 201826 })).content[1].text as string);
      expect(json.has_more).toBe(false);
    });

    // The point of the whole change: a partial page must announce itself. Showing
    // 100 rows under a bare header reads as the complete set to the model
    // consuming this, which is how an incomplete code list gets built.
    it('surfaces the full total and next page when more mappings exist', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.request.mockResolvedValueOnce({
        ...mappingsResponse,
        meta: {
          pagination: {
            page: 1,
            page_size: 100,
            total_items: 1500,
            total_pages: 15,
            has_next: true,
            has_previous: false,
          },
        },
      });

      registerMappingTools(server as never, client as never);
      const handler = server.tools.get('map_concept')!;

      const result = await handler({ concept_id: 201826 });

      const text = result.content[0].text as string;
      expect(text).toContain('1500');
      expect(text).toContain('page=2');

      const json = JSON.parse(result.content[1].text as string);
      expect(json.total_mappings).toBe(1500);
      expect(json.has_more).toBe(true);
      expect(json.total_pages).toBe(15);
    });

    it('handles empty mappings response', async () => {
      const emptyResponse = {
        success: true,
        data: {
          source_concept: mappingsResponse.data.source_concept,
          mappings: [],
          total_mappings: 0,
        },
      };

      const server = createMockServer();
      const client = createMockClient();
      client.request.mockResolvedValueOnce(emptyResponse);

      registerMappingTools(server as never, client as never);
      const handler = server.tools.get('map_concept')!;

      const result = await handler({ concept_id: 201826 });

      expect(result.content).toHaveLength(2);
      // formatMappings returns "No mappings found" for empty mappings
      expect(result.content[0].text).toContain('No mappings found');
    });

    const codeArgs = {
      vocabulary_id: 'SNOMED',
      concept_code: '44054006',
      target_vocabularies: 'ICD10CM',
    };

    it('resolves a unique exact source before requesting its mappings', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.request
        .mockResolvedValueOnce({ success: true, data: [mappingsResponse.data.source_concept] })
        .mockResolvedValueOnce(mappingsResponse);
      registerMappingTools(server as never, client as never);
      const result = await server.tools.get('map_concept')!(codeArgs);
      expect(client.request.mock.calls).toEqual([
        ['/concepts/by-code/SNOMED/44054006', undefined, 'get_concept_by_code'],
        [
          '/concepts/201826/mappings',
          { page: 1, page_size: 100, target_vocabulary: 'ICD10CM' },
          'map_concept',
        ],
      ]);
      expect(result.structuredContent.source_concept_id).toBe(201826);
      expect(result.structuredContent.mappings).toHaveLength(2);
    });

    it.each([
      { success: false, data: mappingsResponse.data.source_concept },
      { success: true, data: [] },
      { success: true, data: Array(2).fill(mappingsResponse.data.source_concept) },
      {
        success: true,
        data: { ...mappingsResponse.data.source_concept, concept_code: 'different' },
      },
    ])('stops before the mapping read for an unresolved source', async (lookup) => {
      const server = createMockServer();
      const client = createMockClient();
      client.request.mockResolvedValueOnce(lookup);
      registerMappingTools(server as never, client as never);
      const result = await server.tools.get('map_concept')!(codeArgs);
      expect(client.request).toHaveBeenCalledTimes(1);
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toBeUndefined();
    });

    it.each([
      { success: false, data: mappingsResponse.data },
      { success: true, data: {} },
      { success: true, data: { ...mappingsResponse.data, source_concept: { concept_id: 42 } } },
    ])('withholds all targets when the mapping read cannot verify them', async (response) => {
      const server = createMockServer();
      const client = createMockClient();
      client.request
        .mockResolvedValueOnce({ success: true, data: mappingsResponse.data.source_concept })
        .mockResolvedValueOnce(response);
      registerMappingTools(server as never, client as never);
      const result = await server.tools.get('map_concept')!(codeArgs);
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toBeUndefined();
      expect(result.content[0].text).toBe('OMOPHub could not verify the mapping.');
      expect(JSON.parse(result.content[1].text)).toEqual({ error_code: 'UNVERIFIED_MAPPING' });
    });

    it('returns a partial source only after a verified lookup and a monthly limit on mappings', async () => {
      const server = createMockServer();
      const client = createMockClient();
      registerMappingTools(server as never, client as never);
      const handler = server.tools.get('map_concept')!;
      const args = { ...codeArgs, on_monthly_limit: 'return_source' };
      const resetsAt = '2027-02-01T00:00:00.000Z';
      const error = new OmopHubApiError(429, 'quota', '/mappings', {
        code: 'monthly_limit_exceeded',
        resetsAt,
      });
      const lookup = { success: true, data: [mappingsResponse.data.source_concept] };
      client.request.mockResolvedValueOnce(lookup).mockRejectedValueOnce(error);
      const partial = await handler(args);
      expect(partial.isError).toBeFalsy();
      expect(partial.structuredContent).toMatchObject({
        source_concept_id: 201826,
        mapped: null,
        mappings: [],
        mapping_error: { status: 429, error_code: 'MONTHLY_LIMIT_EXCEEDED', resets_at: resetsAt },
        message: `OMOPHub could not verify the mapping. Monthly API call limit reached. The allowance resets at ${resetsAt}.`,
      });
      client.request.mockRejectedValueOnce(error);
      expect((await handler(args)).isError).toBe(true);
      client.request.mockRejectedValueOnce(error);
      expect(
        (await handler({ concept_id: 201826, on_monthly_limit: 'return_source' })).isError,
      ).toBe(true);
      client.request
        .mockResolvedValueOnce(lookup)
        .mockRejectedValueOnce(new OmopHubApiError(429, 'burst', '/mappings'));
      expect((await handler(args)).isError).toBe(true);
    });

    it.each([
      new OmopHubApiError(404, 'Unverified target 123456', '/concepts/201826/mappings'),
      new OmopHubApiError(429, 'Monthly limit', '/concepts/201826/mappings', {
        code: 'monthly_limit_exceeded',
        resetsAt: '2026-12-01T00:00:00.000Z',
      }),
    ])(
      'withholds a target when the source succeeds and the mapping request fails',
      async (error) => {
        const server = createMockServer();
        const client = createMockClient();
        client.request
          .mockResolvedValueOnce({ success: true, data: mappingsResponse.data.source_concept })
          .mockRejectedValueOnce(error);
        registerMappingTools(server as never, client as never);
        const result = await server.tools.get('map_concept')!(codeArgs);
        expect(client.request).toHaveBeenCalledTimes(2);
        expect(result.isError).toBe(true);
        expect(result.structuredContent).toBeUndefined();
        expect(result.content[0].text).toMatch(/^OMOPHub could not verify the mapping/);
        expect(JSON.stringify(result.content)).not.toContain('123456');
        const details = JSON.parse(result.content[1].text);
        if (error.status === 429) {
          expect(details).toEqual({
            error_code: 'MONTHLY_LIMIT_EXCEEDED',
            resets_at: error.info.resetsAt,
            retryable: false,
          });
        } else {
          expect(details).toEqual({ error_code: 'NOT_FOUND' });
        }
      },
    );

    it('returns error content on failure', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.request.mockRejectedValueOnce(new Error('API error'));

      registerMappingTools(server as never, client as never);
      const handler = server.tools.get('map_concept')!;

      const result = await handler({ concept_id: 999 });

      expect(result.isError).toBe(true);
      expect(result.content).toHaveLength(2);
      expect(result.content[0].text).toMatch(/^OMOPHub could not verify the mapping/);
      expect(result.structuredContent).toBeUndefined();
      expect(JSON.parse(result.content[1].text as string)).not.toHaveProperty('mappings');
    });
  });
});
