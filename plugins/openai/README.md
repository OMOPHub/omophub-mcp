# OMOPHub Medical Terminology for ChatGPT

Look up medical terms and codes for diagnoses, lab tests and medications. Search by name or code, check a standard mapping when one exists, and explore broader or more specific terms.

## Connect an account

Open **OMOPHub Medical Terminology** in the ChatGPT plugin directory and choose **Connect**. Sign in to OMOPHub and approve read-only vocabulary access and permission to stay connected between sessions. This lets ChatGPT renew access when your token expires. If you connected an earlier version, you may need to reconnect to approve this permission.

The plugin uses the vocabularies and monthly read allowance of the account you connect. A mapping or paginated lookup can use more than one read.

In a chat with the plugin enabled, try “What lab test does LOINC 718-7 identify?” Provide just the vocabulary term or code. Keep patient and chart information out of your prompts.

OMOPHub supports read-only terminology research. It cannot change a vocabulary or recommend a treatment. To revoke access, open Settings → Connected Apps in the OMOPHub dashboard and disconnect ChatGPT.

## Check a historical mapping

> For a FHIR Condition, resolve the Coding with system http://hl7.org/fhir/sid/icd-10-cm and code A05.1 using OMOP release 2024.2 and Coding.version "ICD10CM FY2025 code descriptions". Which standard OMOP concept, CDM table and release identifiers does OMOPHub return?

A release selects the OMOP vocabulary snapshot. A source edition identifies the coding system version within that snapshot. You can also supply a release date such as `20240830` or an ID such as `omop-v20240830`. A CodeableConcept can carry a separate edition on each coding.

Check the returned release, date and FHIR ID before comparing mappings. If an edition is rejected, check the exact edition for that release. If the requested release is missing or archived, stop and ask the user which available release to use before another lookup. Never switch to the default release automatically. A client showing an older tool definition may need to refresh before it can request a release.

[Documentation](https://docs.omophub.com) · [Support](https://omophub.com/contact) · [Privacy policy](https://omophub.com/privacy-policy) · [Terms](https://omophub.com/terms)
