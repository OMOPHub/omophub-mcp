# OMOPHub Medical Terminology plugins

These packages connect to the hosted service using OAuth. Plugin versions are independent of the MCP server version. For self-hosted HTTP and local stdio API-key setup, see the [server README](https://github.com/OMOPHub/omophub-mcp#quick-start).

Run `npm run build:plugins` with Python 3 from the MCP checkout. The build writes the following outputs under `build/plugins/` and creates local marketplace catalogs for the two native pilots.

| Package | Version | Output | Local review hooks |
| --- | --- | --- | --- |
| OpenAI directory | 0.1.4 | `omophub-openai.zip` | No |
| Native Codex | 0.1.4 | `codex/omophub` | Yes |
| Claude directory | 0.1.3 | `claude-directory/omophub` | No |
| Claude Code pilot | 0.1.3 | `claude/omophub` | Yes |

The Claude directory build uses the README and skill under `plugins/claude/directory/`, the manifest and MCP settings under `plugins/claude/`, and the shared icon under `plugins/assets/`. The file list is in `scripts/build-plugins.py`. Use a clean build directory when changing the file layout. The builder refuses to overwrite unexpected files.

The published OpenAI 0.1.4 and Claude 0.1.3 packages use the FHIR options introduced in MCP 1.9.0. Building locally leaves the published packages unchanged. The Claude ZIP is a local review copy of the directory tree. To reproduce the original OpenAI 0.1.3 ZIP and Claude 0.1.2 directory files, use the [release snapshot](https://github.com/OMOPHub/omophub-mcp/tree/bd43afbea5cf3466ee407ef17ce1992f42958121) in a separate directory.

```sh
snapshot=$(mktemp -d)
git archive bd43afbea5cf3466ee407ef17ce1992f42958121 | tar -xf - -C "$snapshot"
(cd "$snapshot" && npm run build:plugins)
```

The Claude directory build also writes `build/plugins/omophub-claude.zip`. Validate the current Claude packages from the MCP checkout.

```sh
claude plugin validate --strict --profile directory build/plugins/claude-directory/omophub
claude plugin validate --strict build/plugins/claude/omophub
```

## Verify the plugin releases

Run `npm run verify:plugins` for offline checks. The tests build fresh packages in a temporary directory, inspect both ZIPs and exercise the real MCP handlers against fixture responses. They also check the native hooks separately.

For a live check, set `OMOPHUB_API_KEY` in your environment and run `npm run verify:plugins:live` in a clean checkout. This builds the packages and makes **26 hosted tool calls** using your account quota. The key must have access to the five releases from 2024.2 through 2026.2. The check uses API-key authentication and does not test the host applications' OAuth flows.

For each directory package, the verifier checks exact Coding and CodeableConcept lookups for each release, then tests an unknown release and two mismatched source editions. It checks the returned concept, table and release identifiers. A separate local check runs the native Claude Code hook against the responses. If verification fails, check access, quota and the reported release before changing the expected mapping.

## Check a historical FHIR Coding

> For a FHIR Condition, resolve the Coding with system http://hl7.org/fhir/sid/icd-10-cm and code A05.1 using OMOP release 2024.2 and Coding.version "ICD10CM FY2025 code descriptions". Use exact mode. Which standard OMOP concept, CDM table and release identifiers does OMOPHub return?

Pass the OMOP release as `vocab_release` and the source edition as `version`. Verify the concept and table against the result and report the served `meta.vocab_release`, `meta.omop_version` and `meta.fhir_id`. If the release is unavailable, ask the user which available release to use before another lookup.

Exact mode disables semantic fallback. A source code can still map to a different standard code. If there is no match, keep the result unmapped.

## Compare codings or look up a term

The published Claude directory uses plain-language examples because the directory rejected system URIs in code blocks. For a request with explicit fields, use the historical example above or the following SNOMED CT example.

> Resolve a FHIR Condition CodeableConcept with two codings, one with system http://snomed.info/sct and code 73211009 and one with system http://snomed.info/sct and code 44054006. Use exact mode and contextual selection. Which coding was selected, why, and what hierarchy evidence was available?

Contextual selection weighs the available mappings, resource type and verified hierarchy. Report the reason returned by OMOPHub. The result can include alternatives or no match.

> Resolve the text-only CodeableConcept “type 2 diabetes mellitus” in legacy mode. Is the result a semantic candidate?

For a text-only lookup, supply a standalone term without patient details. If you need an exact result, supply a coding system and code.

## Local Codex review

Use Node.js and a dedicated Codex home for OMOPHub. Its prompt hook checks every prompt submitted in that home, including prompts without the OMOPHub skill selected. The hook stops recognized chart fields and explicit requests to choose a medicine before the model can call a tool. It also explains the read-only scope for explicit requests to change synonyms on a vocabulary concept. Existing synonym lookups and code lookups for named medications can proceed. Enter only standalone terminology questions.

Run the following commands from the MCP checkout in a shell dedicated to the pilot.

```sh
pilot_profile="${XDG_DATA_HOME:-$HOME/.local/share}/omophub-codex-pilot"
mkdir -p "$pilot_profile"
CODEX_HOME="$pilot_profile" codex plugin marketplace add "$PWD/build/plugins"
CODEX_HOME="$pilot_profile" codex plugin add omophub@omophub-pilot
CODEX_HOME="$pilot_profile" codex
```

Open `/hooks`, review the installed OMOPHub `UserPromptSubmit`, `PostToolUse`, `Stop` and `PreToolUse` commands and their scripts, and trust them before testing. For requests to follow descendant pages, the first hook guides tool selection. The page hook combines IDs and truncation flags from consecutive successful reads of the same hierarchy. The read hook checks an explicit page size before the request reaches the API. The reply hook can request a missing page, then check the completed reply against the verified IDs and flag. It can request up to three corrections. Duplicate descendant reads after the final page stay local. A failed API read retains its normal error handling. The hooks keep a private per-session file under `CODEX_HOME/omophub-hierarchy` with the turn, numeric IDs and pagination metadata. The file is cleared at turn completion or on the next prompt in that session. For single-Coding requests that ask for the standard OMOP concept and CDM table, the Coding hooks check the supplied fields before the read and check both values against the resolver result. They store the terminology arguments and verified outcome under `CODEX_HOME/omophub-coding` for the turn. If the host omits a post-call event on error, the assistant is prompted to report the resolver’s own error. For a quoted vocabulary search requesting the verified OMOP ID, vocabulary code and release, the native hooks check the search arguments and compare the reply with `verified_concept`. The private turn state under `CODEX_HOME/omophub-verified-search` holds a digest of the term, the vocabulary and the verified identifiers. Fresh installs require this review. Use the same dedicated home for subsequent pilot sessions. The OpenAI upload ZIP and the Claude bundle distribute the terminology skill. The blocking prompt hook is part of the native Codex bundle.

The native Codex MCP configuration requests `vocabulary:read` at `https://mcp.omophub.com/mcp`. The OpenAI upload manifest selects CIMD. Codex exposes an explicit CIMD choice through the per-login `--oauth-client-registration cimd` option.

[Setup documentation](https://docs.omophub.com) · [Support](https://omophub.com/contact) · [Privacy policy](https://omophub.com/privacy-policy) · [Terms](https://omophub.com/terms)
