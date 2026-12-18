// Shared helpers for providers. Everything runs locally on the user's PC.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runCli, cliEnabled } = require('./cli');

const TIMEOUT_MS = 15000;

// Node's fetch ignores the Windows proxy/certificate store (e.g. antivirus HTTPS scanning).
// If it fails at the network level we retry through Chromium's network stack (electron net.fetch).
let netFetch = null;
if (process.versions.electron) {
  try { const e = require('electron'); if (e && e.net && typeof e.net.fetch === 'function') netFetch = e.net.fetch.bind(e.net); } catch {}
}

class ProviderError extends Error {
  constructor(message, hint) {
    super(message);
    this.hint = hint || '';
  }
}

// Hosts where Node's fetch failed at the network/TLS level but Chromium's stack worked (proxy / antivirus
// HTTPS inspection). Remember them so later calls go straight to net.fetch instead of failing first (~1 RTT saved).
const preferNet = new Set();
// Certificate errors mean something on this PC (antivirus HTTPS scanning, a company proxy) re-signs the traffic and Node
// does not trust it; the app itself still works once the Windows certificate store is used.
function netError(detail) {
  const d = String(detail || '');
  const err = new ProviderError('เชื่อมต่อไม่ได้: ' + d);
  if (/SELF_SIGNED|UNABLE_TO_VERIFY|CERT_|ERR_TLS|certificate/i.test(d)) err.hint = 'โปรแกรมป้องกันไวรัสหรือ proxy ดักจับ HTTPS — เปิดแอปผ่าน CapyU.exe (ใช้ใบรับรองของ Windows) หรือยกเว้นโดเมนนี้ในโปรแกรมป้องกันไวรัส';
  return err;
}
// Last line of defence: a provider that never settles must not leave its card "loading" for ever.
function withDeadline(promise, ms, message = 'ใช้เวลานานเกินไป') {
  let t;
  const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(new ProviderError(message, 'กดรีเฟรชอีกครั้ง ถ้ายังเป็นอีกให้เปิดไฟล์ log')), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}
const hostOf = url => { try { return new URL(url).host; } catch { return ''; } };

async function http(url, { method = 'GET', headers = {}, body, raw = false, timeoutMs = TIMEOUT_MS } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  const init = {
    method,
    headers: { 'Accept': 'application/json', ...headers },
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
    signal: ctrl.signal,
  };
  const host = hostOf(url);
  try {
    if (netFetch && preferNet.has(host)) {
      try { res = await netFetch(url, init); }
      catch (e) {
        if (e.name === 'AbortError' || ctrl.signal.aborted) throw e;
        preferNet.delete(host); // net.fetch broke for this host: go back to the default path
        res = await fetch(url, init);
      }
    } else {
      try { res = await fetch(url, init); }
      catch (e) {
        if (e.name === 'AbortError') throw new ProviderError('หมดเวลาเชื่อมต่อ');
        if (!netFetch) throw netError(e.cause?.code || e.cause?.message || e.message);
        try { res = await netFetch(url, init); preferNet.add(host); }
        catch (e2) { throw netError((e.cause?.code || e.message) + ' / ' + e2.message); }
      }
    }
  } catch (e) {
    clearTimeout(t);
    if (e instanceof ProviderError) throw e;
    if (e.name === 'AbortError') throw new ProviderError('หมดเวลาเชื่อมต่อ');
    throw netError(e.cause?.code || e.cause?.message || e.message);
  }
  // The timer must keep running while the body downloads: a server that stalls mid-response used to hang here
  // forever (the card then sat on "loading" until the app was restarted).
  let text;
  try { text = await res.text(); }
  catch (e) { throw (e.name === 'AbortError' || ctrl.signal.aborted) ? new ProviderError('หมดเวลาเชื่อมต่อ') : netError(e.cause?.code || e.message); }
  finally { clearTimeout(t); }
  if (!res.ok) {
    let msg = text, code = '';
    try { const j = JSON.parse(text); msg = j.message || j.error?.message || j.error || j.msg || text; code = j.error?.code || j.code || ''; } catch {}
    if (typeof msg !== 'string') msg = JSON.stringify(msg);
    const err = new ProviderError(`HTTP ${res.status}: ${String(msg).slice(0, 220)}`);
    err.status = res.status;
    if (code) err.code = String(code);
    throw err;
  }
  if (raw) return text;
  try { return JSON.parse(text); } catch { throw new ProviderError('อ่านข้อมูลตอบกลับไม่ได้'); }
}

function home(...p) { return path.join(os.homedir(), ...p); }

function readJsonFile(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function clampPct(n) {
  const v = Number(n);
  if (!isFinite(v)) return null;
  return Math.max(0, Math.min(100, v));
}

function toIso(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return new Date(v < 1e12 ? v * 1000 : v).toISOString();
  const d = new Date(v);
  return isNaN(d) ? null : d.toISOString();
}

function monthRange(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start, next, year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
}

function windowLabel(seconds) {
  const s = Number(seconds);
  if (!s) return '';
  if (s <= 6 * 3600) return `${Math.round(s / 3600)} ชม.`;
  if (s <= 86400) return 'วันนี้';
  if (s <= 8 * 86400) return 'สัปดาห์';
  return 'เดือน';
}

function fmtNum(n, unit = '') {
  const v = Number(n) || 0;
  let s;
  if (v >= 1e9) s = (v / 1e9).toFixed(1) + 'B';
  else if (v >= 1e6) s = (v / 1e6).toFixed(1) + 'M';
  else if (v >= 1e4) s = (v / 1e3).toFixed(1) + 'K';
  else s = (Math.round(v * 10) / 10).toLocaleString('en-US');
  return unit ? `${s} ${unit}` : s;
}

// Read "a.b[0].c" style path from an object.
function getPath(obj, p) {
  if (!p) return undefined;
  return String(p).replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)
    .reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

async function execQuietAsync(cmd, args = [], timeout = 5000) {
  try { return (await runCli(cmd, args, { timeout })).trim(); }
  catch { return ''; }
}

const winCredTimeouts = new Set();
const winCredCache = new Map(); // target -> Promise<string> (concurrent callers share one PowerShell run)
function readWinCred(target, { refresh = false } = {}) {
  if (process.platform !== 'win32' || !cliEnabled()) return Promise.resolve('');
  if (!refresh && winCredCache.has(target)) return winCredCache.get(target);
  const safeTarget = String(target).replace(/'/g, "''");
  const ps = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class CapyWinCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public int Flags; public int Type; public string TargetName; public string Comment;
    public long LastWritten; public int CredentialBlobSize; public IntPtr CredentialBlob;
    public int Persist; public int AttributeCount; public IntPtr Attributes;
    public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern bool CredRead(string target, int type, int flags, out IntPtr cred);
  [DllImport("advapi32.dll")]
  public static extern void CredFree(IntPtr cred);
  public static string Read(string target) {
    IntPtr ptr;
    if (!CredRead(target, 1, 0, out ptr)) return "";
    try {
      var c = Marshal.PtrToStructure<CREDENTIAL>(ptr);
      if (c.CredentialBlobSize <= 0) return "";
      byte[] buf = new byte[c.CredentialBlobSize];
      Marshal.Copy(c.CredentialBlob, buf, 0, c.CredentialBlobSize);
      return Encoding.UTF8.GetString(buf);
    } finally { CredFree(ptr); }
  }
}
"@
[CapyWinCred]::Read('${safeTarget}')
`;
  // Compiling the helper with Add-Type took ~15 s while Windows was still booting; 20 s was too tight and a timeout
  // looked exactly like "not logged in". Allow 45 s and remember when it was only a timeout.
  const t0 = Date.now();
  const pending = execQuietAsync('powershell.exe', ['-WindowStyle', 'Hidden', '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', ps], 45000)
    .then(v => {
      const val = v.replace(/\u0000/g, '').trim();
      if (!val) { winCredCache.delete(target); if (Date.now() - t0 >= 44000) winCredTimeouts.add(target); } // don't cache a miss — the user may log in later
      else winCredTimeouts.delete(target);
      return val;
    });
  winCredCache.set(target, pending);
  return pending;
}

module.exports = { http, home, readJsonFile, clampPct, toIso, monthRange, windowLabel, fmtNum, getPath, execQuietAsync, readWinCred, winCredTimedOut: t => winCredTimeouts.has(t), withDeadline, ProviderError };
