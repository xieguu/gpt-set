const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { cleanClientCaches, normalizePartitionDirName } = require('../src/cache-cleaner');

async function writeSizedFile(filePath, sizeBytes) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, Buffer.alloc(sizeBytes, 0x61));
}

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

test('normalizePartitionDirName strips persist prefix and normalizes case', () => {
  assert.equal(normalizePartitionDirName('persist:gpt-env-ABC'), 'gpt-env-abc');
  assert.equal(normalizePartitionDirName('gpt-env-123'), 'gpt-env-123');
});

test('cleanClientCaches removes caches and orphan partitions while preserving cookies and site storage', async () => {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gpt-set-cache-test-'));
  try {
    const activeDir = path.join(userDataDir, 'Partitions', 'gpt-env-active-1');
    const orphanDir = path.join(userDataDir, 'Partitions', 'gpt-env-deleted-9');

    // Active partition caches (should be removed)
    await writeSizedFile(path.join(activeDir, 'Cache', 'Cache_Data', 'f_000001'), 4096);
    await writeSizedFile(path.join(activeDir, 'Code Cache', 'js', 'bundle.bin'), 2048);
    await writeSizedFile(path.join(activeDir, 'GPUCache', 'data_0'), 1024);
    await writeSizedFile(path.join(activeDir, 'Shared Dictionary', 'dict.bin'), 1024);
    await writeSizedFile(path.join(activeDir, 'Service Worker', 'CacheStorage', 'entry.dat'), 2048);

    // Active partition login/session data (MUST be preserved)
    const cookiePath = path.join(activeDir, 'Network', 'Cookies');
    const localStoragePath = path.join(activeDir, 'Local Storage', 'leveldb', '000001.ldb');
    const indexedDbPath = path.join(activeDir, 'IndexedDB', 'chatgpt.ldb');
    await writeSizedFile(cookiePath, 512);
    await writeSizedFile(localStoragePath, 512);
    await writeSizedFile(indexedDbPath, 512);

    // Orphan partition (entire folder should be removed)
    await writeSizedFile(path.join(orphanDir, 'Network', 'Cookies'), 1024);
    await writeSizedFile(path.join(orphanDir, 'Cache', 'f_000002'), 4096);

    // Top-level Electron cache (should be removed)
    await writeSizedFile(path.join(userDataDir, 'Cache', 'main_cache.bin'), 2048);

    const flushedPartitions = [];
    const result = await cleanClientCaches({
      userDataDir,
      environments: [{ id: 'active-1', partition: 'persist:gpt-env-active-1' }],
      openEnvironmentIds: [],
      clearSessionCache: async (partition) => {
        flushedPartitions.push(partition);
      },
    });

    assert.deepEqual(flushedPartitions, ['persist:gpt-env-active-1']);
    assert.equal(result.activePartitions, 1);
    assert.equal(result.removedOrphanPartitions, 1);
    assert.equal(result.skippedLockedCount, 0);
    assert.equal(result.freedBytes, 4096 + 2048 + 1024 + 1024 + 2048 + 1024 + 4096 + 2048);
    assert.equal(result.afterBytes, 512 + 512 + 512);

    // Verify login state is untouched
    assert.equal(await pathExists(cookiePath), true);
    assert.equal(await pathExists(localStoragePath), true);
    assert.equal(await pathExists(indexedDbPath), true);

    // Verify caches and orphan partition are gone
    assert.equal(await pathExists(path.join(activeDir, 'Cache')), false);
    assert.equal(await pathExists(path.join(activeDir, 'Code Cache')), false);
    assert.equal(await pathExists(path.join(activeDir, 'Service Worker', 'CacheStorage')), false);
    assert.equal(await pathExists(orphanDir), false);
    assert.equal(await pathExists(path.join(userDataDir, 'Cache')), false);
  } finally {
    await fs.rm(userDataDir, { recursive: true, force: true });
  }
});

test('cleanClientCaches handles missing Partitions directory gracefully', async () => {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gpt-set-cache-empty-'));
  try {
    const result = await cleanClientCaches({ userDataDir, environments: [] });
    assert.equal(result.beforeBytes, 0);
    assert.equal(result.afterBytes, 0);
    assert.equal(result.freedBytes, 0);
    assert.equal(result.removedOrphanPartitions, 0);
  } finally {
    await fs.rm(userDataDir, { recursive: true, force: true });
  }
});
