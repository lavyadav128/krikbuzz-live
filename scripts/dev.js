import { spawn } from 'child_process';

const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';

const server = spawn(npm, ['--prefix', 'server', 'run', 'dev'], { stdio: 'inherit', shell: isWin });
const client = spawn(npm, ['--prefix', 'client', 'run', 'dev'], { stdio: 'inherit', shell: isWin });

const stop = () => {
  server.kill();
  client.kill();
  process.exit(0);
};

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
