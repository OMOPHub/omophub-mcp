import { expect, it } from 'vitest';
import manifest from '../plugins/openai/mcp.json';

it('requests read-only vocabulary access and token renewal for ChatGPT', () => {
  const server = manifest.mcpServers.omophub;
  const auth = server.extensions['com.openai'].auth;
  expect(auth.type).toBe('oauth');
  expect(auth.client.mode).toBe('cimd');
  expect(auth.authorizationUrl).toBe('https://dashboard.omophub.com/api/auth/oauth2/authorize');
  expect(auth.tokenUrl).toBe('https://dashboard.omophub.com/api/auth/oauth2/token');
  expect([...auth.baseScopes].sort()).toEqual(['offline_access', 'vocabulary:read']);
});
