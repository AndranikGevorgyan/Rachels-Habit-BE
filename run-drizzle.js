const { spawn } = require('child_process');
const child = spawn('npx.cmd', ['drizzle-kit', 'generate'], { stdio: ['pipe', 'pipe', 'pipe'], shell: true });

child.stdout.on('data', data => {
  console.log(data.toString());
  child.stdin.write('\r\n');
});

child.stderr.on('data', data => {
  console.error(data.toString());
});

child.on('close', code => {
  console.log(`child process exited with code ${code}`);
});
