import assert from 'node:assert/strict';
import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const read = (file) => JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
const pkg = read('package.json');
const manifest = read('server.json');
const version = encodeURIComponent(pkg.version);
const registry = 'https://registry.modelcontextprotocol.io/v0.1/servers/';
const entry = registry + encodeURIComponent(pkg.mcpName) + '/versions/' + version;

export function checkManifest(server, requested) {
  assert.ok(requested === pkg.version || requested === 'v' + pkg.version, 'Requested version must match package.json in this checkout');
  assert.equal(server.name, pkg.mcpName);
  assert.equal(server.version, pkg.version);
  assert.equal(server.packages.length, 1);
  const local = server.packages[0];
  assert.equal(local.registryType, 'npm');
  assert.equal(local.identifier, pkg.name);
  assert.equal(local.version, pkg.version);
  assert.equal(local.transport.type, 'stdio');
  const [key] = local.environmentVariables;
  assert.equal(key.name, 'OMOPHUB_API_KEY');
  assert.equal(key.isSecret, true);
  assert.equal(key.isRequired, true);
  assert.ok(!('value' in key) && !('default' in key), 'Never publish an API key');
  assert.deepEqual(server.remotes, [{ type: 'streamable-http', url: 'https://mcp.omophub.com/mcp' }]);
}

export async function lookup(url, allowMissing = false, request = fetch, wait = delay) {
  // A new release may take a short time to reach the registry's read API.
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await request(url, { signal: AbortSignal.timeout(15000) });
    } catch (error) {
      if (attempt >= 5) throw error;
      await wait(5000);
      continue;
    }
    if (response.ok) return response.json();
    if (response.status === 404 && allowMissing) return null;
    if (attempt >= 5 || (response.status !== 404 && response.status < 500)) {
      throw new Error(`GET ${url} returned ${response.status}`);
    }
    await wait(5000);
  }
}

export async function checkPublication(requested, get = lookup) {
  checkManifest(manifest, requested);
  const npm = await get(`https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/${version}`);
  assert.equal(npm.name, pkg.name);
  assert.equal(npm.version, pkg.version);
  assert.equal(npm.mcpName, manifest.name);
  const existing = await get(entry, true);
  if (existing === null) return true;
  verify(existing);
  return false;
}

function verify(record) {
  assert.deepEqual(record.server, manifest, 'Published version differs from server.json');
  assert.equal(record._meta['io.modelcontextprotocol.registry/official'].status, 'active');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'check') {
    const publish = await checkPublication(process.env.REQUESTED_VERSION);
    appendFileSync(process.env.GITHUB_OUTPUT, `publish=${publish}\n`);
  } else {
    assert.equal(process.argv[2], 'verify');
    verify(await lookup(entry));
    process.stdout.write(`Verified ${entry}\n`);
  }
}
