// electron-builder afterPack hook — strips Chromium parts a tray widget never uses (smaller portable .exe, and
// less to extract to %TEMP% on every launch). The app runs with app.disableHardwareAcceleration(), so the GPU
// shader compilers / Vulkan / SwiftShader software-GL files are dead weight (~40 MB raw).
// Kept on purpose: ffmpeg.dll (loaded at startup), icudtl.dat, LICENSES.chromium.html (license notice).
const fs = require('fs');
const path = require('path');

const REMOVE = ['dxcompiler.dll', 'd3dcompiler_47.dll', 'vk_swiftshader.dll', 'vk_swiftshader_icd.json', 'vulkan-1.dll'];

exports.default = async function afterPack(context) {
  if (process.env.CAPY_KEEP_GPU_FILES === '1') return;
  if (context.electronPlatformName === 'win32') {
    require('node:child_process').execFileSync(process.execPath, [
      path.join(__dirname, 'set_exe_icon.js'), path.join(context.appOutDir, 'CapyU.exe')
    ]);
  }
  let freed = 0;
  for (const f of REMOVE) {
    const p = path.join(context.appOutDir, f);
    try { freed += fs.statSync(p).size; fs.rmSync(p); } catch {}
  }
  console.log(`  • afterPack: removed unused GPU files (${(freed / 1048576).toFixed(1)} MB raw)`);
};
