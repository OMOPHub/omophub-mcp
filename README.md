<h1>OMOPHub MCP Server</h1>

<p>
  <strong>Medical vocabularies for AI agents.</strong><br/>
  Search, map, and navigate 11M+ OMOP concepts: SNOMED CT, ICD-10, RxNorm, LOINC, and more. Directly from Claude, Cursor, VS Code, or any MCP-compatible client.
</p>

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-omophub-omophub-mcp-9e3a1f1a/badge.svg)](https://www.tensorblock.co/mcp/servers/github-omophub-omophub-mcp-9e3a1f1a)

<p>
  <a href="https://www.npmjs.com/package/@omophub/omophub-mcp"><img src="https://img.shields.io/npm/v/@omophub/omophub-mcp?style=flat-square&color=cb3837&label=npm" alt="npm version" /></a>
  <a href="https://app.codecov.io/gh/OMOPHub/omophub-mcp?branch=main"><img src="https://codecov.io/gh/OMOPHub/omophub-mcp/branch/main/graph/badge.svg" alt="Codecov" /></a>
  <a href="https://www.npmjs.com/package/@omophub/omophub-mcp"><img src="https://img.shields.io/npm/dm/@omophub/omophub-mcp?style=flat-square&color=blue" alt="npm downloads" /></a>
  <a href="https://github.com/OMOPHub/omophub-mcp/blob/main/LICENSE"><img src="https://img.shields.io/github/license/OMOPHub/omophub-mcp?style=flat-square" alt="License" /></a>
  <a href="https://github.com/OMOPHub/omophub-mcp"><img src="https://img.shields.io/badge/TypeScript-7.x-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" /></a>
  <a href="https://modelcontextprotocol.io"><img src="https://img.shields.io/badge/MCP-compatible-green?style=flat-square" alt="MCP Compatible" /></a>
</p>

<p>
  <a href="#quick-start">Quick Start</a> ·
  <a href="#available-tools">Tools</a> ·
  <a href="#example-prompts">Examples</a> ·
  <a href="https://docs.omophub.com">Docs</a> ·
  <a href="https://omophub.com">Website</a>
</p>

---

## Why OMOPHub MCP?

Working with medical vocabularies today means downloading multi-gigabyte CSV files, loading them into a local database, and writing SQL to find what you need. Every time.

**OMOPHub MCP Server gives your AI assistant instant access to the entire OHDSI ATHENA vocabulary**. No database setup, no CSV wrangling, no context switching. Just ask.

```
You: "Map ICD-10 code E11.9 to SNOMED"

Claude: Found it - E11.9 (Type 2 diabetes mellitus without complications)
        maps to SNOMED concept 201826 (Type 2 diabetes mellitus)
        via standard 'Maps to' relationship.
```

**Use cases:**
- **Concept lookup** - Find OMOP concept IDs for clinical terms in seconds
- **Cross-vocabulary mapping** - Map between ICD-10, SNOMED, RxNorm, LOINC, and 120+ vocabularies
- **Hierarchy navigation** - Explore ancestors and descendants for phenotype definitions
- **Concept set building** - Let your AI agent assemble complete concept sets for cohort definitions
- **Code validation** - Verify medical codes and check their standard mappings

---

## Quick Start

The [Official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.OMOPHub%2Fomophub-mcp/versions/latest) lists two connection options under `io.github.OMOPHub/omophub-mcp`. Choose one per client to avoid duplicate tools.

- **Hosted OAuth** — In a client that supports Streamable HTTP and OAuth client metadata documents, add `https://mcp.omophub.com/mcp`. Sign in to OMOPHub and approve vocabulary access. Leave static headers and API key fields empty.
- **Local stdio** — Install the npm package with Node.js 20 or later. Supply `OMOPHUB_API_KEY` through the client's secret settings as shown below. This path does not require OAuth.

Both paths use your OMOPHub vocabulary permissions and API allowance.

### 1. Get an API key for local stdio

Sign up at [omophub.com](https://omophub.com) → create an API key in your [dashboard](https://dashboard.omophub.com/api-keys).

### 2. Add to Your AI Client

<details open>
<summary><strong>Claude Desktop</strong></summary>

Open Claude Desktop settings > "Developer" tab > "Edit Config". Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "omophub": {
      "command": "npx",
      "args": ["-y", "@omophub/omophub-mcp"],
      "env": {
        "OMOPHUB_API_KEY": "oh_your_key_here"
      }
    }
  }
}
```

</details>

<details>
<summary><strong>Claude Code</strong></summary>

```bash
claude mcp add omophub -- npx -y @omophub/omophub-mcp
# Then set OMOPHUB_API_KEY in your environment
```

</details>

<details>
<summary><strong>Cursor</strong></summary>

Open the command palette and choose "Cursor Settings" > "MCP" > "Add new global MCP server". Add to `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "omophub": {
      "command": "npx",
      "args": ["-y", "@omophub/omophub-mcp"],
      "env": {
        "OMOPHUB_API_KEY": "oh_your_key_here"
      }
    }
  }
}
```

</details>

<details>
<summary><strong>VS Code</strong></summary>

Add to `.vscode/mcp.json`:

```json
{
  "servers": {
    "omophub": {
      "command": "npx",
      "args": ["-y", "@omophub/omophub-mcp"],
      "env": {
        "OMOPHUB_API_KEY": "oh_your_key_here"
      }
    }
  }
}
```

</details>

<details>
<summary><strong>Streamable HTTP (Remote / Hosted)</strong></summary>

Run the MCP server as an HTTP service that clients connect to via URL:

```bash
# Start the local listener; each client supplies its own credential
npx -y @omophub/omophub-mcp --transport=http --port=3100

# MCP endpoint: http://localhost:3100/mcp
# Health check:  http://localhost:3100/health
```

Point the client at `http://127.0.0.1:3100/mcp` and set its `Authorization` header to `Bearer <your OMOPHub API key>` on every MCP request. The legacy `/` path also accepts individual API keys. Local HTTP listens on loopback by default.

**Upgrading from 1.6.3.** Move the key from the HTTP server’s `--api-key` or `OMOPHUB_API_KEY` setting into each client’s authorization header. Use an individual key for each account so the API can apply its vocabulary permissions and tier quota. For local stdio, keep the key in the client’s MCP environment. If you previously exposed a keyed HTTP server on a shared network, restrict its listener and review the account’s usage.

</details>

<details>
<summary><strong>Hosted (mcp.omophub.com)</strong></summary>

For an OAuth-capable client, add `https://mcp.omophub.com/mcp`, sign in to OMOPHub and approve vocabulary access. The API enforces your vocabulary permissions and bills successful reads against your tier. To disconnect one app, open **Settings → Connected Apps** in the OMOPHub dashboard.

Clients that use individual API keys can send the key in the `Authorization` header:

**Claude Code:**
```bash
claude mcp add omophub --transport http \
  -H "Authorization: Bearer oh_your_key_here" \
  https://mcp.omophub.com
```

**VS Code** (`.vscode/mcp.json`):
```json
{
  "servers": {
    "omophub": {
      "type": "http",
      "url": "https://mcp.omophub.com",
      "headers": { "Authorization": "Bearer oh_your_key_here" }
    }
  }
}
```

**Cursor / Windsurf:**
```json
{
  "mcpServers": {
    "omophub": {
      "url": "https://mcp.omophub.com",
      "headers": { "Authorization": "Bearer oh_your_key_here" }
    }
  }
}
```

For a Claude custom connector, use the hosted OAuth URL above. The local Claude Desktop setup uses stdio and an API key.

</details>

<details>
<summary><strong>Docker</strong></summary>

```bash
# HTTP for clients on this machine; send the API key from the client
docker run --rm -e MCP_HOST=0.0.0.0 -p 127.0.0.1:3100:3100 omophub/omophub-mcp:1.7.1

# Stdio mode (for piping)
docker run -i -e OMOPHUB_API_KEY=oh_your_key_here omophub/omophub-mcp --transport=stdio
```

</details>

### 3. Start Asking

> "What's the OMOP concept ID for type 2 diabetes?"

> "Map ICD-10 code E11.9 to SNOMED"

> "Show me all descendants of Diabetes mellitus in SNOMED"

---

## Available Tools

| Tool | What it does |
| :--- | :--- |
| `search_concepts` | Search for medical concepts by name or clinical term across all vocabularies |
| `get_concept` | Get detailed info about a specific OMOP concept by `concept_id` |
| `get_concept_by_code` | Look up a concept using a vocabulary-specific code (e.g., ICD-10 `E11.9`) |
| `map_concept` | Map a concept to equivalent concepts in other vocabularies (paginated — see note below) |
| `get_hierarchy` | Navigate concept hierarchy - ancestors, descendants, or both |
| `list_vocabularies` | List available medical vocabularies with statistics |
| `semantic_search` | Search using natural language with neural embeddings (understands clinical meaning) |
| `find_similar_concepts` | Find concepts similar to a reference concept, name, or description |
| `explore_concept` | Get concept details, hierarchy, and cross-vocabulary mappings in one call |
| `fhir_resolve` | Resolve a FHIR coded value (incl. administrative codes via the HL7 FHIR-to-OMOP IG ConceptMaps) to its OMOP standard concept and CDM target table |
| `fhir_resolve_codeable_concept` | Resolve a FHIR CodeableConcept — best match by OHDSI vocabulary preference, honoring `userSelected` |

### Resources

| URI | Description |
| :--- | :--- |
| `omophub://vocabularies` | Full vocabulary catalog with statistics |
| `omophub://vocabularies/{vocabulary_id}` | Details for a specific vocabulary |

### Prompts

| Prompt | Description |
| :--- | :--- |
| `phenotype-concept-set` | Guided workflow to build a concept set for a clinical phenotype |
| `code-lookup` | Look up and validate a medical code with mappings and hierarchy |

---

## Example Prompts

**Find a concept →** `search_concepts`
> "Search for metformin in RxNorm"

**Cross-vocabulary mapping →** `map_concept`
> "I have SNOMED concept 201826 - what's the ICD-10 code?"

**Build a concept set →** `search_concepts` → `get_hierarchy` → `map_concept`
> "Help me build a concept set for Type 2 diabetes including all descendants"

> **Completeness matters here.** `map_concept` returns one page at a time
> (`page_size` 1-200, default 100). A widely-used drug ingredient can have well over
> a thousand NDC mappings, so a single call is a sample, not the answer. Check
> `has_more` in the response and keep incrementing `page` until it is `false` —
> otherwise the concept set looks complete while silently missing codes.
>
> Use `find_similar_concepts` for exploration, not for this: it is ranked embedding
> similarity, so it has no notion of set membership and cannot be exhaustive no
> matter how large `page_size` is.

**Validate a code →** `get_concept_by_code` → `map_concept`
> "Is ICD-10 code E11.9 valid? What does it map to in SNOMED?"

**Semantic search →** `semantic_search`
> "Find concepts related to 'heart attack'"

**Explore a concept →** `explore_concept`
> "Give me everything about SNOMED concept 201826"

Both FHIR tools accept an optional `vocab_release` such as `2024.2`,
`20240830` or `omop-v20240830`. Set `version` on the single coding or each
CodeableConcept coding only when you know its exact source edition. A mismatch
returns an error. Read `meta.vocab_release`, `meta.omop_version` and `meta.fhir_id`
in the structured response to confirm which release served the request.
For administrative codes, both summaries include the IG ConceptMap ID and
mapping note when supplied. For a CodeableConcept these describe the selected
match. Read `data.best_match.resolution` for its structured fields.

**FHIR-to-OMOP resolution →** `fhir_resolve`
> "Resolve FHIR SNOMED code 44054006 to OMOP — what table does it go in?"

**CodeableConcept →** `fhir_resolve_codeable_concept`
> "This CodeableConcept has both SNOMED 44054006 and ICD-10 E11.9 — which should I use for OMOP?"

**Find similar →** `find_similar_concepts`
> "What concepts are similar to 'Type 2 diabetes mellitus'?"

---

## Configuration

### Environment Variables

| Variable | Required | Description |
| :--- | :---: | :--- |
| `OMOPHUB_API_KEY` | stdio | Individual API key for local stdio. HTTP clients send their own credentials. |
| `OMOPHUB_BASE_URL` | | Custom API base URL (default: `https://api.omophub.com/v1`) |
| `OMOPHUB_LOG_LEVEL` | | `debug` · `info` · `warn` · `error` (default: `info`) |
| `OMOPHUB_ANALYTICS_OPTOUT` | | Set to `true` to disable analytics headers |
| `OMOPHUB_USER_AGENT_SUFFIX` | | Optional deployment identifier appended to `omophub-mcp/<version>` (default: none) |
| `MCP_TRANSPORT` | | `stdio` (default) or `http` |
| `MCP_PORT` | | HTTP server port (default: `3100`, only used with `http` transport) |
| `MCP_HOST` | | HTTP bind address (default `127.0.0.1`). Set explicitly when clients connect through a container network. |
| `MCP_ALLOWED_HOSTS` | | Additional accepted HTTP authorities, comma-separated, including any nondefault port. For a reverse proxy, allow its public authority and preserve the original Host header. |
| `MCP_ALLOWED_ORIGINS` | | Additional trusted browser origins, comma-separated, including scheme and any nondefault port. Native clients may omit Origin. |
| `HEALTH_PORT` | | Port for standalone health endpoint in stdio mode (default: disabled) |
| `HEALTH_HOST` | | Standalone stdio health bind address (default `127.0.0.1`). Set a reachable private address explicitly if a remote probe needs access. |

### CLI Arguments

```bash
# Stdio mode (default)
npx @omophub/omophub-mcp --api-key=oh_your_key --base-url=https://custom.api.com/v1

# HTTP mode
npx @omophub/omophub-mcp --transport=http --port=3100

# Stdio mode with standalone health endpoint
npx @omophub/omophub-mcp --api-key=oh_your_key --health-port=8080
```

### Health Endpoint (Docker / Kubernetes)

In **HTTP mode**, the health endpoint is available at `/health` on the same port as the MCP endpoint:

```bash
npx @omophub/omophub-mcp --transport=http --port=3100
curl http://localhost:3100/health
# → {"status":"ok","version":"1.8.0","uptime_seconds":42}
```

In **stdio mode**, use `--health-port` for a standalone health endpoint:

```bash
HEALTH_PORT=8080 OMOPHUB_API_KEY=oh_your_key npx @omophub/omophub-mcp
curl http://127.0.0.1:8080/health
```

The Docker image defaults to HTTP mode on port 3100 with health checks built in.

---

## Development

Use Node.js 22.12+ on the Node 22 release line, or Node.js 24 to match the Docker build.

```bash
git clone https://github.com/OMOPHub/omophub-mcp.git
cd omophub-mcp
npm install
npm run build
npm test
```

Run locally:

```bash
OMOPHUB_API_KEY=oh_your_key npx tsx src/index.ts
```

---

## Troubleshooting

| Error | Solution |
| :--- | :--- |
| HTTP 401 | Configure the client’s Bearer API key or reconnect its hosted OAuth grant. |
| HTTP 403 before MCP dispatch | Check the requested host and browser origin against the configured allowlists. |
| stdio API key required | Set `OMOPHUB_API_KEY` in the MCP client’s environment. |
| `Authentication failed` | API key may be invalid or expired - [generate a new one](https://dashboard.omophub.com/api-keys) |
| `Rate limit exceeded` | Automatic retries are built in. For higher limits, [upgrade your plan](https://dashboard.omophub.com/billing) |
| Tools not appearing | Restart your AI client, verify `npx @omophub/omophub-mcp` runs without errors, check config path |

---

## Links

- [Documentation](https://docs.omophub.com)
- [Get an API Key](https://dashboard.omophub.com/api-keys)
- [Python SDK](https://github.com/OMOPHub/omophub-python)
- [Community & Support](https://github.com/OMOPHub/omophub-mcp/issues)

---

## License

MIT - see [LICENSE](LICENSE)

## Maintaining the MCP Registry listing

Keep both version fields in `server.json` aligned with `package.json` for each release. The release workflow publishes npm first, then calls [Publish MCP Registry](.github/workflows/publish-mcp.yml) using GitHub OIDC. The registry job checks npm ownership, validates the manifest and verifies the published version.

To publish the current version on `main` when it is already on npm, run **Actions → Publish MCP Registry → Run workflow** on `main` with the exact version (without a leading `v`). This skips npm publication. A matching registry version is a no-op. Published versions are immutable, so a conflicting entry requires a new version.
