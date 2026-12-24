# OMOPHub Medical Terminology for Microsoft 365 Copilot

This is a tenant pilot for **one** read-only action, `get_concept`. Use the declarative agent in Copilot Chat. A Microsoft tenant controls access to the agent. Each user approves a separate OMOPHub OAuth connection. Tenant membership does not determine the OMOPHub quota owner. No Graph access, tenant synchronization, service key or new OMOPHub account provisioning is needed here.

## Local checks

From the MCP repository root, use Node with the repository dev dependencies installed and Python 3.10+ in an isolated environment.

```sh
python3 -m venv .venv-copilot
.venv-copilot/bin/python -m pip install 'jsonschema[format-nongpl]>=4.23,<5'
.venv-copilot/bin/python plugins/microsoft-365/build.py --schemas .venv-copilot/schemas
```

The first run downloads three Microsoft JSON schemas into the supplied cache and checks their SHA-256 digests. Later runs work offline. On a digest mismatch inspect the upstream schema changes before updating the hash. The script runs the real MCP server in memory with a synthetic API client, validates the package and reads back the ZIP in memory. A dry run writes no upload artifact. Local API call counts do not measure production billing.

`tools.json` captures the selected input schemas and read-only annotations. Exact-code lookup and mapping are future actions covered by regression tests only. To intentionally refresh the snapshot after reviewing server changes run `node --import tsx plugins/microsoft-365/contract.mjs --update` and inspect the diff. The two PNGs are renders of the OMOPHub landing page logo.

## Tenant pilot

1. Confirm a work account with admin access and an eligible unmetered Copilot test environment. Keep the pilot group small. Do not enable billing or activate trials. Confirm that the organization permits custom packages and external OAuth.
2. Provision a separate OMOPHub pilot OAuth client for the exact redirect `https://teams.microsoft.com/api/platform/v1.0/oAuthRedirect`. Use authorization code, S256 PKCE and scopes `vocabulary:read offline_access`. The OMOPHub dashboard's Microsoft login registration has a different purpose and callback.
3. In the [Teams developer portal](https://dev.teams.microsoft.com), use Tools → OAuth client registration. Set the base URL to `https://mcp.omophub.com/mcp`. Use [OMOPHub discovery](https://dashboard.omophub.com/.well-known/oauth-authorization-server/api/auth) for the authorization and token endpoints. Use the token endpoint for refresh. Use My organization only and Any Teams app per [Microsoft's MCP guidance](https://learn.microsoft.com/en-us/plugins/plugin-authentication-oauth). Store any required credentials only in the approved vault.
4. Supply only the Microsoft OAuth **configuration ID** as `COPILOT_AUTH_CONFIG_ID`. Never use the client ID, secret, bearer token or OMOPHub key. The builder checks syntax only. Verify the registration in the correct tenant.

```sh
.venv-copilot/bin/python plugins/microsoft-365/build.py --schemas .venv-copilot/schemas \
  --auth-config-id "$COPILOT_AUTH_CONFIG_ID" --output omophub-copilot-pilot.zip
```

5. Validate in the portal before [group installation](https://learn.microsoft.com/en-us/plugins/deploy-plugin). As a non-admin ask “What name and vocabulary does OMOP concept 201826 have?” Verify Type 2 diabetes mellitus, SNOMED, one API settlement on the correct owner and no duplicate call. Check a user outside the group cannot use the pilot. Verify refresh preserves the grant and disconnect blocks old access with zero reads. Stop if the resource audience is missing, a charge is unexpected or any tool beyond the pinned lookup is exposed.
6. Withdraw the pilot assignment, uninstall the pilot, revoke its grants and retire the pilot registrations. Leave other host credentials alone.

See [pinned MCP tools](https://learn.microsoft.com/en-us/plugins/plugin-dynamic-tool-discovery) and [Microsoft 365 publishing prerequisites](https://learn.microsoft.com/en-us/plugins/publish-plugin-publicly). This app ID is reserved for the pilot only. Never submit the pilot as a public offer.
