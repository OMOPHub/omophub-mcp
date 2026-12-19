# OMOPHub Medical Terminology

Find out what a medical code means or how it maps to a standard term. Search diagnoses in ICD-10-CM, check lab tests in LOINC, look up medications in RxNorm and explore broader or more specific terms in SNOMED CT. For data mapping, you can also look up OMOP concept IDs and resolve FHIR codings.

[Terms of service](https://omophub.com/terms)

[Privacy policy](https://omophub.com/privacy-policy)

[Support](https://omophub.com/contact)

[Documentation](https://docs.omophub.com)

## Connect your account

Connect OMOPHub in Claude, sign in to your [OMOPHub account](https://dashboard.omophub.com) and approve vocabulary access. Your account determines which vocabularies you can read. A lookup uses your existing quota. Mapping a code may take multiple reads. To revoke access, disconnect Claude in [Connected Apps](https://dashboard.omophub.com/settings?tab=connected-apps).

## Try a question

- What lab test does LOINC 718-7 identify?
- Which SNOMED CT concept does ICD-10-CM E11.9 map to?
- What name and vocabulary does OMOPHub give for concept 201826?

Send only a terminology code or term. Keep patient records and identifiers out of requests. OMOPHub is read-only and cannot choose treatments or change vocabulary data.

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

## What the plugin includes

The terminology skill guides Claude through code lookups, mappings, hierarchy pages and FHIR requests. The directory edition uses one hosted connector at `https://mcp.omophub.com/mcp`. It includes no local programs or hooks. Claude sends tool arguments to OMOPHub. Search terms and vocabulary identifiers may appear in API usage logs.

For a standalone connection, open Claude’s Connectors settings, add a custom connector with that URL, and sign in using OAuth. If you already have the directory connector, use that connection. You do not need to enter an API key.
