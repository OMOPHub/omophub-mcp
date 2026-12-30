import { clearState, readState, saveState } from './review-state.mjs';

const directory = 'omophub-coding';
const maxCorrections = 3;
const unverifiedAnswer = 'OMOPHub could not verify a concept or CDM table for this Coding.';
// A standalone Coding has one system and one literal code. Leave compound
// requests and CodeableConcept arrays to the shared skill.
export function singleCodingHint(event, { root, tool = 'fhir_resolve' } = {}) {
  const prompt = event.prompt;
  if (!/\bCoding\b/i.test(prompt) || /\b(?:CodeableConcept|codings)\b/i.test(prompt)) return;
  const pairs = [
    ...prompt.matchAll(
      /\bsystem\s+(https?:\/\/[^\s,`"'<>]+|urn:[^\s,`"'<>]+)\s+and\s+code\s+([^\s,`"'<>]+?)(?=[.!?]?(?:\s|$))/gi,
    ),
  ];
  if (pairs.length !== 1) return;
  const [, system, code] = pairs[0];
  const args = { system, code };
  // Comparison prompts need multiple reads. Leave them to the shared skill.
  if (/\b(?:compare|between|versus|vs|releases)\b/i.test(prompt)) return;
  const releases = [
    ...prompt.matchAll(
      /\b(?:vocab_release|(?:OMOP |vocabulary )?release)\s*[:=]?\s*["“]?(omop-v\d{8}|\d{8}|\d{4}\.\d+)\b(?![-.]\w)/gi,
    ),
  ];
  const versions = [...prompt.matchAll(/\bCoding\.version\s*[:=]?\s*["“]([^"”\r\n]{1,512})["”]/gi)];
  // Leave unsupported selectors to the skill instead of suggesting a default lookup.
  if (!releases.length && /\b(?:vocab_release|(?:OMOP |vocabulary )?release)\b/i.test(prompt))
    return;
  if (releases.length > 1 || versions.length > 1) return;
  if (/\bCoding\.version\b/i.test(prompt) && !versions.length) return;
  if (releases.length && /\b(?:and|or|to)\s+(?:omop-v)?(?:\d{8}|\d{4}\.\d+)\b/i.test(prompt))
    return;
  if (releases.length) args.vocab_release = releases[0][1];
  if (versions.length) args.version = versions[0][1];
  // Exclude the source edition, but keep instructions such as Use "exact mode".
  const instructions = (versions.length ? prompt.replace(versions[0][0], '') : prompt)
    .replace(/["“”`]/g, '')
    .replace(/\s+/g, ' ');
  // Consume only unambiguous exact requests. Leave negated instructions and
  // any other mention of a mode or fallback policy to the shared skill.
  if (
    /\b(?:not|never|avoid|don['’]t) (?:(?:using |use )?exact (?:mode|resolution)|(?:disabling|disable) semantic fallback)\b/i.test(
      instructions,
    )
  )
    return;
  const remaining = instructions.replace(
    /\b(?:use exact (?:mode|resolution)|(?:without|disable|no) semantic fallback|(?:do not|don['’]t|never) (?:use|allow|enable|retry with) semantic fallback)\b/gi,
    '',
  );
  if (/\b(?:legacy|exact (?:mode|resolution)|semantic fallback)\b/i.test(remaining)) return;
  if (remaining !== instructions) args.resolution_mode = 'exact';
  const resource = prompt.match(/\bFHIR\s+([A-Z][a-z][A-Za-z]*)\b/);
  if (resource && !['Coding', 'CodeableConcept'].includes(resource[1]))
    args.resource_type = resource[1];
  if (
    args.resolution_mode ||
    args.vocab_release ||
    args.version ||
    (/\bstandard (?:OMOP )?concept\b/i.test(prompt) &&
      /\b(?:CDM|destination|target) table\b/i.test(prompt))
  ) {
    // Restrict tool selection only for an explicit single operation. Compound
    // requests can use other tools even when their first step resolves a Coding.
    const beforeSystem = prompt.slice(0, pairs[0].index).trim();
    const afterCode = prompt.slice(pairs[0].index + pairs[0][0].length).trim();
    const resolutionOnly =
      /^(?:for (?:an? )?FHIR [A-Za-z]+,\s*)?(?:please )?resolve (?:just|only) (?:the |this )?Coding(?: with)?$/i.test(
        beforeSystem,
      ) &&
      /^[.?!,]?\s*(?:which|what|give|show|report|return)\s+(?:(?:the|its|me|is|are|standard|OMOP|concept|ID|and|CDM|target|destination|table|does|OMOPHub|return)\b[\s,]*)+[.?!]?$/i.test(
        afterCode,
      );
    saveState(event, directory, { turn: event.turn_id, args, resolutionOnly }, root);
  }
  return `Use the exposed ${tool} tool now. Call it once with the supplied Coding fields ${JSON.stringify(args)}. Keep the URI and the literal code in separate string fields. Keep vocab_release separate from the source Coding.version. If a requested mode or selector is unavailable, stop before a default lookup. Include other options only when requested. On success, read the numeric OMOP ID from data.resolution.standard_concept.concept_id and the CDM table from data.resolution.target_table. On an input error, tell the user the Coding input was rejected and ask for corrected fields. Only report a limit when the tool returns a rate or quota error.`;
}

// Only trust recognized fields. Never turn arbitrary error text into instructions.
export function releaseFailure(lines) {
  for (const line of lines) {
    if (typeof line !== 'string' || !line.startsWith('{')) continue;
    try {
      const { error_code, status, field } = JSON.parse(line);
      if (
        error_code === 'INVALID_INPUT' &&
        status === 400 &&
        (field === 'version' || field === 'coding[].version')
      ) {
        return `HTTP 400. The source edition in ${field} does not match the OMOP release. Please provide the exact source edition.`;
      }
      if (
        field === 'vocab_release' &&
        ((error_code === 'VERSION_NOT_FOUND' && status === 404) ||
          (error_code === 'VERSION_ARCHIVED' && status === 410))
      ) {
        return `HTTP ${status}. The requested vocab_release is ${status === 410 ? 'archived' : 'unavailable'}. Please provide an available OMOP release.`;
      }
    } catch {
      // Ignore non-JSON display text.
    }
  }
}

function resolutionOutcome(response, requestedRelease) {
  if (response?.isError) {
    const failure = releaseFailure((response.content ?? []).map((block) => block?.text));
    if (failure) return { unverified: true, answer: failure };
    // Error responses carry their JSON in the text channel of the MCP protocol.
    for (const block of response.content ?? []) {
      if (block.type !== 'text') continue;
      if (block.text.startsWith('MCP error -32602:')) {
        return {
          invalid: true,
          answer: 'OMOPHub rejected the Coding arguments. Please check the supplied fields.',
        };
      }
      if (!block.text.startsWith('{')) continue;
      try {
        const error = JSON.parse(block.text);
        if (error.error_code === 'INVALID_INPUT' && error.status === 400) {
          return {
            invalid: true,
            answer:
              'OMOPHub rejected the Coding input (HTTP 400). Please check the code, system URI and resource type.',
          };
        }
      } catch {
        /* Plain text is also a valid MCP content block. */
      }
    }
    return;
  }
  const data = response?.structuredContent;
  const result = data?.data?.resolution;
  let identifiers;
  if (requestedRelease && data?.success === true) {
    const { vocab_release: alias, omop_version: date, fhir_id: id } = data.meta ?? {};
    if (
      typeof alias !== 'string' ||
      !/^\d{4}\.\d+$/.test(alias) ||
      typeof date !== 'string' ||
      !/^\d{8}$/.test(date) ||
      id !== `omop-v${date}` ||
      ![alias, date, id].includes(requestedRelease)
    ) {
      return {
        unverified: true,
        answer:
          'OMOPHub could not verify the requested vocabulary release. The mapping is unverified.',
      };
    }
    identifiers = [alias, date, id];
  }
  const id = result?.standard_concept?.concept_id;
  const table = result?.target_table;
  if (
    data?.success === true &&
    Number.isSafeInteger(id) &&
    id > 0 &&
    typeof table === 'string' &&
    /^[a-z][a-z0-9_]*$/.test(table)
  ) {
    return {
      id,
      table,
      identifiers,
      answer:
        `The standard OMOP concept is ${id} and the CDM table is ${table}.` +
        (identifiers
          ? ` OMOP release ${identifiers[0]} (${identifiers[1]}, ${identifiers[2]}).`
          : ''),
    };
  }
}

export function reviewCoding(
  event,
  { root, tool = 'mcp__omophub__fhir_resolve', releaseError } = {},
) {
  const state = readState(event, directory, root);
  if (!state) return;
  const call = `Call fhir_resolve with the supplied fields ${JSON.stringify(state.args)}. Keep the system and code separate.`;
  const outcome = state.outcome;
  // Codex can omit PostToolUse on failure. Without a verified response the
  // resolution-only reply must not turn the request's code or URI into a result.
  const failureAnswer =
    (state.resolutionOnly || outcome?.unverified) && state.attempted && !state.receivedSuccess
      ? (outcome?.answer ?? unverifiedAnswer)
      : undefined;
  const answer = outcome?.answer ?? failureAnswer;
  switch (event.hook_event_name) {
    case 'PreToolUse': {
      if (!state.resolutionOnly && ![tool, `${tool}_codeable_concept`].includes(event.tool_name))
        return;
      const valid =
        event.tool_name === tool &&
        Object.entries(state.args).every(([field, value]) => event.tool_input?.[field] === value);
      if (!valid || state.attempted) {
        return {
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: answer
              ? `Give the user this final answer verbatim: ${answer}`
              : state.attempted
                ? 'This single Coding lookup has already been attempted. Report its returned result or error.'
                : call,
          },
        };
      }
      saveState(event, directory, { ...state, attempted: true }, root);
      break;
    }
    case 'PostToolUseFailure':
    case 'PostToolUse': {
      if (event.tool_name !== tool || !state.attempted) return;
      const verified = releaseError
        ? { unverified: true, answer: releaseError }
        : resolutionOutcome(event.tool_response, state.args.vocab_release);
      if (!verified) {
        if (
          !event.tool_response?.isError &&
          event.tool_response?.structuredContent?.success === true
        ) {
          saveState(event, directory, { ...state, receivedSuccess: true }, root);
        }
        return;
      }
      saveState(
        event,
        directory,
        {
          ...state,
          outcome: verified,
          receivedSuccess: !verified.invalid && !verified.unverified,
          corrections: 0,
        },
        root,
      );
      return {
        hookSpecificOutput: {
          hookEventName: event.hook_event_name,
          additionalContext:
            state.resolutionOnly && verified.id
              ? `Return only this verified concept and table:\n${verified.answer}`
              : `Write this sentence in the final answer:\n${verified.answer}`,
        },
      };
    }
    case 'Stop': {
      const reply = event.last_assistant_message ?? '';
      // A host can lack selector fields without emitting a tool event. In that case
      // request an explicit non-result within the usual correction budget.
      if (
        !state.attempted &&
        (state.args.vocab_release || state.args.version || state.args.resolution_mode)
      ) {
        const unavailable = 'OMOPHub could not verify this Coding with the requested settings.';
        const reconnect =
          'OMOPHub terminology access is unavailable. Reconnect OMOPHub in this client and approve access, then retry the lookup.';
        const corrections = state.corrections ?? 0;
        if (![unavailable, reconnect].includes(reply.trim()) && corrections < maxCorrections) {
          saveState(event, directory, { ...state, corrections: corrections + 1 }, root);
          return {
            decision: 'block',
            reason: `If the tool supports the requested fields, use it now. ${call} Never substitute a default lookup. If the selectors are unavailable, reply exactly with:\n${unavailable}\nIf disconnected, reply exactly with:\n${reconnect}`,
          };
        }
        clearState(event, directory, root);
        return;
      }
      if (failureAnswer) {
        if (reply.trim() !== failureAnswer) {
          return {
            decision: 'block',
            reason: `Return only this sentence verbatim:\n${failureAnswer}`,
          };
        }
        clearState(event, directory, root);
        return;
      }
      // This request asks only for the numeric ID and table. Keep a draft
      // containing the standalone status flag out of the general retry fallback.
      if (
        state.resolutionOnly &&
        outcome?.id &&
        reply.trim() !== outcome.answer &&
        /(?<!\w['’])\bS\b/i.test(reply)
      ) {
        return {
          decision: 'block',
          reason: `Return only this verified concept and table:\n${outcome.answer}`,
        };
      }
      const complete = outcome?.invalid
        ? /invalid|reject|bad request|HTTP 400|validation|malformed|unsupported character/i.test(
            reply,
          ) && !/quota|monthly limit|record fields|reconnect/i.test(reply)
        : outcome &&
          new RegExp(`\\b${outcome.id}\\b`).test(reply) &&
          new RegExp(`\\b${outcome.table}\\b`).test(reply) &&
          (!outcome.identifiers ||
            outcome.identifiers.every((value) =>
              new RegExp(`(?<![\\w-])${value.replace('.', '\\.')}(?![\\w-])`).test(reply),
            )) &&
          !(state.resolutionOnly && /\b(?:release|version)\b/i.test(reply));
      // Codex skips PostToolUse when MCP sets isError. In that case the
      // assistant can see the tool error but this hook cannot classify it.
      if (!outcome && state.attempted && !state.reviewedError) {
        saveState(event, directory, { ...state, reviewedError: true }, root);
        return {
          decision: 'block',
          reason:
            'Read the last fhir_resolve response already in context. Quote its specific result or error in your final answer. For INVALID_INPUT (HTTP 400), state that the Coding input was invalid and which field needs correction if supplied. A 429 has its own tool message. Do not make another call.',
        };
      }
      if (!complete && (outcome || !state.attempted) && (state.corrections ?? 0) < maxCorrections) {
        saveState(event, directory, { ...state, corrections: (state.corrections ?? 0) + 1 }, root);
        return {
          decision: 'block',
          reason: outcome
            ? `Copy this sentence verbatim into your final answer:\n${outcome.answer}`
            : call,
        };
      }
      clearState(event, directory, root);
      break;
    }
  }
}
