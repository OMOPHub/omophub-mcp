import { runClaudeReview } from './claude-review.mjs';
import { releaseFailure, reviewCoding, singleCodingHint } from './coding-review.mjs';

const directory = 'omophub-coding';
const tool = 'mcp__plugin_omophub_omophub__fhir_resolve';

function reviewResult(event, options) {
  const name = event.hook_event_name;
  if (
    (name === 'PostToolUse' || name === 'PostToolUseFailure') &&
    [tool, `${tool}_codeable_concept`].includes(event.tool_name)
  ) {
    const response = event.tool_response?.structuredContent ?? event.tool_response;
    const failure =
      name === 'PostToolUseFailure'
        ? releaseFailure(typeof event.error === 'string' ? event.error.split('\n') : [])
        : response?.isError && Array.isArray(response.content)
          ? releaseFailure(response.content.map((block) => block?.text))
          : undefined;
    if (failure) {
      // A tracked Coding must keep its failed attempt until Stop so a retry
      // cannot silently drop the release. Other calls only need the hint.
      return (
        reviewCoding(event, { ...options, releaseError: failure }) ?? {
          hookSpecificOutput: {
            hookEventName: name,
            additionalContext: `${failure} Stop here. Do not retry without the requested selectors.`,
          },
        }
      );
    }
    if (name === 'PostToolUse' && response?.success === true)
      event.tool_response = { structuredContent: response };
  }
  return reviewCoding(event, options);
}

await runClaudeReview({
  directory,
  tool,
  explicitRequest: /\bOMOPHub\b/i,
  hintFor: singleCodingHint,
  reviewResult,
});
