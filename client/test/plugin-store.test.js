const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const {
  compareSemver,
  buildMirrorUrls,
  parseStoreRegistry,
} = require('../src/plugin-store');
const { ImagePluginManager } = require('../src/image-plugin');

test('compareSemver, buildMirrorUrls, and parseStoreRegistry handle CPA v2 store schemas', () => {
  assert.equal(compareSemver('1.2.0', '1.1.9'), 1);
  assert.equal(compareSemver('v1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('0.9.5', '1.0.0'), -1);

  const mirrors = buildMirrorUrls('https://raw.githubusercontent.com/xieguu/gpt-set/main/marketplace/registry.json');
  assert.equal(mirrors.includes('https://cdn.jsdelivr.net/gh/xieguu/gpt-set@main/marketplace/registry.json'), true);

  const parsed = parseStoreRegistry(JSON.stringify({
    schemaVersion: 2,
    storeName: 'Demo CPA Store',
    plugins: [
      {
        id: 'demo-tool',
        name: 'Demo Tool',
        version: '1.0.0',
        type: 'js-console',
        downloadUrl: './plugins/demo-tool.plugin.json',
      },
    ],
  }), 'https://cdn.jsdelivr.net/gh/xieguu/gpt-set@main/marketplace/registry.json');

  assert.equal(parsed.storeName, 'Demo CPA Store');
  assert.equal(parsed.entries.length, 1);
  assert.equal(
    parsed.entries[0].downloadUrl,
    'https://cdn.jsdelivr.net/gh/xieguu/gpt-set@main/marketplace/plugins/demo-tool.plugin.json',
  );
});

test('CPA-style plugin store supports download, hot-update, uninstall, re-download, and SHA-256 verification', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gpt-set-store-test-'));
  let remoteVersion = '1.0.0';
  let expectedSha = '';

  const makeRemotePluginBody = (ver) => JSON.stringify({
    id: 'cloud-export-md',
    name: '云端对话导出插件',
    icon: '📄',
    version: ver,
    author: 'Store Author',
    category: '效率工具',
    type: 'js-console',
    description: '测试从云端商店下载、卸载与重新下载',
    customScript: `return "version-${ver}";`,
  });

  const mockFetch = async (url) => {
    const cleanUrl = String(url).split('?')[0];
    if (cleanUrl === 'https://store.example.com/registry.json') {
      const pkgBody = makeRemotePluginBody(remoteVersion);
      const sha256 = expectedSha || createHash('sha256').update(pkgBody, 'utf8').digest('hex');
      return new Response(JSON.stringify({
        schemaVersion: 2,
        storeName: '测试云端源',
        plugins: [
          {
            id: 'cloud-export-md',
            name: '云端对话导出插件',
            icon: '📄',
            version: remoteVersion,
            author: 'Store Author',
            category: '效率工具',
            type: 'js-console',
            description: '测试从云端商店下载、卸载与重新下载',
            downloadUrl: './plugins/cloud-export-md.plugin.json',
            sha256,
          },
        ],
      }), { status: 200 });
    }
    if (cleanUrl === 'https://store.example.com/plugins/cloud-export-md.plugin.json') {
      return new Response(makeRemotePluginBody(remoteVersion), { status: 200 });
    }
    if (cleanUrl === 'https://direct.example.com/one-click.plugin.json') {
      return new Response(JSON.stringify({
        id: 'direct-one-click',
        name: '直链安装插件',
        version: '2.0.0',
        type: 'js-console',
        customScript: 'return 42;',
      }), { status: 200 });
    }
    return new Response('Not Found', { status: 404 });
  };

  try {
    const manager = new ImagePluginManager({
      app: { getPath: () => tempRoot },
      projectRoot: tempRoot, // empty seed so only remote store is used
      storeFetch: mockFetch,
      getEnvironments: () => [],
      getEnvironmentWindows: () => new Map(),
      openEnvironment: async () => ({ opened: true }),
      getMainWindow: () => null,
    });
    await manager.load();
    await manager.updateStoreSources('https://store.example.com/registry.json');

    // 1. Uninstalled cloud item appears in catalog
    let item = manager.plugins.find((p) => p.id === 'cloud-export-md');
    assert.ok(item);
    assert.equal(item.installed, false);
    assert.equal(item.localInstalled, false);
    assert.equal(item.remoteAvailable, true);

    // 2. Download & install from store
    const installed = await manager.installFromStore('cloud-export-md');
    assert.equal(installed.installed, true);
    assert.equal(installed.localInstalled, true);
    assert.equal(installed.version, '1.0.0');
    const savedPath = path.join(manager.pluginsDir, 'cloud-export-md.plugin.json');
    await assert.doesNotReject(() => fs.access(savedPath));

    // 3. Remote publishes v1.2.0 -> hasUpdate becomes true, hot-update upgrades local file
    remoteVersion = '1.2.0';
    await manager.refreshStore();
    item = manager.plugins.find((p) => p.id === 'cloud-export-md');
    assert.equal(item.hasUpdate, true);
    assert.equal(item.remoteVersion, '1.2.0');

    const upgraded = await manager.installFromStore('cloud-export-md');
    assert.equal(upgraded.version, '1.2.0');
    assert.equal(upgraded.hasUpdate, false);

    // 4. Uninstall deletes local file, YET plugin stays in store catalog ready to re-download!
    await manager.deletePlugin('cloud-export-md');
    await assert.rejects(() => fs.access(savedPath));
    item = manager.plugins.find((p) => p.id === 'cloud-export-md');
    assert.ok(item, 'uninstalled store plugin remains visible in cloud store list');
    assert.equal(item.installed, false);
    assert.equal(item.localInstalled, false);
    assert.equal(item.remoteAvailable, true);

    // 5. Re-download after uninstall restores local file seamlessly!
    const redownloaded = await manager.installFromStore('cloud-export-md');
    assert.equal(redownloaded.installed, true);
    assert.equal(redownloaded.localInstalled, true);
    await assert.doesNotReject(() => fs.access(savedPath));

    // 6. Tampered SHA-256 is rejected
    await manager.deletePlugin('cloud-export-md');
    expectedSha = '0'.repeat(64);
    await manager.refreshStore();
    await assert.rejects(() => manager.installFromStore('cloud-export-md'), /SHA-256/);

    // 7. Direct URL installation works
    const direct = await manager.installFromUrl('https://direct.example.com/one-click.plugin.json');
    assert.equal(direct.id, 'direct-one-click');
    assert.equal(direct.installed, true);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
