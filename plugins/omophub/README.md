# OMOPHub Medical Terminology

Find and map medical codes for research and data engineering. Look up a lab test in LOINC, map a diagnosis from ICD-10-CM to SNOMED CT or check a medication name in RxNorm. You can also explore medical concept hierarchies and resolve a FHIR Coding to an OMOP concept and table.

## Connect

1. Install and enable OMOPHub in the local Antigravity app, CLI or IDE with support for OAuth client metadata documents. Remote Agents are outside this release.
2. Open the plugin’s MCP settings, select **omophub** and sign in to [OMOPHub](https://dashboard.omophub.com). Approve vocabulary access. If you already configured the same server separately, use one connection to avoid duplicate tools.
3. Ask “What vocabulary and name does OMOPHub give for concept 201826?” Check that Antigravity calls the OMOPHub lookup tool.

The plugin connects to https://mcp.omophub.com/mcp over HTTPS. No API key is needed. Your OMOPHub account determines vocabulary access and usage limits. Mapping and paginated queries can use several reads.

## Use terminology only

Send only terminology terms, codes or concept IDs. Keep clinical notes, patient records and identifiers out of prompts and tool inputs. OMOPHub provides read-only terminology lookups and cannot change vocabularies or recommend treatment.

To revoke access, disconnect Google Antigravity under [Settings → Connected Apps](https://dashboard.omophub.com/settings?tab=connected-apps). Disable or remove the plugin in Antigravity to stop using it locally.

[Documentation](https://docs.omophub.com) · [Support](https://omophub.com/contact) · [Privacy](https://omophub.com/privacy-policy) · [Terms](https://omophub.com/terms)
