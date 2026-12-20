import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { registerFhirTools } from '../../src/tools/fhir.js';
import { OmopHubApiError } from '../../src/utils/errors.js';
import { createMockClient, createMockServer } from '../helpers/mock-server.js';

// -- Fixtures ----------------------------------------------------------------

const SNOMED_RESOLVE_RESPONSE = {
  success: true,
  data: {
    input: {
      system: 'http://snomed.info/sct',
      code: '44054006',
      resource_type: 'Condition',
    },
    resolution: {
      vocabulary_id: 'SNOMED',
      source_concept: {
        concept_id: 201826,
        concept_name: 'Type 2 diabetes mellitus',
        vocabulary_id: 'SNOMED',
      },
      standard_concept: {
        concept_id: 201826,
        concept_name: 'Type 2 diabetes mellitus',
        vocabulary_id: 'SNOMED',
      },
      mapping_type: 'direct',
      target_table: 'condition_occurrence',
      domain_resource_alignment: 'aligned',
    },
  },
  meta: {
    request_id: 'test',
    timestamp: '2026-04-10T00:00:00Z',
    vocab_release: '2025.2',
  },
};

const CODEABLE_CONCEPT_RESPONSE = {
  success: true,
  data: {
    input: {
      coding: [
        { system: 'http://snomed.info/sct', code: '44054006' },
        { system: 'http://hl7.org/fhir/sid/icd-10-cm', code: 'E11.9' },
      ],
    },
    best_match: SNOMED_RESOLVE_RESPONSE.data,
    alternatives: [],
    unresolved: [],
  },
};

const ALLERGY_VALUE_RESPONSE = {
  success: true,
  data: {
    input: { system: 'http://snomed.info/sct', code: '294499007' },
    resolution: {
      vocabulary_id: 'SNOMED',
      source_concept: {
        concept_id: 4222295,
        concept_name: 'Allergy to penicillin',
        vocabulary_id: 'SNOMED',
      },
      standard_concept: {
        concept_id: 439224,
        concept_name: 'Allergy to drug',
        vocabulary_id: 'SNOMED',
      },
      value_as_concept: {
        concept_id: 1728416,
        concept_name: 'Penicillin G',
        vocabulary_id: 'RxNorm',
      },
      value_target_field: 'value_as_concept_id',
      mapping_type: 'mapped',
      target_table: 'observation',
      domain_resource_alignment: 'aligned',
    },
  },
};

const UNMAPPED_RESPONSE = {
  success: true,
  data: {
    input: { system: 'http://hl7.org/fhir/sid/icd-10-cm', code: 'E11.9' },
    resolution: {
      vocabulary_id: 'ICD10CM',
      source_concept: {
        concept_id: 45576876,
        concept_name: 'Some non-standard code',
        vocabulary_id: 'ICD10CM',
      },
      standard_concept: {
        concept_id: 0,
        concept_name: 'No matching concept',
        vocabulary_id: '',
      },
      mapping_type: 'unmapped',
      target_table: null,
      domain_resource_alignment: 'not_checked',
    },
  },
};

// -- Tests -------------------------------------------------------------------

describe('FHIR tools', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('preserves release and Coding.version through both schemas and reports the served release', async () => {
    const server = createMockServer();
    const client = createMockClient();
    registerFhirTools(server as never, client as never);
    const coding = {
      system: 'http://snomed.info/sct',
      code: '44054006',
      version: 'native-edition',
    };
    const meta = {
      vocab_release: '2025.2',
      omop_version: '20250827',
      fhir_id: 'omop-v20250827',
    };
    for (const [name, endpoint, input, data] of [
      ['fhir_resolve', '/fhir/resolve', coding, SNOMED_RESOLVE_RESPONSE.data],
      [
        'fhir_resolve_codeable_concept',
        '/fhir/resolve/codeable-concept',
        { coding: [coding] },
        CODEABLE_CONCEPT_RESPONSE.data,
      ],
    ] as const) {
      const config = server.registerTool.mock.calls.find(([id]) => id === name)![1];
      const schema = z.object(config.inputSchema as z.ZodRawShape);
      expect(schema.safeParse({ ...input, vocab_release: ' ' }).success).toBe(false);
      const params = {
        ...input,
        vocab_release: '20250827',
        resolution_mode: 'exact',
        ...(name === 'fhir_resolve_codeable_concept' ? { selection_policy: 'contextual' } : {}),
      };
      client.post.mockClear();
      client.post.mockResolvedValueOnce({ success: true, data, meta });
      const result = await server.tools.get(name)!(schema.parse(params));
      expect(client.post).toHaveBeenCalledTimes(1);
      expect(client.post).toHaveBeenCalledWith(endpoint, params, name);
      expect(client.request).not.toHaveBeenCalled();
      expect(result.structuredContent.data).toEqual(data);
      expect(result.content[0].text).toContain('Type 2 diabetes mellitus');
      expect(result.structuredContent.meta).toEqual(meta);
      expect(result.content[0].text).toContain('OMOP release 2025.2 (20250827, omop-v20250827)');
    }
  });

  it('treats literal null version arguments from hosts as omitted', () => {
    const server = createMockServer();
    registerFhirTools(server as never, createMockClient() as never);
    const config = server.registerTool.mock.calls.find(([id]) => id === 'fhir_resolve')![1];
    const schema = z.object(config.inputSchema as z.ZodRawShape);
    const parsed = schema.parse({
      code: '44054006',
      version: 'null',
      vocab_release: 'null',
    });
    expect(parsed.version).toBeUndefined();
    expect(parsed.vocab_release).toBeUndefined();
  });

  it.each([
    [404, 'version_not_found', 'Vocabulary release not found.', 'vocab_release'],
    [410, 'version_archived', 'Vocabulary release has been archived.', 'vocab_release'],
    [
      400,
      'validation_error',
      'Code system version unavailable in selected vocabulary release.',
      'version',
    ],
  ] as const)(
    'reports release errors without suggesting a different concept (%i)',
    async (status, code, message, field) => {
      const server = createMockServer();
      const client = createMockClient();
      registerFhirTools(server as never, client as never);
      client.post.mockRejectedValueOnce(
        new OmopHubApiError(status, message, '/fhir/resolve', { code }),
      );
      const output = await server.tools.get('fhir_resolve')!({
        code: 'A05.1',
        vocab_release: '2024.2',
      });
      expect(output.isError).toBe(true);
      expect(JSON.parse(output.content[1].text)).toMatchObject({
        status,
        field,
      });
      expect(output.content[0].text).not.toContain('search_concepts');
      expect(client.post).toHaveBeenCalledTimes(1);
    },
  );

  it('points to the nested coding version for a CodeableConcept edition mismatch', async () => {
    const server = createMockServer();
    const client = createMockClient();
    registerFhirTools(server as never, client as never);
    client.post.mockRejectedValueOnce(
      new OmopHubApiError(
        400,
        'Code system version is unavailable in the selected vocabulary release',
        '/fhir/resolve-codeable-concept',
        { code: 'validation_error' },
      ),
    );
    const output = await server.tools.get('fhir_resolve_codeable_concept')!({
      coding: [{ code: 'A05.1', version: 'wrong-edition' }],
      vocab_release: '2024.2',
    });
    expect(output.isError).toBe(true);
    expect(JSON.parse(output.content[1].text)).toMatchObject({
      status: 400,
      field: 'coding[].version',
    });
  });

  it('registers both FHIR tools', () => {
    const server = createMockServer();
    const client = createMockClient();
    registerFhirTools(server as never, client as never);

    expect(server.registerTool).toHaveBeenCalledTimes(2);
    expect(server.tools.has('fhir_resolve')).toBe(true);
    expect(server.tools.has('fhir_resolve_codeable_concept')).toBe(true);
  });

  // -- fhir_resolve -----------------------------------------------------------

  describe('fhir_resolve', () => {
    it('calls POST /fhir/resolve with correct body and returns text + JSON', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.post.mockResolvedValueOnce(SNOMED_RESOLVE_RESPONSE);

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve')!;

      const result = await handler({
        system: 'http://snomed.info/sct',
        code: '44054006',
        resource_type: 'Condition',
      });

      expect(client.post).toHaveBeenCalledWith(
        '/fhir/resolve',
        expect.objectContaining({
          system: 'http://snomed.info/sct',
          code: '44054006',
          resource_type: 'Condition',
        }),
        'fhir_resolve',
      );
      expect(result.content[0].text.split('\n')[0]).toBe(
        'The standard OMOP concept is 201826 and the CDM table is condition_occurrence.',
      );
      expect(result.content).toHaveLength(2);
      expect(result.content[0].text).toContain('Type 2 diabetes mellitus');
      expect(result.content[0].text).toContain('condition_occurrence');
      expect(result.isError).toBeUndefined();
    });

    it('forwards on_unmapped to the request body', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.post.mockResolvedValueOnce(SNOMED_RESOLVE_RESPONSE);

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve')!;

      await handler({
        system: 'http://snomed.info/sct',
        code: '44054006',
        on_unmapped: 'sentinel',
      });

      expect(client.post).toHaveBeenCalledWith(
        '/fhir/resolve',
        expect.objectContaining({ on_unmapped: 'sentinel' }),
        'fhir_resolve',
      );
    });

    it('surfaces value_as_concept (Maps to value) in the formatted output', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.post.mockResolvedValueOnce(ALLERGY_VALUE_RESPONSE);

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve')!;

      const result = await handler({
        system: 'http://snomed.info/sct',
        code: '294499007',
      });

      expect(result.content[0].text).toContain('Allergy to drug');
      expect(result.content[0].text).toContain('Value concept: Penicillin G (1728416)');
      expect(result.content[0].text).toContain('value_as_concept_id');
    });

    it('presents concept_id 0 as unmapped, not a successful resolution', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.post.mockResolvedValueOnce(UNMAPPED_RESPONSE);

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve')!;

      const result = await handler({
        system: 'http://hl7.org/fhir/sid/icd-10-cm',
        code: 'E11.9',
      });

      expect(result.content[0].text).toContain('Unmapped');
      expect(result.content[0].text).not.toContain('Resolved:');
    });

    it('includes quality and recommendations when requested', async () => {
      const server = createMockServer();
      const client = createMockClient();
      const recsResponse = {
        ...SNOMED_RESOLVE_RESPONSE,
        data: {
          ...SNOMED_RESOLVE_RESPONSE.data,
          resolution: {
            ...SNOMED_RESOLVE_RESPONSE.data.resolution,
            mapping_quality: 'high',
            similarity_score: 0.95,
            recommendations: [
              {
                concept_id: 4193704,
                concept_name: 'Hyperglycemia',
                relationship_id: 'Has finding',
              },
            ],
          },
        },
      };
      client.post.mockResolvedValueOnce(recsResponse);

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve')!;

      const result = await handler({
        system: 'http://snomed.info/sct',
        code: '44054006',
        include_recommendations: true,
        include_quality: true,
      });

      expect(client.post).toHaveBeenCalledWith(
        '/fhir/resolve',
        expect.objectContaining({
          include_recommendations: true,
          include_quality: true,
        }),
        'fhir_resolve',
      );
      expect(result.content[0].text).toContain('Quality: high');
      expect(result.content[0].text).toContain('Hyperglycemia');
      expect(result.content[0].text).toContain('0.95');
    });

    it('omits undefined optional params from the body', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.post.mockResolvedValueOnce(SNOMED_RESOLVE_RESPONSE);

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve')!;

      await handler({ system: 'http://snomed.info/sct', code: '44054006' });

      const body = client.post.mock.calls[0][1] as Record<string, unknown>;
      expect(body.system).toBe('http://snomed.info/sct');
      expect(body.code).toBe('44054006');
      // Falsy/default booleans should not be in the body
      expect(body.include_recommendations).toBeUndefined();
      expect(body.include_quality).toBeUndefined();
      expect(body.resource_type).toBeUndefined();
    });

    it('handles missing resolution data gracefully', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.post.mockResolvedValueOnce({ success: true, data: {} });

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve')!;

      const result = await handler({ display: 'something' });

      expect(result.content[0].text).toContain('Resolution failed');
    });

    it('returns error content on API failure', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.post.mockRejectedValueOnce(new Error('API error'));

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve')!;

      const result = await handler({ system: 'http://bad.uri', code: '123' });

      expect(result.isError).toBe(true);
      expect(result.content).toHaveLength(2);
    });
  });

  // -- fhir_resolve_codeable_concept ------------------------------------------

  describe('fhir_resolve_codeable_concept', () => {
    it('calls POST /fhir/resolve/codeable-concept and returns best_match text', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.post.mockResolvedValueOnce(CODEABLE_CONCEPT_RESPONSE);

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve_codeable_concept')!;

      const result = await handler({
        coding: [
          { system: 'http://snomed.info/sct', code: '44054006' },
          { system: 'http://hl7.org/fhir/sid/icd-10-cm', code: 'E11.9' },
        ],
        resource_type: 'Condition',
      });

      expect(client.post).toHaveBeenCalledWith(
        '/fhir/resolve/codeable-concept',
        expect.objectContaining({
          coding: expect.any(Array),
          resource_type: 'Condition',
        }),
        'fhir_resolve_codeable_concept',
      );
      expect(result.content[0].text).toContain('Best match');
      expect(result.content[0].text).toContain('Type 2 diabetes mellitus');
    });

    it('forwards on_unmapped to the request body', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.post.mockResolvedValueOnce(CODEABLE_CONCEPT_RESPONSE);

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve_codeable_concept')!;

      await handler({
        coding: [{ system: 'http://snomed.info/sct', code: '44054006' }],
        on_unmapped: 'sentinel',
      });

      expect(client.post).toHaveBeenCalledWith(
        '/fhir/resolve/codeable-concept',
        expect.objectContaining({ on_unmapped: 'sentinel' }),
        'fhir_resolve_codeable_concept',
      );
    });

    it('passes text fallback and enrichment flags', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.post.mockResolvedValueOnce(CODEABLE_CONCEPT_RESPONSE);

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve_codeable_concept')!;

      await handler({
        coding: [{ system: 'http://loinc.org', code: '99999-9' }],
        text: 'Blood Sugar',
        include_recommendations: true,
      });

      const body = client.post.mock.calls[0][1] as Record<string, unknown>;
      expect(body.text).toBe('Blood Sugar');
      expect(body.include_recommendations).toBe(true);
    });

    it.each([
      { coding: [{ system: 'http://loinc.org', code: '99999-9' }] },
      { coding: [], text: 'unmatched example' },
    ])('handles null best_match gracefully for %j', async (input) => {
      const server = createMockServer();
      const client = createMockClient();
      client.post.mockResolvedValueOnce({
        success: true,
        data: { best_match: null, alternatives: [], unresolved: [] },
      });

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve_codeable_concept')!;

      const result = await handler(input);
      expect(result.content[0].text).toContain(
        'No resolution found for the supplied coding or text.',
      );
    });

    it('presents a concept_id 0 best_match as unmapped, not a best match', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.post.mockResolvedValueOnce({
        success: true,
        data: {
          best_match: UNMAPPED_RESPONSE.data,
          alternatives: [],
          unresolved: [],
        },
      });

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve_codeable_concept')!;

      const result = await handler({
        coding: [{ system: 'http://hl7.org/fhir/sid/icd-10-cm', code: 'E11.9' }],
        on_unmapped: 'sentinel',
      });

      expect(result.content[0].text).toContain('Unmapped');
      expect(result.content[0].text).not.toContain('Best match');
    });

    it('returns error content on API failure', async () => {
      const server = createMockServer();
      const client = createMockClient();
      client.post.mockRejectedValueOnce(new Error('forbidden'));

      registerFhirTools(server as never, client as never);
      const handler = server.tools.get('fhir_resolve_codeable_concept')!;

      const result = await handler({
        coding: [{ system: 'http://www.ama-assn.org/go/cpt', code: '99213' }],
      });

      expect(result.isError).toBe(true);
      expect(result.content).toHaveLength(2);
    });

    it('rejects coding entries with empty or whitespace-only system/code', () => {
      const server = createMockServer();
      const client = createMockClient();
      registerFhirTools(server as never, client as never);

      // The MCP SDK validates tool input against this Zod shape before the
      // handler runs. The mock discards the shape, so rebuild it from the
      // recorded server.tool(name, desc, shape, handler) call to test it.
      const call = server.registerTool.mock.calls.find(
        (c) => c[0] === 'fhir_resolve_codeable_concept',
      )!;
      const schema = z.object(call[1].inputSchema as z.ZodRawShape);

      // Empty or whitespace-only system/code must fail validation.
      expect(schema.safeParse({ coding: [{ system: '', code: '44054006' }] }).success).toBe(false);
      expect(
        schema.safeParse({
          coding: [{ system: 'http://snomed.info/sct', code: '' }],
        }).success,
      ).toBe(false);
      expect(schema.safeParse({ coding: [{ system: '   ', code: '44054006' }] }).success).toBe(
        false,
      );

      // A well-formed coding still passes.
      expect(
        schema.safeParse({
          coding: [{ system: 'http://snomed.info/sct', code: '44054006' }],
        }).success,
      ).toBe(true);
    });
  });
});

it('reports selection evidence in both text and structured output', async () => {
  const server = createMockServer(),
    client = createMockClient();
  registerFhirTools(server as never, client as never);
  const selection = { reason: 'more_specific', hierarchy: 'verified' };
  client.post.mockResolvedValueOnce({
    ...CODEABLE_CONCEPT_RESPONSE,
    data: { ...CODEABLE_CONCEPT_RESPONSE.data, selection },
  });
  const output = await server.tools.get('fhir_resolve_codeable_concept')!({
    coding: [{ system: 'http://snomed.info/sct', code: '44054006' }],
    selection_policy: 'contextual',
  });
  expect(output.structuredContent.data.selection).toEqual(selection);
  expect(output.content[0].text).toContain('more_specific');
  expect(output.content[0].text).toContain('verified');
});

it('rejects empty or blank CodeableConcept input before calling the API', async () => {
  const server = createMockServer();
  const client = createMockClient();
  registerFhirTools(server as never, client as never);
  const resolve = server.tools.get('fhir_resolve_codeable_concept')!;
  for (const text of [undefined, '   ']) {
    const result = await resolve({ coding: [], text });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Provide at least one coding or text');
    expect(JSON.parse(result.content[1].text).error.code).toBe('missing_input');
  }
  expect(client.post).not.toHaveBeenCalled();
});

it('forwards a text-only CodeableConcept and reports the resolution reason in both tools', async () => {
  const server = createMockServer();
  const client = createMockClient();
  registerFhirTools(server as never, client as never);
  const match = {
    ...SNOMED_RESOLVE_RESPONSE.data,
    resolution: {
      ...SNOMED_RESOLVE_RESPONSE.data.resolution,
      resolution_reason: 'semantic_candidate',
    },
  };
  client.post.mockResolvedValueOnce({ success: true, data: match });
  const single = await server.tools.get('fhir_resolve')!({ display: 'diabetes' });
  expect(single.content[0].text).toContain('Resolution reason: semantic_candidate');
  client.post.mockResolvedValueOnce({
    success: true,
    data: { ...CODEABLE_CONCEPT_RESPONSE.data, best_match: match },
  });
  const input = { coding: [], text: 'diabetes', resolution_mode: 'legacy' };
  const tool = 'fhir_resolve_codeable_concept';
  const concept = await server.tools.get(tool)!(input);
  expect(client.post).toHaveBeenLastCalledWith('/fhir/resolve/codeable-concept', input, tool);
  expect(concept.content[0].text).toContain('Resolution reason: semantic_candidate');
  expect(concept.structuredContent.data.best_match).toEqual(match);
});

it('retains the IG map and advisory for administrative codings in both summaries', async () => {
  const server = createMockServer(),
    client = createMockClient();
  registerFhirTools(server as never, client as never);
  const input = { system: 'http://terminology.hl7.org/CodeSystem/admit-source', code: 'emd' };
  const resolution = {
    ...SNOMED_RESOLVE_RESPONSE.data.resolution,
    vocabulary_id: 'CMS Place of Service',
    source_concept: { concept_id: 0, vocabulary_id: '' },
    standard_concept: {
      concept_id: 8870,
      concept_name: 'Emergency Room - Hospital',
      vocabulary_id: 'CMS Place of Service',
    },
    concept_map_id: 'EncounterAdmitSource',
    mapping_note: 'Check visit context',
  };
  const match = { input, resolution };
  const meta = { vocab_release: '2024.2', omop_version: '20240830', fhir_id: 'omop-v20240830' };
  for (const single of [true, false]) {
    const response = {
      success: true,
      meta,
      data: single ? match : { best_match: match, alternatives: [], unresolved: [] },
    };
    client.post.mockResolvedValueOnce(response);
    const out = await server.tools.get(single ? 'fhir_resolve' : 'fhir_resolve_codeable_concept')!(
      single ? input : { coding: [input] },
    );
    expect(out.structuredContent).toEqual(response);
    expect(out.content[0].text).toContain('CMS Place of Service');
    expect(out.content[0].text).toContain('Via IG ConceptMap: EncounterAdmitSource');
    expect(out.content[0].text).toContain('Note: Check visit context');
    expect(out.content[0].text).toContain('OMOP release 2024.2');
  }
});

it('normalizes native FHIR selection flags and checks the API limits on both coding shapes', async () => {
  const server = createMockServer();
  const client = createMockClient();
  registerFhirTools(server as never, client as never);
  const schema = (name: string) =>
    z.object(
      server.registerTool.mock.calls.find(([id]) => id === name)![1].inputSchema as z.ZodRawShape,
    );
  const single = schema('fhir_resolve');
  const name = 'fhir_resolve_codeable_concept';
  const multiple = schema(name);
  const coding = { system: 'x'.repeat(512), code: '0'.repeat(128) };
  expect(single.parse(coding)).toMatchObject(coding);
  const padded = { system: ` ${coding.system} `, code: ` ${coding.code} ` };
  expect(
    single.parse({
      ...padded,
      vocabulary_id: ' SNOMED ',
      display: ' test ',
      resource_type: ' Condition ',
    }),
  ).toMatchObject({
    ...coding,
    vocabulary_id: 'SNOMED',
    display: 'test',
    resource_type: 'Condition',
  });
  expect(multiple.parse({ coding: [padded] })).toMatchObject({ coding: [coding] });
  const vocabulary = { code: '001', vocabulary_id: 'v'.repeat(64) };
  expect(single.parse(vocabulary)).toMatchObject(vocabulary);
  expect(single.safeParse({ ...vocabulary, vocabulary_id: 'v'.repeat(65) }).success).toBe(false);
  for (const invalid of [
    { ...coding, system: 'x'.repeat(513) },
    { ...coding, code: '1'.repeat(129) },
  ]) {
    expect(single.safeParse(invalid).success).toBe(false);
    expect(multiple.safeParse({ coding: [invalid] }).success).toBe(false);
  }
  for (const flag of [true, false]) {
    client.post.mockClear().mockResolvedValueOnce(CODEABLE_CONCEPT_RESPONSE);
    const input = multiple.parse({ coding: [{ ...coding, userSelected: flag }] });
    const aliases = { ...coding, userSelected: flag, user_selected: flag };
    expect(multiple.parse({ coding: [aliases] })).toEqual(input);
    await server.tools.get(name)!(input);
    expect(client.post).toHaveBeenCalledExactlyOnceWith(
      '/fhir/resolve/codeable-concept',
      { coding: [{ ...coding, user_selected: flag }] },
      name,
    );
  }
  expect(
    multiple.safeParse({ coding: [{ ...coding, userSelected: true, user_selected: false }] })
      .success,
  ).toBe(false);
});
