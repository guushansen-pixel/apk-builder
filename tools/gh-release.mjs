// GitHub-Release anlegen (oder vorhandenen nehmen) und eine APK daran haengen.
// Nutzt die in Git gespeicherte Anmeldung (Windows Credential Manager ueber
// `git credential fill`), gibt den Schluessel nie aus. Kein gh noetig.
//
//   node tools/gh-release.mjs <owner/repo> <tag> <apk-pfad> [titel] [notizen-datei]
//
// Beispiel: node tools/gh-release.mjs guushansen-pixel/Fundus v2.3.1 ..\second-brain\dist\fundus-2.3.1.apk "Fundus 2.3.1"
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [repo, tag, apk, title, notesFile] = process.argv.slice(2);
if (!repo || !tag || !apk) { console.error('Aufruf: node tools/gh-release.mjs <owner/repo> <tag> <apk> [titel] [notizen-datei]'); process.exit(2); }
if (!fs.existsSync(apk)) { console.error('APK fehlt: ' + apk); process.exit(2); }

const cred = execFileSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8' });
const token = (/^password=(.*)$/m.exec(cred) || [])[1];
if (!token) { console.error('Keine gespeicherte GitHub-Anmeldung gefunden.'); process.exit(1); }
const H = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'apk-builder-release' };
const api = async (method, url, body, extra) => {
  const r = await fetch(url, { method, headers: Object.assign({}, H, extra || {}), body });
  const t = await r.text();
  let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { /* kein JSON */ }
  return { status: r.status, j };
};

let rel = await api('GET', `https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`);
if (rel.status === 404) {
  const notes = notesFile && fs.existsSync(notesFile) ? fs.readFileSync(notesFile, 'utf8') : '';
  rel = await api('POST', `https://api.github.com/repos/${repo}/releases`, JSON.stringify({ tag_name: tag, name: title || tag, body: notes }), { 'Content-Type': 'application/json' });
  if (rel.status !== 201) { console.error('Release anlegen fehlgeschlagen: HTTP ' + rel.status + ' ' + JSON.stringify(rel.j && rel.j.message)); process.exit(1); }
  console.log('  Release angelegt:', tag);
} else if (rel.status !== 200) { console.error('Release abfragen fehlgeschlagen: HTTP ' + rel.status); process.exit(1); }
else console.log('  Release vorhanden:', tag);

const name = path.basename(apk);
for (const a of rel.j.assets || []) if (a.name === name) {
  await api('DELETE', `https://api.github.com/repos/${repo}/releases/assets/${a.id}`);
  console.log('  alte Datei ersetzt:', name);
}
const data = fs.readFileSync(apk);
const up = await api('POST', `https://uploads.github.com/repos/${repo}/releases/${rel.j.id}/assets?name=${encodeURIComponent(name)}`, data,
  { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Length': String(data.length) });
if (up.status !== 201) { console.error('Hochladen fehlgeschlagen: HTTP ' + up.status + ' ' + JSON.stringify(up.j && up.j.message)); process.exit(1); }
console.log(`  hochgeladen: ${name} (${(data.length / 1e6).toFixed(1)} MB)`);
console.log('  ' + rel.j.html_url);
