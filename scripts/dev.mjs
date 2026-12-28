import { spawn } from 'node:child_process';

const kids = [];

function run(cmd, args, extraEnv = {}) {
  const child = spawn(cmd, args, {
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
    shell: process.platform === 'win32',
  });
  kids.push(child);
  child.on('exit', (code) => {
    if (code && code !== 0) process.exitCode = code;
    shutdown();
  });
  return child;
}

function shutdown() {
  for (const child of kids) {
    if (!child.killed) child.kill('SIGTERM');
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

run('npx', ['tsx', 'src/server/index.ts'], {
  HOST: process.env.HOST || '127.0.0.1',
  PORT: process.env.PORT || '9003',
});
run('npx', ['vite']);
