# OMOPHub Medical Terminology

Find out what a medical code means or how it maps to a standard term. Search diagnoses in ICD-10-CM, check lab tests in LOINC, look up medications in RxNorm and explore broader or more specific terms in SNOMED CT. For data mapping, you can also look up OMOP concept IDs and resolve FHIR codings.

## Connect your account

Connect OMOPHub in Claude, sign in to your [OMOPHub account](https://dashboard.omophub.com) and approve vocabulary access. Your account determines which vocabularies you can read. A lookup uses your existing quota. Mapping a code may take multiple reads. To revoke access, disconnect Claude in [Connected Apps](https://dashboard.omophub.com/settings?tab=connected-apps).

## Try a question

- What lab test does LOINC 718-7 identify?
- Which SNOMED CT concept does ICD-10-CM E11.9 map to?
- What name and vocabulary does OMOPHub give for concept 201826?

Send only a terminology code or term. Keep patient records and identifiers out of requests. OMOPHub is read-only and cannot choose treatments or change vocabulary data.

## Claude Code

This bundle includes Node.js hooks for Claude Code. When enabled, they inspect prompts locally, check tool inputs and compare replies with returned terminology. They use per-session files under the Claude configuration directory to track results during a turn. The hosted connector handles vocabulary requests through OAuth.

[Documentation](https://docs.omophub.com) · [Support](https://omophub.com/contact) · [Privacy](https://omophub.com/privacy-policy) · [Terms](https://omophub.com/terms)
