'use strict';
// Encrypted backups of the whole vault. Runs in the main process only.
//
// A backup is one JSON file (.savtxt):
//   { format: 'savtxt-backup', version: 1, created, appVersion,
//     header,                         the vault.json its files are encrypted under
//     prefs,                          appearance settings (not private)
//     entries: [{ name, size, sha256, data }],   the vault's encrypted files, base64
//     digest,                         sha256 over everything except the file bodies
//     mac }                           HMAC of digest, keyed from the vault's data key
//
// Notes stay encrypted inside, so a backup opens only with the password that was
// set when it was made. Restore checks every hash and the MAC before it changes
// anything, and writes before it deletes, so an interrupted restore never loses notes.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { unwrapKey, openSealed, macFor, writeAtomic } = require('./vault');

const FORMAT = 'savtxt-backup';
const VERSION = 1;
const MAX_BYTES = 1024 ** 3;
const MAX_ENTRIES = 100000;
const KEEP_RECOVERY_POINTS = 5;
const ENTRY = /^(folders\.stx|notes\/[a-f0-9]{32}\.stx)$/;
const ID = /^[a-f0-9]{32}$/;

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const newId = () => crypto.randomBytes(16).toString('hex');
const yieldToEventLoop = () => new Promise((resolve) => setImmediate(resolve));
const fail = (code) => { throw new Error(code); };

function digestOf(b) {
  return sha256(JSON.stringify([b.format, b.version, b.created, b.appVersion, b.header, b.prefs,
    b.entries.map((e) => [e.name, e.size, e.sha256])]));
}

/* ---------- export ---------- */

async function createBackup(vault, { prefs = {}, appVersion = '', onProgress } = {}) {
  const { header, files } = vault.exportEntries();
  const entries = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    entries.push({ name: f.name, size: f.data.length, sha256: sha256(f.data), data: f.data.toString('base64') });
    if (onProgress) onProgress(i + 1, files.length);
    if (i % 100 === 99) await yieldToEventLoop();
  }
  const b = { format: FORMAT, version: VERSION, created: Date.now(), appVersion, header, prefs, entries };
  b.digest = digestOf(b);
  b.mac = vault.mac(b.digest);
  return { text: JSON.stringify(b), notes: entries.filter((e) => e.name.startsWith('notes/')).length };
}

async function writeBackup(file, vault, opts) {
  const out = await createBackup(vault, opts);
  writeAtomic(file, out.text);
  return { file, notes: out.notes, bytes: Buffer.byteLength(out.text) };
}

/* ---------- reading and checking, before any password ---------- */

function readBackup(file) {
  let size;
  try { size = fs.statSync(file).size; } catch { fail('BAD_BACKUP'); }
  if (size > MAX_BYTES) fail('BACKUP_TOO_LARGE');
  let b;
  try { b = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { fail('BAD_BACKUP'); }
  if (!b || typeof b !== 'object' || b.format !== FORMAT || !Number.isInteger(b.version)) fail('BAD_BACKUP');
  if (b.version > VERSION) fail('BACKUP_TOO_NEW');
  if (!Array.isArray(b.entries) || b.entries.length > MAX_ENTRIES || typeof b.digest !== 'string'
    || typeof b.mac !== 'string' || !b.header || typeof b.header !== 'object'
    || (b.prefs !== undefined && (typeof b.prefs !== 'object' || Array.isArray(b.prefs)))) fail('BAD_BACKUP');

  // entry names are never used as paths: each one must match the two shapes the vault writes
  const files = new Map();
  for (const e of b.entries) {
    if (!e || typeof e.name !== 'string' || !ENTRY.test(e.name) || files.has(e.name) || typeof e.data !== 'string') fail('BAD_BACKUP');
    const data = Buffer.from(e.data, 'base64');
    if (data.length !== e.size || sha256(data) !== e.sha256) fail('BACKUP_CORRUPT');
    files.set(e.name, data);
  }
  if (digestOf(b) !== b.digest) fail('BACKUP_CORRUPT');

  const notes = [...files.keys()].filter((n) => n.startsWith('notes/')).length;
  return { backup: b, files, summary: { created: Number(b.created) || 0, appVersion: String(b.appVersion || ''), notes } };
}

/* ---------- decrypting with the backup's password ---------- */

function normalizeNote(n, id) {
  if (!n || typeof n !== 'object') fail('BACKUP_CORRUPT');
  const time = (v) => (Number.isFinite(v) ? v : Date.now());
  return {
    id,
    title: String(n.title || '').slice(0, 500),
    folder: ID.test(n.folder) ? n.folder : '',
    mode: n.mode === 'rich' ? 'rich' : 'text',
    body: typeof n.body === 'string' ? n.body : '',
    created: time(n.created),
    updated: time(n.updated),
    pinned: !!n.pinned,
    trashed: !!n.trashed,
  };
}

function normalizeFolders(list) {
  if (!Array.isArray(list)) fail('BACKUP_CORRUPT');
  const byId = new Map();
  for (const f of list) {
    if (f && ID.test(f.id) && typeof f.name === 'string' && !byId.has(f.id)) {
      byId.set(f.id, { id: f.id, name: f.name.slice(0, 80) || 'Folder', parent: ID.test(f.parent) ? f.parent : '' });
    }
  }
  for (const f of byId.values()) if (!byId.has(f.parent)) f.parent = '';
  // break parent loops, so every folder hangs from the top level
  for (const f of byId.values()) {
    const seen = new Set([f.id]);
    for (let p = f.parent; p; p = byId.get(p).parent) {
      if (seen.has(p)) { f.parent = ''; break; }
      seen.add(p);
    }
  }
  return [...byId.values()];
}

async function openBackup(parsed, password) {
  const dek = await unwrapKey(parsed.backup.header, password);
  try {
    const expected = Buffer.from(macFor(dek, parsed.backup.digest), 'hex');
    const given = Buffer.from(parsed.backup.mac, 'hex');
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) fail('BACKUP_CORRUPT');
    let folders = [];
    const notes = [];
    for (const [name, data] of parsed.files) {
      if (name === 'folders.stx') {
        folders = JSON.parse(openSealed(dek, data, 'folders'));
      } else {
        const id = name.slice('notes/'.length, -'.stx'.length);
        notes.push(normalizeNote(JSON.parse(openSealed(dek, data, 'note:' + id)), id));
      }
    }
    return { folders: normalizeFolders(folders), notes, prefs: parsed.backup.prefs || {} };
  } catch (err) {
    if (err.message === 'BACKUP_CORRUPT') throw err;
    throw new Error('BACKUP_CORRUPT');
  } finally {
    dek.fill(0);
  }
}

/* ---------- restoring ---------- */

const sameContent = (a, b) => a.title === b.title && a.body === b.body && a.mode === b.mode;

function folderDepth(f, byId) {
  let d = 0;
  for (let p = f.parent; p && byId.has(p); p = byId.get(p).parent) d++;
  return d;
}

// Merge never overwrites: duplicates are skipped, real conflicts are kept side by side.
function planMerge(current, data) {
  const folders = current.folders.map((f) => ({ ...f }));
  const map = new Map();
  let foldersAdded = 0;
  let foldersMerged = 0;
  const byId = new Map(data.folders.map((f) => [f.id, f]));
  const parentsFirst = [...data.folders].sort((a, b) => folderDepth(a, byId) - folderDepth(b, byId));
  for (const f of parentsFirst) {
    const parent = f.parent ? map.get(f.parent) || '' : '';
    const match = folders.find((x) => x.id === f.id)
      || folders.find((x) => x.parent === parent && x.name.toLowerCase() === f.name.toLowerCase());
    if (match) {
      map.set(f.id, match.id);
      foldersMerged++;
    } else {
      folders.push({ id: f.id, name: f.name, parent });
      map.set(f.id, f.id);
      foldersAdded++;
    }
  }

  const existingById = new Map(current.notes.map((n) => [n.id, n]));
  const notes = [];
  let added = 0;
  let duplicates = 0;
  let keptBoth = 0;
  for (const n of data.notes) {
    const note = { ...n, folder: n.folder ? map.get(n.folder) || '' : '' };
    const sameId = existingById.get(note.id);
    if (sameId ? sameContent(sameId, note)
      : current.notes.some((x) => x.folder === note.folder && sameContent(x, note))) {
      duplicates++;
      continue;
    }
    if (sameId) {
      note.id = newId();
      note.title = (note.title || 'Untitled') + ' (restored)';
      keptBoth++;
    } else {
      added++;
    }
    notes.push(note);
  }
  return { folders, notes, remove: [], report: { mode: 'merge', added, duplicates, keptBoth, foldersAdded, foldersMerged } };
}

function planReplace(current, data) {
  const keep = new Set(data.notes.map((n) => n.id));
  const remove = current.notes.map((n) => n.id).filter((id) => !keep.has(id));
  return {
    folders: data.folders,
    notes: data.notes,
    remove,
    report: { mode: 'replace', added: data.notes.length, removed: remove.length, folders: data.folders.length },
  };
}

async function saveRecoveryPoint(vault, dir, opts) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'recovery-' + new Date().toISOString().replace(/[:.]/g, '-') + '.savtxt');
  await writeBackup(file, vault, opts);
  const old = fs.readdirSync(dir).filter((f) => /^recovery-.+\.savtxt$/.test(f)).sort().reverse().slice(KEEP_RECOVERY_POINTS);
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  return file;
}

async function restoreBackup(vault, data, mode, { recoveryDir, prefs, appVersion, onProgress } = {}) {
  if (mode !== 'merge' && mode !== 'replace') fail('BAD_MODE');
  const current = vault.loadAll();
  let recoveryFile = null;
  if (mode === 'replace') recoveryFile = await saveRecoveryPoint(vault, recoveryDir, { prefs, appVersion });
  const plan = mode === 'replace' ? planReplace(current, data) : planMerge(current, data);

  // write first, delete last: if this stops halfway there are extra notes, never missing ones
  for (let i = 0; i < plan.notes.length; i++) {
    vault.saveNote(plan.notes[i]);
    if (onProgress) onProgress(i + 1, plan.notes.length);
    if (i % 50 === 49) await yieldToEventLoop();
  }
  vault.saveFolders(plan.folders);
  if (plan.remove.length) vault.deleteNotes(plan.remove);
  return { ...plan.report, recoveryFile };
}

module.exports = { writeBackup, readBackup, openBackup, restoreBackup, FORMAT, VERSION };
