# OMOPHub

Use OMOPHub in Claude to look up OMOP concepts, map vocabulary codes, explore concept hierarchies and resolve individual FHIR codings. The connector reads terminology from the vocabularies available to your OMOPHub account. Successful API reads count toward your account’s tier quota.

## Connect

Add the OMOPHub plugin in Claude, connect the OMOPHub connector and sign in to your OMOPHub account. Approve vocabulary access when prompted. To revoke access, open **Settings → Connected Apps** in the OMOPHub dashboard and disconnect Claude. [OMOPHub dashboard](https://dashboard.omophub.com)

## Try a lookup

- “Look up ICD10CM code E11.9. Give me the source OMOP concept ID and full name.”
- “Show the standard SNOMED mappings for ICD10CM E11.9.”
- “What vocabulary, domain and code does OMOP concept 201826 have?”

Send a terminology code or term on its own. Keep patient records and identifiers out of requests. OMOPHub provides read-only terminology lookup. For clinical treatment decisions, consult a qualified clinician.

## Check a historical mapping

> For a FHIR Condition, resolve the Coding with system http://hl7.org/fhir/sid/icd-10-cm and code A05.1 using OMOP release 2024.2 and Coding.version "ICD10CM FY2025 code descriptions". Use exact mode. Which standard OMOP concept, CDM table and release identifiers does OMOPHub return?

A release selects the OMOP vocabulary snapshot. A source edition identifies the coding system version within that snapshot. You can also supply a release date such as `20240830` or an ID such as `omop-v20240830`. A CodeableConcept can carry a separate edition on each coding.

Check the returned release, date and FHIR ID before comparing mappings. If an edition is rejected, check the exact edition for that release. If the requested release is missing or archived, stop and ask the user which available release to use before another lookup. Never switch to the default release automatically. A client showing an older tool definition may need to refresh before it can request a release.

Exact mode disables semantic fallback. A source code can still map to a different standard code. If there is no match, keep the result unmapped.

## Compare codings or look up a term

> Resolve a FHIR Condition CodeableConcept with SNOMED CT codes 73211009 and 44054006. Use exact mode and contextual selection. Which coding was selected, why, and what hierarchy evidence was available?

Contextual selection weighs the available mappings, resource type and verified hierarchy. Report the reason returned by OMOPHub. The result can include alternatives or no match.

> Resolve the text-only CodeableConcept “type 2 diabetes mellitus” in legacy mode. Is the result a semantic candidate?

For a text-only lookup, supply a standalone term without patient details. If you need an exact result, supply a coding system and code.

## Claude Code

The bundle includes a terminology skill and Node.js hooks for supported Claude Code workflows. The hooks check tool inputs and replies, and use private files in the local Claude configuration directory to track results during a conversation turn.

[Documentation](https://docs.omophub.com) · [Support](https://omophub.com/contact) · [Privacy](https://omophub.com/privacy-policy) · [Terms](https://omophub.com/terms)
