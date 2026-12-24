// Run against the Electron ABI used by the installed SQLite binding.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
for (const mode of ['transient', 'active']) {
  console.log('Database mode:', mode);
  const result = spawnSync(
    require('electron'),
    [
      'node_modules/vitest/vitest.mjs',
      'run',
      'tests/performance.test.ts',
      '--pool=forks',
      '--maxWorkers=1',
      '--minWorkers=1',
      '--no-cache'
    ],
    {
      cwd: path.resolve(__dirname, '..'),
      stdio: 'inherit',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NOVEL_BENCH: '1', NOVEL_DB_MODE: mode }
    }
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
