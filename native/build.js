// Builds the native (WebView2) shell into native/app/ :  node native/build.js [--no-node]
// Needs only what Windows already has: .NET Framework 4.8 csc.exe (C# 5). WebView2 SDK DLLs live in native/lib.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const root = path.resolve(__dirname, '..'), out = path.join(__dirname, 'app'), lib = path.join(__dirname, 'lib');
const csc = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
const copy = (from, to) => fs.cpSync(from, to, { recursive: true, filter: s => !/[\\/](\.map|Thumbs\.db)$/.test(s) });

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const refs = ['System.Windows.Forms.dll', 'System.Drawing.dll', 'System.Web.Extensions.dll', 'System.Security.dll',
  path.join(lib, 'Microsoft.Web.WebView2.Core.dll'), path.join(lib, 'Microsoft.Web.WebView2.WinForms.dll')];
const args = ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/debug-', `/out:${path.join(out, 'CapyU.exe')}`,
  `/win32icon:${path.join(root, 'assets', 'icon.ico')}`, `/win32manifest:${path.join(__dirname, 'host', 'app.manifest')}`,
  ...refs.map(r => '/r:' + r), path.join(__dirname, 'host', 'Program.cs')];
const r = cp.spawnSync(csc, args, { encoding: 'utf8' });
process.stdout.write(r.stdout || ''); process.stderr.write(r.stderr || '');
if (r.status !== 0) process.exit(1);

for (const f of ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll']) fs.copyFileSync(path.join(lib, f), path.join(out, f));
fs.copyFileSync(path.join(__dirname, 'host', 'bridge.js'), path.join(out, 'bridge.js'));
fs.copyFileSync(path.join(root, 'package.json'), path.join(out, 'package.json'));
fs.mkdirSync(path.join(out, 'src'), { recursive: true });
for (const f of ['providers', 'renderer']) copy(path.join(root, 'src', f), path.join(out, 'src', f));
for (const f of ['alerts.js', 'forecast.js', 'native-main.js']) fs.copyFileSync(path.join(root, 'src', f), path.join(out, 'src', f));
fs.mkdirSync(path.join(out, 'assets'), { recursive: true });
for (const f of ['tray-chill.png', 'tray-worried.png', 'tray-panic.png', 'icon.png','icon-small.png']) fs.copyFileSync(path.join(root, 'assets', f), path.join(out, 'assets', f));
// WebView2 serves only src/renderer. Parent URL segments resolve at the virtual host root.
copy(path.join(root, 'assets', 'icon-small.png'), path.join(out, 'src', 'renderer', 'assets', 'icon-small.png'));
copy(path.join(root, 'assets', 'mascots'), path.join(out, 'assets', 'mascots'));
if (!process.argv.includes('--no-node')) {
  fs.mkdirSync(path.join(out, 'runtime'), { recursive: true });
  fs.copyFileSync(process.execPath, path.join(out, 'runtime', 'node.exe'));
}
const size = d => fs.readdirSync(d, { withFileTypes: true, recursive: true }).filter(e => e.isFile()).reduce((s, e) => s + fs.statSync(path.join(e.parentPath || e.path, e.name)).size, 0);
if (process.argv.includes('--pack')) {
  const ver = require(path.join(root, 'package.json')).version;
  const outFile = path.join(root, 'dist', `CapyU-${ver}.exe`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const nsis = path.join(process.env.LOCALAPPDATA, 'electron-builder', 'Cache', 'nsis-3.0.4.1', 'nsis-3.0.4.1-1mx3n', 'makensis.exe');
  const p = cp.spawnSync(nsis, [`/DVERSION=${ver}`, `/DOUTFILE=${outFile}`, path.join(__dirname, 'installer.nsi')], { encoding: 'utf8', cwd: __dirname });
  process.stdout.write((p.stdout || '').split('\n').slice(-6).join('\n')); process.stderr.write(p.stderr || '');
  if (p.status !== 0) process.exit(1);
  console.log(`packed ${outFile} (${(fs.statSync(outFile).size / 1048576).toFixed(1)} MB)`);
}
console.log(`built native/app  (${(size(out) / 1048576).toFixed(1)} MB unpacked)`);
