// All optional provider processes go through this module, including startup detection.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

let enabled = true, allowGeminiUsage = false;
function setCliEnabled(value, geminiOnly = false) {
  enabled = value !== false;
  allowGeminiUsage = geminiOnly === true;
}
function geminiUsageEnabled() {
  return (enabled || allowGeminiUsage) && process.env.CAPY_NO_CLI_AUTO !== '1';
}
// The exception grants only this fixed executable and quota command, never arbitrary CLI arguments.
function readGeminiUsage(cwd) {
  if (!geminiUsageEnabled()) return Promise.reject(Object.assign(new Error('CLI disabled'), { code: 'CLI_DISABLED' }));
  const installed = process.platform === 'win32' && process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe') : null;
  const program = installed && fs.existsSync(installed) ? installed : 'agy';
  // agy starts a detached background updater, and on Windows that updater's own child opens a visible terminal
  // window. Turn the updater off for this read only; agy still updates itself when the user runs it.
  const env = { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: '1' };
  return execute(program, ['usage','--json'], {cwd,env,timeout:12000,maxBuffer:128*1024});
}
function cliEnabled() { return enabled && process.env.CAPY_NO_CLI_AUTO !== '1'; }

function runCli(program, args, { cwd, timeout = 5000, maxBuffer = 1024 * 1024 } = {}) {
  if (!cliEnabled()) return Promise.reject(Object.assign(new Error('CLI disabled'), { code: 'CLI_DISABLED' }));
  return execute(program,args,{cwd,timeout,maxBuffer});
}
function execute(program,args,{cwd,env,timeout,maxBuffer}) {
  return new Promise((resolve, reject) => {
    const child = execFile(program, args, {
      cwd, env, timeout, maxBuffer, encoding: 'utf8', windowsHide: true, shell: false,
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
module.exports = { geminiUsageEnabled, readGeminiUsage, runCli, cliEnabled, setCliEnabled, refreshClaude };
