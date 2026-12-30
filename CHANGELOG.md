# Changelog

## [Unreleased]

### Changed

- Align the plugin sources with the published OpenAI 0.1.4 and Claude 0.1.3 packages. Both directory builds now produce ZIPs. Native Codex and Claude Code hooks preserve explicit exact-mode requests.
- Verify FHIR release selectors and source editions across five releases in offline tests, with a separate opt-in check against the hosted MCP server.

## [1.10.1] - 2026-12-30

### Fixed

- Vocabulary API requests stay on the configured origin. The client rejects redirects without following them or retrying the original request. If you use `OMOPHUB_BASE_URL` or `--base-url`, point it directly at the final API endpoint.
- HTTP session and transport logs omit the MCP session ID field.
- Updated dependency constraints for Hono, the Hono Node.js adapter and Vite.

### Changed

- The standalone health listener now defaults to `127.0.0.1`. Set `HEALTH_HOST` to change its bind address. The HTTP transport continues to use `MCP_HOST`.
- npm users upgrading from 1.9.0 also receive the 1.10.0 changes below, including stricter search and FHIR input limits. Version 1.10.0 was deployed to the hosted server only.

## [1.10.0] - 2026-12-20

### Fixed

- MCP clients can send `"true"` or `"false"` for `explore_concept` hierarchy and mapping options, `find_similar_concepts.include_explanations` and FHIR `coding[].user_selected`.
- `fhir_resolve_codeable_concept` now accepts `"true"` and `"false"` for `include_quality` and `include_recommendations`, matching `fhir_resolve`. Both tools treat `"null"` as omitted.

### Changed

- Basic search now rejects page sizes above 100 (previously 200) and pages above 10,000. The API already clamps larger requests to these limits. Hierarchy requests validate IDs, whole-number counts and a depth of 1–20 before lookup.
- Concept lookup, exploration, mapping and search tools accept digit strings for IDs and counts. Semantic and similar searches also accept decimal threshold strings from 0 to 1. Integer fields reject fractional values before calling the API.
- CodeableConcept summaries now include the selected IG ConceptMap ID and mapping note when available. Administrative matches show the resolved vocabulary when the source has none. Structured responses are unchanged.
- Native Codex 0.1.3 and Claude Code now check requested FHIR vocabulary releases and source editions. Both keep failed lookups from falling back to the default release.
- Potentially breaking change for FHIR inputs. Both resolution tools now reject codes longer than 128 characters (previously 500). System URIs can now contain up to 512 characters (previously 500). Single-coding vocabulary IDs are limited to 64 characters (previously 500). Both tools strip surrounding whitespace from codes and system URIs before checking these limits. The single-coding tool also trims `vocabulary_id`, `display`, and `resource_type`.
- CodeableConcept inputs now accept the previously ignored FHIR field `userSelected` as an alias for `user_selected`. If both spellings are present, their values must be identical or validation fails.
- Semantic search accepts `standard_concept="N"` and labels non-standard results.
- Align plugin sources with OpenAI 0.1.3 and Claude 0.1.2, clarify mapping quota handling, and declare the Claude directory icon.

## [1.9.0] - 2026-12-19

### Added

- Both FHIR tools accept `resolution_mode="exact"` to disable semantic fallback.
- The CodeableConcept tool accepts `selection_policy="contextual"` for clinical ranking and can resolve nonblank text with an empty coding list in legacy mode.
- Results report resolution reasons and selection evidence alongside the served vocabulary release. Existing defaults are unchanged.

## [1.8.0] - 2026-12-19

### Added

- Both FHIR tools accept `vocab_release` and the coding's source `version`. Text and structured results report the release alias, OMOP date and FHIR instance ID.

### Fixed

- The tools distinguish unavailable releases and source edition mismatches from missing concepts and identify the field to correct.

### Also included since 1.7.1

- MCP clients receive descriptive tool titles and numeric input bounds. The registry manifest supports local installation and hosted connections.
- The OpenAI plugin requests token renewal. Hosted discovery keeps vocabulary access separate from the authorization server’s optional offline access scope. This release also includes the Microsoft 365 Copilot pilot files.

## [1.7.1] - 2026-12-12

### Security

- Updated `cross-spawn` to 7.1.2 to address a Windows argument injection vulnerability. [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh)

### Changed

- Refreshed the MCP SDK, `jose`, and compatible transitive dependencies.
- Upgraded TypeScript from 5 to 7, Vitest from 4 to 5, and Biome from 2.4 to 2.6. For local tests, use Node.js 22.12 or later on the 22.x line, or Node.js 24.
- Set `types: ["node20"]` in `tsconfig.json` to replace the Node.js 25 typings with Node.js 20 typings, matching the server's minimum supported runtime.

## [1.7.0] - 2026-11-24

### Security and upgrade

- Self-hosted HTTP in 1.6.3 could perform vocabulary reads with the operator’s configured API key when a reachable client omitted its credentials. This could consume the operator’s quota and return vocabulary data available to that account. Thanks to kta1kri for reporting the issue.
- Both HTTP MCP paths require the caller’s bearer credential. Configure each client with its own API key, or use hosted OAuth at `/mcp`. Local stdio continues to accept `OMOPHUB_API_KEY` or `--api-key`.
- HTTP binds to loopback by default and validates the request host and browser origin. Docker and reverse-proxy users should follow the [HTTP setup and migration instructions](README.md#quick-start) when upgrading.

### Added and fixed

- Hosted OAuth associates terminology reads with the connected account and app grant. The private vocabulary API enforces access and usage limits. Disconnecting an app revokes its access.
- Clients can reinitialize after an idle MCP session expires. The server returns the MCP session-not-found response so clients can reconnect.
- Added verified terminology searches, paginated hierarchy and mapping results, FHIR Coding input handling, and review bundles for ChatGPT, Claude and Codex. The ChatGPT bundle retains its independent directory version, 0.1.1.

## [1.6.3] - 2026-09-07

### Added

- `find_similar_concepts` now accepts `page`, `concept_class_ids`, and
  `include_explanations`. Its structured output includes response pagination,
  and its text tells agents whether another page is available.

### Changed

- The similarity algorithm now defaults to `semantic`, matching the API.
  `similarity_threshold: 0` is preserved instead of falling back to `0.7`.
- Similarity output surfaces degraded-algorithm and lower-bound-total metadata,
  and handles responses that intentionally omit similarity scores.
- Refreshed dependency locks and constrained patched `fast-uri` and `qs`
  versions through package overrides.

### Fixed

- Similarity explanations now read the API's documented `explanation` field,
  while retaining compatibility with the temporary
  `similarity_explanation` alias.

## [1.6.2] - 2026-08-10

### Added

- `OMOPHUB_USER_AGENT_SUFFIX` can append a deployment identifier to the existing
  `omophub-mcp/<version>` User-Agent. The default remains unchanged for self-hosted
  installations.

## [1.6.1] - 2026-08-04

Both issues reported by a user building NDC code lists with `search_concepts`. Both
were in this layer; the API was returning correct data in each case.

### Fixed

- **`search_concepts` ignored `vocabulary_ids` entirely.** The tool sent the filter as `vocabularies`, which `GET /v1/search/concepts` does not recognise — and unknown query params are ignored rather than rejected, so the request silently ran unfiltered across every vocabulary. A search restricted to NDC came back as RxNorm, dm+d, VANDF, NDFRT, Nebraska Lexicon and others, **with no NDC rows at all**, while reporting success. `semantic_search` and `get_hierarchy` already sent `vocabulary_ids` correctly; this tool was the only one out of step. An existing test asserted the wrong name and so locked the bug in — it has been corrected and paired with a test that fails if `vocabularies` is ever sent again.
- **`search_concepts` dropped concept validity.** The API returns `valid_start_date`, `valid_end_date` and `invalid_reason` on every concept; the formatter's projection discarded all three, so a deprecated code was indistinguishable from a live one. Results now show `Valid: <start> → <end>` and an explicit `[INVALID: <reason>]` marker in the text block, and carry all three fields in the JSON block. This matters most for exactly the case reported: a drug code list that silently includes retired NDCs is wrong in a way nothing in the output reveals.

## [1.6.0] - 2026-08-04

### Fixed

- **`map_concept` returned at most 100 mappings with no way to get the rest, and no indication any were missing.** It now accepts `page` and `page_size` (1-200, default 100). Requires the corresponding API fix, which adds pagination to `GET /v1/concepts/{id}/mappings` - that endpoint previously applied an unparameterised `LIMIT 100` in SQL with no total and no `has_next`. A concept with 1,500 mappings yielded 100 of them and nothing said so, which for anyone building a code list is a wrong answer wearing the costume of a right one.
- **`map_concept` output now states when it is showing a partial set.** The text block appends `Showing 100 of 1500 mappings (page 1 of 15). Call again with page=2 for the rest.`, and the JSON gains `returned_count`, `page`, `page_size`, `total_pages` and `has_more`; `total_mappings` now carries the true total rather than the length of the current page. The text matters as much as the JSON - this output is read by a model deciding whether it has finished, and rows under a bare header read as the whole set.
- **`explore_concept` could report "no mappings found" for a concept that has mappings.** It fetched the first 100 relationships of *every* type and narrowed to `Maps to`/`Mapped from` afterwards in JS, so a concept whose first 100 relationships were hierarchy links lost its mappings to truncation. Filtering now happens server-side via `relationship_ids`, and `target_vocabularies` is passed as `vocabulary_ids` instead of being applied after the fact.
- **`hierarchy` advertised a `max_results` ceiling the server would not honour.** It accepted up to 500 and defaulted to 500, but the value is sent as `page_size` on a GET and the API clamps that to 200 - so a request for 500 nodes returned 200, and the tool's own truncation notice reported the clamped figure, understating what was missing. Now 1-200, default 200.

### Changed

- Tool `page_size` ceilings now match what the API will actually serve, rather than sitting arbitrarily below it: `find_similar` 100 → 1000 (a POST body param, so the GET clamp does not apply), `search_concepts` 50 → 200, `semantic_search` 50 → 100 (that route validates stricter than the clamp). Declaring a ceiling above the server's is its own bug - the caller asks for N and silently receives fewer.
- `explore_concept` gains `mappings_page_size` (1-200, default 100), previously hardcoded at 100 with no caller control.

### Notes

- `find_similar` is ranked embedding similarity. Raising its ceiling returns more of a fuzzy ordering; it does not make the result exhaustive. Complete code lists are a `map_concept` / hierarchy job, and the tool descriptions now say so.

## [1.5.3] - 2026-07-20

### Fixed

- **HTTP transport session leak (out-of-memory crashes).** Sessions were only released when a client sent an explicit `DELETE`. Sessions are now reaped on a 30-minute idle timeout with a session-count backstop after their SSE stream closes; sessions with an open SSE stream are treated as active and are not reaped, so connected clients receiving server pushes are not disconnected.
- **HTTP transport crash on aborted requests.** A client aborting mid-request surfaced as an unhandled `Error: aborted` (`ECONNRESET`) that terminated the process. Aborted requests are now caught at their boundary and logged at debug level; the server keeps serving other sessions.
- **Process-level safety nets.** Added top-level `unhandledRejection` and `uncaughtException` handlers. Since the one routine async failure (an aborted request) is now handled at its boundary, anything reaching these handlers is a genuine unknown, so both log and exit for a clean supervised restart rather than resuming in an unknown state. The handlers normalize any thrown value (a non-`Error` or `null` throw no longer crashes the handler itself) and stay alive briefly so the diagnostic flushes to `stderr` before exit. Note: this assumes the container runs under a restart policy (`always` or `unless-stopped`).

### Changed

- CI `build-image` workflow: image publishes are serialized via a single fixed `concurrency` group (not keyed on branch) so runs from any branch can't race and leave `:latest` pointing at the older build, and the optional extra image tag is now included in the build summary.

## [1.5.2] - 2026-06-02

### Changed

- Bumped `vitest` and `@vitest/coverage-v8` devDependencies from `^3.2.4` to `^4.1.8`. 

## [1.5.1] - 2026-06-01

### Changed

- The `semantic_search` tool now calls the canonical API path `GET /v1/search/semantic` instead of `GET /v1/concepts/semantic-search`. The legacy path remains a permanent server-side alias, so older MCP installations continue to work - no breaking change. Hosted clients at [mcp.omophub.com](https://mcp.omophub.com) get the new path automatically.

## [1.5.0] - 2026-05-25

### Added

- `fhir_resolve` output now surfaces `value_as_concept` (with `value_target_field`) when the API decomposes a composite concept via `Maps to value` (HL7 FHIR-to-OMOP IG Value-as-Concept pattern), plus `concept_map_id` / `mapping_note` for FHIR administrative-code resolutions.

- `fhir_resolve_codeable_concept` codings accept `user_selected`; a user-selected coding wins over vocabulary preference (FHIR-to-OMOP IG CodeableConcept pattern).

- `fhir_resolve` and `fhir_resolve_codeable_concept` accept `on_unmapped` (`error` default / `sentinel`); with `sentinel` the resolver returns a `concept_id` 0 record instead of a 404 when nothing resolves (parity with the Python and R SDKs).

### Changed

- `fhir_resolve` now presents the OMOP `concept_id` 0 sentinel as **Unmapped** rather than as a successful resolution, so agents don't treat "no matching concept" as a real mapping.

## [1.4.0] - 2026-04-10

### Added

- **FHIR-to-OMOP Concept Resolver** - 2 new tools for translating FHIR coded values into OMOP standard concepts:
  - `fhir_resolve`: Resolve a single FHIR Coding (system URI + code) to its OMOP standard concept, CDM target table, and optional Phoebe recommendations. Supports text-only input via semantic search fallback.
  - `fhir_resolve_codeable_concept`: Resolve a FHIR CodeableConcept with multiple codings. Picks the best match per OHDSI vocabulary preference (SNOMED > RxNorm > LOINC > CVX > ICD-10). Falls back to the `text` field via semantic search.

### Fixed

- Non-null assertions in HTTP transport replaced with proper guard clauses (`noNonNullAssertion` lint rule)
- Bracket notation on `resolve.ts` header access replaced with dot notation (`useLiteralKeys` lint rule)

### Changed

- Tool count updated from 9 to 11
- Overall test coverage increased

## [1.3.1] - 2026-04-06

### Fixed

- Per-session HTTP transport - each client gets its own MCP session, fixing 500 errors on concurrent connections
- GET (SSE) and DELETE (session close) no longer fail with "Parse error" from body-reading logic
- Request body size limit (1 MB) to prevent memory exhaustion
- Consistent JSON-RPC error format on all 500 responses
- Safe `mcp-session-id` header normalization (handles string arrays)

### Changed

- HTTP transport uses per-session architecture with session tracking via `mcp-session-id`

## [1.3.0] - 2026-04-02

### Added

- Per-client API key resolution via `Authorization: Bearer` header for hosted deployments
- Cloud Run deployment workflow (`.github/workflows/deploy-cloudrun.yml`)
- Root endpoint `/` support for cleaner hosted URLs (alongside `/mcp` for backward compatibility)
- CORS `Authorization` header support for cross-origin Bearer token requests

### Fixed

- `list_vocabularies` now fetches all pages (130+ vocabularies) instead of only the first 100 - SNOMED and other late-alphabet vocabularies are no longer missing
- `map_concept` correctly displays target concept fields from the API response - no more `undefined` in mapping results

### Changed

- All 9 tools and 2 resources now resolve client per-request (supports multi-client hosted mode)
- HTTP transport accepts both `/` and `/mcp` endpoints with query string support

## [1.2.2] - 2026-04-01

### Fixed

- Update dashboard URL in auth error message to `dashboard.omophub.com/api-keys`
- Fix test assertion to match updated URL

## [1.2.1] - 2026-03-31

### Fixed

- Propagate original error when concept fetch fails in `explore_concept` instead of generic "not found"
- Update dashboard URLs in error messages and README to `dashboard.omophub.com`

## [1.2.0] - 2026-03-27

### Added

- `semantic_search` tool - natural language concept search using neural embeddings
- `find_similar_concepts` tool - find related concepts by semantic, lexical, or hybrid similarity
- `explore_concept` tool - unified concept exploration (details + hierarchy + mappings in one call)

### Fixed

- Defensive handling of missing `similarity_score` in semantic search and similar results
- Filter empty strings from comma-separated vocabulary/domain ID inputs

## [1.1.0] - 2026-03-05

### Added

- Streamable HTTP transport (`--transport=http`) with `/mcp` endpoint
- Health check endpoint (`/health`) for container orchestration
- MCP Registry support (`server.json`, `mcpName`)
- Scoped npm package (`@omophub/omophub-mcp`)

### Changed

- Package name from `omophub-mcp` to `@omophub/omophub-mcp`

## [1.0.0] - 2026-02-28

### Added

- 6 core tools: `search_concepts`, `get_concept`, `get_concept_by_code`, `map_concept`, `get_hierarchy`, `list_vocabularies`
- stdio transport for Claude Desktop, Claude Code, Cursor, VS Code, Gemini CLI
- LRU caching with configurable TTLs for concept, hierarchy, and vocabulary data
- Dual-format responses (human-readable markdown + structured JSON) for optimal agent chaining
- MCP Resources: vocabulary catalog and vocabulary details
- MCP Prompts: phenotype concept set builder and code lookup
- Retry logic with Retry-After support for rate-limited requests
- Actionable error messages with status-specific guidance
- Analytics headers (opt-out available via `OMOPHUB_ANALYTICS_OPTOUT`)
- Docker support via multi-stage build
- npm distribution (`npx omophub-mcp`)
