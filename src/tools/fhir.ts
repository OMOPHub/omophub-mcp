import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { OmopHubClient } from '../client/api.js';
import { resolveClient } from '../client/resolve.js';
import type { ApiResponse } from '../client/types.js';
import { formatErrorForMcp } from '../utils/errors.js';
import {
  booleanArgument,
  containsRecordFields,
  formattedResult,
  readOnlyTool,
  recordInputError,
  terminologyRecord,
} from './contract.js';

interface FhirResolution {
  vocabulary_id: string | null;
  source_concept: {
    concept_id: number;
    concept_name: string;
    vocabulary_id: string;
  };
  standard_concept: {
    concept_id: number;
    concept_name: string;
    vocabulary_id: string;
  };
  // Value concept for composite source concepts decomposed via `Maps to value`
  // (HL7 FHIR-to-OMOP IG Value-as-Concept pattern).
  value_as_concept?: {
    concept_id: number;
    concept_name: string;
    vocabulary_id: string;
  };
  value_target_field?: string;
  resolution_reason?: string;
  mapping_type: string;
  target_table: string | null;
  domain_resource_alignment: string;
  similarity_score?: number;
  mapping_quality?: string;
  recommendations?: Array<{
    concept_id: number;
    concept_name: string;
    relationship_id: string;
  }>;
  // Set when a FHIR administrative code resolved via an IG ConceptMap.
  concept_map_id?: string;
  mapping_note?: string;
}

interface FhirResolveResponse {
  input: Record<string, unknown>;
  resolution: FhirResolution;
}

interface FhirCodeableConceptResponse {
  input: Record<string, unknown>;
  selection?: { reason: string; hierarchy: string };
  best_match: FhirResolveResponse | null;
  alternatives: FhirResolveResponse[];
  unresolved: Array<Record<string, unknown>>;
}

// Some hosts send the literal string "null" for omitted Coding fields.
const omittedCodingArgument = z.literal('null').transform(() => undefined);
const codingText = (limit: number) =>
  z
    .string()
    .trim()
    .max(limit)
    .transform((value) => (value === 'null' ? undefined : value))
    .optional();
const codingFlag = booleanArgument.or(omittedCodingArgument).default(false);

// Accept the FHIR JSON spelling at the boundary. Publish only the API spelling.
function codeableCoding<T extends z.ZodRawShape>(shape: T) {
  return z.preprocess((value, ctx) => {
    if (!value || typeof value !== 'object' || !('userSelected' in value)) return value;
    const { userSelected, ...coding } = value;
    if ('user_selected' in coding && coding.user_selected !== userSelected) {
      ctx.issues.push({
        code: 'custom',
        message: 'Conflicting userSelected and user_selected values',
        input: value,
      });
      return z.NEVER;
    }
    return { ...coding, user_selected: userSelected };
  }, z.object(shape));
}

const releaseInput = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .transform((value) => (value === 'null' ? undefined : value))
  .optional()
  .describe(
    'OMOP vocabulary release alias, YYYYMMDD date or omop-vYYYYMMDD ID. Omit for the default release.',
  );
const codingVersion = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .transform((value) => (value === 'null' ? undefined : value))
  .optional()
  .describe('Exact Coding.version of this source terminology within the selected release.');
const fhirOutput = z.looseObject({
  success: z.boolean(),
  data: terminologyRecord.optional(),
  meta: z
    .looseObject({
      vocab_release: z.string().optional(),
      omop_version: z.string().optional(),
      fhir_id: z.string().optional(),
    })
    .optional(),
});

function withRelease(text: string, meta: ApiResponse<unknown>['meta']): string {
  if (!meta?.vocab_release) return text;
  const details = [meta.omop_version, meta.fhir_id].filter(Boolean).join(', ');
  return `${text}\nOMOP release ${meta.vocab_release}${details ? ` (${details})` : ''}`;
}

function mappingDetails(res: FhirResolution): string[] {
  const lines: string[] = [];
  if (res.concept_map_id) lines.push(`Via IG ConceptMap: ${res.concept_map_id}`);
  if (res.mapping_note) lines.push(`Note: ${res.mapping_note}`);
  return lines;
}

function formatResolution(res: FhirResolution): string {
  // concept_id 0 is the OMOP "no matching concept" sentinel — surface it as
  // unmapped rather than presenting it as a successful resolution.
  const header =
    res.standard_concept.concept_id === 0
      ? 'Unmapped: no OMOP standard concept (concept_id 0) for this input'
      : `Resolved: ${res.standard_concept.concept_name} (ID: ${res.standard_concept.concept_id})`;
  const lines = [
    ...(res.standard_concept.concept_id > 0 && res.target_table
      ? [
          `The standard OMOP concept is ${res.standard_concept.concept_id} and the CDM table is ${res.target_table}.`,
        ]
      : []),
    header,
    `Vocabulary: ${res.vocabulary_id ?? 'N/A'} | Type: ${res.mapping_type}`,
    `Target table: ${res.target_table ?? 'unknown'} | Alignment: ${res.domain_resource_alignment}`,
  ];
  if (res.resolution_reason) lines.push(`Resolution reason: ${res.resolution_reason}`);
  if (res.similarity_score !== undefined) {
    lines.push(`Similarity: ${res.similarity_score.toFixed(2)}`);
  }
  if (res.mapping_quality) {
    lines.push(`Quality: ${res.mapping_quality}`);
  }
  if (res.value_as_concept) {
    lines.push(
      `Value concept: ${res.value_as_concept.concept_name} (${res.value_as_concept.concept_id}) → ${res.value_target_field ?? 'value_as_concept_id'}`,
    );
  }
  lines.push(...mappingDetails(res));
  if (res.recommendations && res.recommendations.length > 0) {
    lines.push(`Recommendations (${res.recommendations.length}):`);
    for (const rec of res.recommendations.slice(0, 5)) {
      lines.push(`  - ${rec.concept_name} (${rec.concept_id}) via ${rec.relationship_id}`);
    }
  }
  return lines.join('\n');
}

export function registerFhirTools(server: McpServer, client: OmopHubClient): void {
  server.registerTool(
    'fhir_resolve',
    {
      ...readOnlyTool('Resolve a FHIR coding'),
      outputSchema: fhirOutput,
      description:
        "Resolve one FHIR Coding with separate system and code fields to its OMOP standard concept and CDM target table. Supports text-only input via semantic search fallback and optional Phoebe recommendations. Examples: system='http://snomed.info/sct' code='44054006' for Type 2 diabetes, or display='heart attack' for text-only resolution.",
      inputSchema: {
        vocab_release: releaseInput,
        version: codingVersion,
        system: codingText(512).describe(
          'FHIR code system URI (e.g. http://snomed.info/sct, http://loinc.org)',
        ),
        code: codingText(128).describe(
          'Literal Coding.code string, preserving leading zeros and punctuation. Put the system URI in the separate system field.',
        ),
        display: codingText(500).describe(
          'Display text for semantic search fallback when code is unavailable',
        ),
        vocabulary_id: codingText(64).describe(
          'Direct OMOP vocabulary_id (e.g. SNOMED, ICD10CM), bypasses URI resolution',
        ),
        resource_type: codingText(500).describe(
          'FHIR resource type (Condition, Observation, MedicationRequest, Procedure, etc.)',
        ),
        include_recommendations: codingFlag.describe('Include Phoebe-recommended related concepts'),
        include_quality: codingFlag.describe(
          'Include mapping quality signal (high/medium/low/manual_review)',
        ),
        resolution_mode: z
          .enum(['legacy', 'exact'])
          .optional()
          .describe('Use exact to disable semantic fallback.'),
        on_unmapped: z
          .enum(['error', 'sentinel'])
          .or(omittedCodingArgument)
          .optional()
          .describe(
            "Behavior when nothing resolves: 'error' (default, 404) or 'sentinel' (return a concept_id 0 record)",
          ),
      },
    },
    async (params, extra) => {
      if (containsRecordFields(params)) return recordInputError();
      try {
        const rc = resolveClient(extra, client);
        const body: Record<string, unknown> = {};
        if (params.version) body.version = params.version;
        if (params.system) body.system = params.system;
        if (params.code) body.code = params.code;
        if (params.display) body.display = params.display;
        if (params.vocabulary_id) body.vocabulary_id = params.vocabulary_id;
        if (params.vocab_release) body.vocab_release = params.vocab_release;
        if (params.resource_type) body.resource_type = params.resource_type;
        if (params.include_recommendations) body.include_recommendations = true;
        if (params.include_quality) body.include_quality = true;
        if (params.resolution_mode) body.resolution_mode = params.resolution_mode;
        if (params.on_unmapped) body.on_unmapped = params.on_unmapped;

        const response = await rc.post<FhirResolveResponse>('/fhir/resolve', body, 'fhir_resolve');

        const res = response.data?.resolution;
        const text = res ? formatResolution(res) : 'Resolution failed — no data returned';

        return {
          structuredContent: { ...response },
          content: [
            { type: 'text' as const, text: withRelease(text, response.meta) },
            { type: 'text' as const, text: JSON.stringify(response, null, 2) },
          ],
        };
      } catch (error) {
        const { text, json } = formatErrorForMcp(error, 'fhir_resolve');
        return formattedResult(text, json, true);
      }
    },
  );

  server.registerTool(
    'fhir_resolve_codeable_concept',
    {
      ...readOnlyTool('Resolve a FHIR CodeableConcept'),
      outputSchema: fhirOutput,
      description:
        'Resolve FHIR codings or text. The default favors user-selected codings and then vocabulary preference. Use contextual selection for clinical alignment and specificity. Exact mode disables semantic search.',
      inputSchema: {
        vocab_release: releaseInput,
        selection_policy: z
          .enum(['legacy', 'contextual'])
          .optional()
          .describe(
            'Use contextual to prefer mapped results, clinical context and verified descendants.',
          ),
        coding: z
          .array(
            codeableCoding({
              version: codingVersion,
              system: z.string().trim().min(1).max(512).describe('FHIR code system URI'),
              code: z.string().trim().min(1).max(128).describe('Code value'),
              display: z.string().max(500).optional().describe('Display text'),
              user_selected: z
                .boolean()
                .optional()
                .describe(
                  'FHIR Coding.userSelected. Breaks ties after clinical ranking in contextual mode.',
                ),
            }),
          )
          .max(20)
          .describe('Array of FHIR Coding entries from the CodeableConcept'),
        text: z
          .string()
          .max(500)
          .optional()
          .describe('CodeableConcept.text — semantic fallback if no coding resolves'),
        resource_type: z.string().max(500).optional().describe('FHIR resource type'),
        include_recommendations: z.boolean().optional().default(false),
        include_quality: z.boolean().optional().default(false),
        resolution_mode: z
          .enum(['legacy', 'exact'])
          .optional()
          .describe('Use exact to disable semantic fallback.'),
        on_unmapped: z
          .enum(['error', 'sentinel'])
          .optional()
          .describe(
            "Behavior when nothing resolves: 'error' (default, 404) or 'sentinel' (concept_id 0 record)",
          ),
      },
    },
    async (params, extra) => {
      if (containsRecordFields(params)) return recordInputError();
      try {
        const rc = resolveClient(extra, client);
        if (!params.coding.length && !params.text?.trim()) {
          return formattedResult(
            'Provide at least one coding or text.',
            JSON.stringify({
              success: false,
              error: { code: 'missing_input', message: 'Provide at least one coding or text.' },
            }),
            true,
          );
        }
        const body: Record<string, unknown> = { coding: params.coding };
        if (params.selection_policy) body.selection_policy = params.selection_policy;
        if (params.text) body.text = params.text;
        if (params.vocab_release) body.vocab_release = params.vocab_release;
        if (params.resource_type) body.resource_type = params.resource_type;
        if (params.include_recommendations) body.include_recommendations = true;
        if (params.include_quality) body.include_quality = true;
        if (params.resolution_mode) body.resolution_mode = params.resolution_mode;
        if (params.on_unmapped) body.on_unmapped = params.on_unmapped;

        const response = await rc.post<FhirCodeableConceptResponse>(
          '/fhir/resolve/codeable-concept',
          body,
          'fhir_resolve_codeable_concept',
        );

        const best = response.data?.best_match?.resolution;
        const altCount = response.data?.alternatives?.length ?? 0;
        let text: string;
        if (!best) {
          text = 'No resolution found for the supplied coding or text.';
        } else if (best.standard_concept.concept_id === 0) {
          // concept_id 0 is the OMOP "no matching concept" sentinel (from
          // on_unmapped: 'sentinel') — surface it as unmapped rather than
          // presenting it as a successful best match.
          text =
            `Unmapped: no OMOP standard concept (concept_id 0) for any coding\n` +
            `Alternatives: ${altCount}`;
        } else {
          text =
            `Best match: ${best.standard_concept.concept_name} (${best.source_concept.vocabulary_id || best.vocabulary_id || best.standard_concept.vocabulary_id})\n` +
            `Target table: ${best.target_table ?? 'unknown'} | Alternatives: ${altCount}`;
        }

        const selection = response.data?.selection;
        if (selection)
          text += `\nSelection: ${selection.reason} (hierarchy: ${selection.hierarchy})`;
        if (best?.resolution_reason) text += `\nResolution reason: ${best.resolution_reason}`;
        if (best) text = [text, ...mappingDetails(best)].join('\n');
        return {
          structuredContent: { ...response },
          content: [
            { type: 'text' as const, text: withRelease(text, response.meta) },
            { type: 'text' as const, text: JSON.stringify(response, null, 2) },
          ],
        };
      } catch (error) {
        const { text, json } = formatErrorForMcp(error, 'fhir_resolve_codeable_concept');
        return formattedResult(text, json, true);
      }
    },
  );
}
