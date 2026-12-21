const fs = require('node:fs');
const path = require('node:path');
const root = process.argv[2] || 'native/app';
const read = f => fs.readFileSync(path.join(root,'src/renderer',f),'utf8');
function check(ok, label) {
  console.log(ok ? 'PASS' : 'FAIL', label);
  if (!ok) process.exitCode = 1;
}
for (const file of ['bar.html','app.js']) {
  const src = read(file).match(/src="([^"]*icon-small.png)"/)[1];
  const url = new URL(src, 'https://capyu.local/');
  const local = path.join(root, 'src/renderer', url.pathname);
  check(fs.existsSync(local) && fs.readFileSync(local).equals(fs.readFileSync('assets/icon-small.png')), file + ' logo at ' + url.pathname);
}
check(/<button[^>]+id="btn-pet"/.test(read('index.html')), 'popup pet button');
check(/barMenu\.Items\.Add\([^;]*[Pp]et/.test(fs.readFileSync('native/host/Program.cs','utf8')), 'bar pet menu');
