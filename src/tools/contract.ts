import { z } from 'zod';

// The catalog is finite and queries never write to an external system.
// Some directory clients read only annotations.title. Keep both labels in sync.
export function readOnlyTool(title: string) {
  return {
    title,
    annotations: { title, readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  };
}

export const conceptOutput = z.looseObject({ concept_id: z.number(), concept_name: z.string() });
export const mappingOutput = z.looseObject({ relationship_id: z.string().optional() });
export const terminologyRecord = z.record(z.string(), z.unknown());

// Some MCP clients send JSON booleans as lowercase strings.
export const booleanArgument = z
  .boolean()
  .or(z.enum(['true', 'false']).transform((value) => value === 'true'));

// Publish the numeric bounds in tools/list. A string union would lose the
// bounds applied after conversion. Still accept digit strings from older hosts.
export function numericArgument(schema: z.ZodNumber) {
  return z.preprocess((value) => {
    if (typeof value !== 'string' || !/^[0-9]{1,16}$/.test(value)) return value;
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : value;
  }, schema);
}

// Concept IDs in API paths are positive PostgreSQL integers.
export const pathConceptIdArgument = numericArgument(z.number().int().min(1).max(2147483647));

// Thresholds also accept decimal strings. Check the range before conversion
// so e.g. "1.00000000000000001" cannot round down to a valid score.
export const thresholdArgument = z.preprocess(
  (value) =>
    typeof value === 'string' && /^(?:0(?:\.[0-9]+)?|1(?:\.0+)?)$/.test(value)
      ? Number(value)
      : value,
  z.number().min(0).max(1),
);

// Older clients consume the JSON text channel. Use the same payload for both representations.
export function formattedResult(text: string, json: string, isError = false) {
  const structuredContent: Record<string, unknown> = JSON.parse(json);
  return {
    content: [
      { type: 'text' as const, text },
      { type: 'text' as const, text: json },
    ],
    // Clients validate every structured payload against the success schema.
    ...(isError ? {} : { structuredContent }),
    ...(isError && { isError: true }),
  };
}

export function inputError(code: string, message: string) {
  return formattedResult(message, JSON.stringify({ error_code: code }), true);
}

export { containsRecordFields } from '../utils/record-fields.mjs';

export function recordInputError() {
  return inputError('PHI_NOT_ACCEPTED', 'Provide only a terminology code or a de-identified term.');
}
