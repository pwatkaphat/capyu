// All optional provider processes go through this module, including startup detection.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

let enabled = true;
function setCliEnabled(value) { enabled = value !== false; }
function cliEnabled() { return enabled && process.env.CAPY_NO_CLI_AUTO !== '1'; }

function runCli(program, args, { cwd, timeout = 5000, maxBuffer = 1024 * 1024 } = {}) {
  if (!cliEnabled()) return Promise.reject(Object.assign(new Error('CLI disabled'), { code: 'CLI_DISABLED' }));
  return new Promise((resolve, reject) => {
    const child = execFile(program, args, {
      cwd, timeout, maxBuffer, encoding: 'utf8', windowsHide: true, shell: false,
    }, (err, stdout) => {
      // Do not copy command arguments or output into provider errors or logs.
      if (err) reject(Object.assign(new Error('CLI failed'), { code: err.code }));
      else resolve(stdout);
    });
    // Background reads must not wait for a prompt or inherit the user's console.
    child.stdin?.end();
  });
}

async function refreshClaude() {
  const windows = process.platform === 'win32';
  try {
    await runCli(windows ? 'claude.exe' : 'claude', ['mcp', 'list'], { timeout: 30000 });
  } catch (err) {
    // Only npm shim installations need cmd. Never open a shell just to discover a missing CLI.
    if (!windows || err.code !== 'ENOENT' || !cliEnabled()) throw err;
    const shim = (process.env.PATH || '').split(';').some(dir =>
      path.isAbsolute(dir) && fs.existsSync(path.join(dir, 'claude.cmd')));
    if (!shim) throw err;
    await runCli(process.env.ComSpec || 'cmd.exe', ['/d','/q','/s','/c','claude.cmd mcp list'], { timeout: 30000 });
  }
}
module.exports = { runCli, cliEnabled, setCliEnabled, refreshClaude };
