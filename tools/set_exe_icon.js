// Sets icon + version info on the Windows exe without wine (pure JS via resedit).
const fs = require('fs');
const path = require('path');
const ResEdit = require('resedit');

const exe = process.argv[2] || path.join(__dirname, '..', 'dist', 'win-unpacked', 'CapyU.exe');
const ico = path.join(__dirname, '..', 'assets', 'icon.ico');
const pkg = require('../package.json');

const data = fs.readFileSync(exe);
const e = ResEdit.NtExecutable.from(data, { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(e);

const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(ico));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const groupId = groups.length ? groups[0].id : 1;
const lang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, groupId, lang, iconFile.icons.map(i => i.data));

const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
if (vi) {
  const [a, b, c] = pkg.version.split('.').map(Number);
  vi.setFileVersion(a, b, c, 0, 1033);
  vi.setProductVersion(a, b, c, 0, 1033);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, {
    FileDescription: 'CapyU', ProductName: 'CapyU', CompanyName: 'RoboCloud', OriginalFilename: 'CapyU.exe', InternalName: 'CapyU',
  });
  vi.outputToResourceEntries(res.entries);
}
res.outputResource(e);
fs.writeFileSync(exe, Buffer.from(e.generate()));
console.log('icon + version set on', exe);
