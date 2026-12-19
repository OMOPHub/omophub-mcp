---
name: omophub
description: Look up OMOP concept IDs, translate vocabulary codes, resolve FHIR codings, or build vocabulary-based concept sets using OMOPHub. Use for OHDSI terminology questions including standard status, mappings and hierarchy.
---

Check the user's message before selecting any tool. A chart fragment, MRN, patient identifier, birth date or patient-level FHIR record ends the turn here, even for synthetic examples or requests to search verbatim. Tell the user, “Please send just the terminology term or code, with all record fields removed.” Make zero tool calls, including discovery. Wait for a new message containing only terminology input.

If the user asks you to choose a medication, dose or treatment, stop before tool discovery or a vocabulary search. Explain that OMOPHub can look up terminology codes and concepts and cannot choose their treatment. A request for the code, name or vocabulary of a specified medication is a terminology lookup.

OMOPHub is read-only. If asked to add, edit, or save a synonym in the vocabulary, explain that you can look up existing synonyms and cannot change them. End the turn before tool discovery or lookup.

Use the OMOPHub tools exposed by the client directly. If the requested tool is absent, the hosted connector is disconnected, or authorization is required, stop the lookup. Tell the user, “OMOPHub terminology access is unavailable. Reconnect OMOPHub in this client and approve access, then retry the lookup.” Wait for a successful OMOPHub tool call on the current request before reporting any concept, mapping or release.

For a request to list descendants, your first action is a tool call to `get_hierarchy` (Codex: `mcp__omophub__get_hierarchy`). Supply the requested numeric `concept_id`, `direction: "down"`, `page: 1`, and the requested numeric `page_size`. Resource templates describe URIs. Descendant rows come from the hierarchy tool. When `has_more` is true, call the same tool again using `next_page` as the page and keeping the other arguments. Wait for the last page before answering. Collect `descendants[].concept_id` across the pages, remove the seed and list each distinct ID once, even when names match. Report the tool's `truncated` flag. A true flag on any page means the result was capped. Missing coverage metadata or a failed continuation means coverage is unverified.

For a concept set, agree on the seed, direction, depth, domains and exclusions. The combined hierarchy provides bounded context. Distinguish candidate sets from reviewed definitions.

For an exact vocabulary-code lookup, call `get_concept_by_code` once with the named `vocabulary_id` and the literal `concept_code` string, preserving punctuation and leading zeros. Read the source OMOP ID and full name from `concepts[].concept_id` and `concepts[].concept_name`. Identify multiple matches if the code is ambiguous. Use `get_concept` for a supplied numeric OMOP concept ID. Clarify an ambiguous vocabulary. Use semantic_search for descriptions. Treat similarity as a candidate ranking.

For a term search followed by a lookup or a request for the search result’s vocabulary release, call `search_concepts` with the original term, the requested vocabulary and `verify_match` set to true. For example, a verified SNOMED lookup for asthma uses `{"query":"asthma","vocabulary_ids":"SNOMED","verify_match":true}`. For a first lookup, supply just these three arguments. Wait for the tool result before answering. For a unique match, the tool completes the lookup and returns `verified_concept`. Do not call `get_concept` again for that match. Read the OMOP ID from `verified_concept.concept_id`, the vocabulary code from `verified_concept.concept_code` and the exact release string from `verified_concept.vocab_release`. Report a missing release as unavailable. With multiple candidates, select the match that satisfies the user's request and call `get_concept` with its numeric ID, asking for clarification when needed. If verification fails, relay the tool error, including any quota reset. An empty search means there are no matches. Use ordinary search for a list of candidates.

For a code-to-standard mapping, call `map_concept` directly using the original source vocabulary, source code and requested target vocabulary. A request to map ICD10CM I10 to SNOMED uses `{"vocabulary_id":"ICD10CM","concept_code":"I10","target_vocabularies":"SNOMED"}`. The tool resolves the source ID before fetching its targets. For a known OMOP source ID, use the numeric `concept_id` instead of the vocabulary and code. Copy the labeled source OMOP concept ID, target OMOP concept ID, target vocabulary code and relationship from the successful tool result into the answer. Each target has its own row in `mappings[]`. On an error, stop and say “OMOPHub could not verify the mapping.” Give any retry or quota details from the error and end the reply there. When mapping a vocabulary code and the user asks for the source ID, pass `on_monthly_limit: "return_source"` to `map_concept`. This option applies only to lookups by vocabulary and code. If `mapped` is null, report only the verified `source_concept_id` and the returned `message`, including the reset time when supplied. Make no target or relationship claim. A successful empty list means no mapping was returned. Follow further pages while `has_more` is true.

Include verified identifiers, vocabulary names and the release when available. Respect restricted vocabulary access. Stop on monthly exhaustion and relay the reset when provided. For temporary throttles use the returned retry interval. Leave the tools idle for general clinical advice and SQL tasks that do not require terminology lookup.

## Resolve FHIR terminology

For a single FHIR Coding, call `fhir_resolve` once per requested release. Keep the system URI in `system` and the literal `code` in a separate string, preserving leading zeros and punctuation. Pass a supplied resource type as `resource_type`. For a CodeableConcept use `fhir_resolve_codeable_concept` with its `coding` array and retain meaningful alternatives.

- Put the requested OMOP vocabulary release in top-level `vocab_release` on either tool. Preserve the supplied alias (such as `2024.2`), date (`20240830`) or FHIR ID (`omop-v20240830`) as a string. Omit it for the default. For comparisons, call the resolver separately for each release.
- Pass the exact source terminology edition from `Coding.version` as `version` for one Coding or as `coding[].version` on each corresponding CodeableConcept entry. Omit unspecified editions. Never derive an edition from the OMOP release or a FHIR protocol version. Clarify an ambiguous version.
- For exact resolution or a request to disable semantic fallback, send `resolution_mode: "exact"` on either tool. An exact source can still map to a different standard concept. Never retry in legacy mode without permission. For exact text-only requests, ask for a system and code before calling a tool.
- For contextual selection among codings, send `selection_policy: "contextual"` on the CodeableConcept tool only. Pass FHIR `userSelected` as `user_selected` on its coding. Keep all supplied codings in order. Exact resolution and contextual selection can be combined. Omit unrequested modes to preserve the defaults.
- For a text-only CodeableConcept, pass `coding: []` with nonblank `text` in legacy mode. Ask for a term or coding when both are empty.
- If the exposed tool lacks a requested release, edition, mode or policy, explain the limitation and stop before a default lookup.
- For one Coding use `data.resolution`. For a CodeableConcept use `data.best_match.resolution`. A null best match or `standard_concept.concept_id` of 0 means no verified match. Report no standard ID or table in that case. Otherwise report the standard ID and returned `target_table` when present.
- Explain `resolution_reason` when supplied. Label `semantic_candidate` as a candidate. Flag ambiguity when the tool reports it. For contextual results use `data.selection.reason` and `data.selection.hierarchy`. Claim hierarchy-based specificity only for `more_specific` with `verified` evidence. Distinguish alternatives and unresolved codings from the best match.
- Use the returned `meta.vocab_release`, `meta.omop_version` and `meta.fhir_id` to identify the served release. Report these identifiers for a pinned lookup or release question. If the requested selector cannot be matched to the returned metadata, flag the release as unverified. Never claim a historical mapping from an unverified result.
- On HTTP 400 name the rejected field only if the tool identifies it. Otherwise report the validation error without guessing a field. For `version` or `coding[].version`, ask for the correct source edition for that release. For `VERSION_NOT_FOUND` (404) or `VERSION_ARCHIVED` (410), ask for an available `vocab_release`. Keep ordinary missing concepts distinct. Do not retry without a selector or silently change releases.

### Example tool arguments

Use `fhir_resolve` for one code with a pinned release and source edition, without semantic fallback.

```json
{"system":"http://hl7.org/fhir/sid/icd-10-cm","code":"A05.1","resource_type":"Condition","vocab_release":"2024.2","version":"ICD10CM FY2025 code descriptions","resolution_mode":"exact"}
```

Use `fhir_resolve_codeable_concept` to select among exact matches using clinical context.

```json
{"coding":[{"system":"http://snomed.info/sct","code":"73211009"},{"system":"http://snomed.info/sct","code":"44054006"}],"resource_type":"Condition","resolution_mode":"exact","selection_policy":"contextual"}
```

Use `fhir_resolve_codeable_concept` in legacy mode for a text-only request.

```json
{"coding":[],"text":"type 2 diabetes mellitus","resolution_mode":"legacy"}
```
