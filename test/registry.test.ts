import { expect, it, vi } from 'vitest';
import pkg from '../package.json';
import { checkManifest, checkPublication } from '../scripts/registry.mjs';
import server from '../server.json';

const active = { 'io.modelcontextprotocol.registry/official': { status: 'active' } };

it('keeps the release, npm package and two installation methods aligned', () => {
  checkManifest(server, pkg.version);
  expect(() => checkManifest(server, 'wrong-tag')).toThrow();
  expect(() => checkManifest({ ...server, remotes: [] }, pkg.version)).toThrow();
  const local = structuredClone(server);
  local.packages[0].environmentVariables[0].isSecret = false;
  expect(() => checkManifest(local, pkg.version)).toThrow();
});

it('publishes a missing version only after checking the exact npm release', async () => {
  const get = vi.fn().mockResolvedValueOnce(pkg).mockResolvedValueOnce(null);
  expect(await checkPublication(`v${pkg.version}`, get)).toBe(true);
  expect(get.mock.calls[0][0]).toContain(`${encodeURIComponent(pkg.name)}/${pkg.version}`);
  expect(get.mock.calls[1][0]).toContain(
    `${encodeURIComponent(pkg.mcpName)}/versions/${pkg.version}`,
  );
  const wrongOwner = vi.fn().mockResolvedValueOnce({ ...pkg, mcpName: 'wrong' });
  await expect(checkPublication(pkg.version, wrongOwner)).rejects.toThrow();
  expect(wrongOwner).toHaveBeenCalledTimes(1);
});

it('skips an exact retry but rejects conflicting immutable metadata', async () => {
  const get = vi.fn().mockResolvedValueOnce(pkg).mockResolvedValueOnce({ server, _meta: active });
  expect(await checkPublication(pkg.version, get)).toBe(false);
  get
    .mockResolvedValueOnce(pkg)
    .mockResolvedValueOnce({ server: { ...server, remotes: [] }, _meta: active });
  await expect(checkPublication(pkg.version, get)).rejects.toThrow(/differs/);
});
