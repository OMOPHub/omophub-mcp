import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect, it } from 'vitest';
import { OmopHubClient } from '../../src/client/api.js';
import { formatErrorForMcp, OmopHubApiError } from '../../src/utils/errors.js';

it.each(['GET', 'POST'])(
  'rejects a %s redirect without retrying or following it',
  async (method) => {
    const calls: string[] = [];
    const server = createServer((req, res) => {
      calls.push(`${req.method} ${req.url}`);
      if (req.url === '/v1/example') {
        res.writeHead(307, { Location: '/target' });
        res.end('private redirect body');
      } else {
        res.end('{}');
      }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Unexpected address');
      const client = new OmopHubClient('fixture', `http://127.0.0.1:${addr.port}/v1`);
      const request = method === 'GET' ? client.request('/example') : client.post('/example', {});
      const error = await request.catch((e: unknown) => e);

      expect(calls).toEqual([`${method} /v1/example`]);
      expect(error).toBeInstanceOf(OmopHubApiError);
      expect(error).toMatchObject({ status: 307, info: { retryable: false } });
      expect(String(error)).not.toContain('private redirect body');
      const result = formatErrorForMcp(error, 'get_concept');
      expect(JSON.parse(result.json)).toEqual({
        error_code: 'REDIRECT_BLOCKED',
        status: 307,
        retryable: false,
      });
      expect(result.text).toContain('OMOPHUB_BASE_URL');
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  },
);

it('keeps the HTTP status handling when an upstream error uses the redirect code', async () => {
  const response = Response.json({ error: { code: 'redirect_blocked' } }, { status: 403 });
  const error = await OmopHubApiError.fromResponse(response, '/example');
  const result = formatErrorForMcp(error, 'get_concept');
  expect(JSON.parse(result.json)).toEqual({ error_code: 'ACCESS_DENIED' });
});
