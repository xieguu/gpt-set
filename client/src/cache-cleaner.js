const fs = require('node:fs/promises');
const path = require('node:path');

const CACHE_SUBDIR_SEGMENTS = [
  ['Cache'],
  ['Code Cache'],
  ['GPUCache'],
  ['DawnGraphiteCache'],
  ['DawnWebGPUCache'],
  ['GrShaderCache'],
  ['ShaderCache'],
  ['GraphiteDawnCache'],
  ['Shared Dictionary'],
  ['Service Worker', 'CacheStorage'],
];

const TOP_LEVEL_CACHE_DIRS = [
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'Shared Dictionary',
];

function normalizePartitionDirName(partition) {
  return String(partition || '')
    .trim()
    .replace(/^persist:/i, '')
    .toLowerCase();
}

async function getDirectoryBytes(targetPath) {
  let total = 0;
  let stat;
  try {
    stat = await fs.lstat(targetPath);
  } catch {
    return 0;
  }
  if (!stat.isDirectory()) return stat.isFile() ? stat.size : 0;

  let entries;
  try {
    entries = await fs.readdir(targetPath, { withFileTypes: true });
  } catch {
    return 0;
  }

  for (const entry of entries) {
    const fullPath = path.join(targetPath, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      total += await getDirectoryBytes(fullPath);
    } else if (entry.isFile()) {
      try {
        const fileStat = await fs.lstat(fullPath);
        total += fileStat.size;
      } catch {
        // Ignore transient or unreadable files.
      }
    }
  }
  return total;
}

async function removePathBestEffort(targetPath) {
  let stat;
  try {
    stat = await fs.lstat(targetPath);
  } catch {
    return { existed: false, removed: false, skippedLocked: 0 };
  }

  try {
    await fs.rm(targetPath, { recursive: true, force: true });
    return { existed: true, removed: true, skippedLocked: 0 };
  } catch (error) {
    if (!stat.isDirectory()) {
      return { existed: true, removed: false, skippedLocked: 1, error };
    }
  }

  // Fallback for Windows locked files inside an open partition: remove unlocked files individually.
  let skippedLocked = 0;
  let entries = [];
  try {
    entries = await fs.readdir(targetPath, { withFileTypes: true });
  } catch {
    return { existed: true, removed: false, skippedLocked: 1 };
  }

  for (const entry of entries) {
    const childPath = path.join(targetPath, entry.name);
    const childResult = await removePathBestEffort(childPath);
    skippedLocked += childResult.skippedLocked;
  }

  try {
    await fs.rmdir(targetPath);
    return { existed: true, removed: true, skippedLocked };
  } catch {
    return { existed: true, removed: skippedLocked === 0, skippedLocked: Math.max(skippedLocked, 1) };
  }
}

async function cleanClientCaches({
  userDataDir,
  environments = [],
  openEnvironmentIds = [],
  clearSessionCache = null,
} = {}) {
  if (!userDataDir) throw new Error('userDataDir is required.');

  const activePartitionNames = new Set();
  for (const env of environments) {
    const dirName = normalizePartitionDirName(env?.partition || (env?.id ? `gpt-env-${env.id}` : ''));
    if (dirName) activePartitionNames.add(dirName);
  }

  const partitionsDir = path.join(userDataDir, 'Partitions');
  let beforeBytes = await getDirectoryBytes(partitionsDir);
  for (const name of TOP_LEVEL_CACHE_DIRS) {
    beforeBytes += await getDirectoryBytes(path.join(userDataDir, name));
  }

  if (typeof clearSessionCache === 'function') {
    for (const env of environments) {
      if (!env?.partition) continue;
      try {
        await clearSessionCache(env.partition);
      } catch {
        // Best-effort live session cache flush.
      }
    }
  }

  let activePartitions = 0;
  let cleanedCacheDirs = 0;
  let removedOrphanPartitions = 0;
  let skippedLockedCount = 0;

  let partitionEntries = [];
  try {
    partitionEntries = await fs.readdir(partitionsDir, { withFileTypes: true });
  } catch {
    partitionEntries = [];
  }

  for (const entry of partitionEntries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const partitionPath = path.join(partitionsDir, entry.name);
    const normalized = entry.name.toLowerCase();

    if (activePartitionNames.has(normalized)) {
      activePartitions += 1;
      for (const segments of CACHE_SUBDIR_SEGMENTS) {
        const cachePath = path.join(partitionPath, ...segments);
        const result = await removePathBestEffort(cachePath);
        if (result.existed) {
          if (result.removed) cleanedCacheDirs += 1;
          skippedLockedCount += result.skippedLocked;
        }
      }
    } else {
      const result = await removePathBestEffort(partitionPath);
      if (result.existed) {
        if (result.removed) removedOrphanPartitions += 1;
        skippedLockedCount += result.skippedLocked;
      }
    }
  }

  for (const name of TOP_LEVEL_CACHE_DIRS) {
    const result = await removePathBestEffort(path.join(userDataDir, name));
    if (result.existed) {
      if (result.removed) cleanedCacheDirs += 1;
      skippedLockedCount += result.skippedLocked;
    }
  }

  let afterBytes = await getDirectoryBytes(partitionsDir);
  for (const name of TOP_LEVEL_CACHE_DIRS) {
    afterBytes += await getDirectoryBytes(path.join(userDataDir, name));
  }

  const freedBytes = Math.max(0, beforeBytes - afterBytes);
  return {
    beforeBytes,
    afterBytes,
    freedBytes,
    activePartitions,
    cleanedCacheDirs,
    removedOrphanPartitions,
    skippedLockedCount,
    openEnvironmentCount: Array.isArray(openEnvironmentIds) ? openEnvironmentIds.length : 0,
  };
}

module.exports = {
  CACHE_SUBDIR_SEGMENTS,
  TOP_LEVEL_CACHE_DIRS,
  normalizePartitionDirName,
  cleanClientCaches,
};
