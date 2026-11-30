'use strict';
// The encrypted vault on disk. Runs in the main process only; the page never sees keys.
//
// Layout:
//   vault.json          password settings + the data key, wrapped by the password key
//   folders.stx         encrypted folder list
//   notes/<id>.stx      one encrypted file per note (title, folder and text all inside)
//
// Password -> scrypt -> key-encryption key -> unwraps a random 256-bit data key.
// The data key encrypts every file with AES-256-GCM, so a changed or swapped
// file fails to open instead of showing wrong data.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KDF = { N: 2 ** 17, r: 8, p: 1 }; // ~128 MB of memory per guess, slows down password guessing
const MAXMEM = 512 * 1024 * 1024;
const MAGIC = Buffer.from('STX1');
const ID = /^[a-f0-9]{32}$/;

function deriveKey(password, salt, kdf) {
  return new Promise((resolve, reject) =>
    crypto.scrypt(Buffer.from(password.normalize('NFC')), salt, 32, { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: MAXMEM },
      (err, key) => (err ? reject(err) : resolve(key))));
}

function seal(key, data, aad) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), ct]);
}

function open(key, blob, aad) {
  if (!blob.subarray(0, 4).equals(MAGIC)) throw new Error('BAD_FILE');
  const d = crypto.createDecipheriv('aes-256-gcm', key, blob.subarray(4, 16));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(blob.subarray(16, 32));
  return Buffer.concat([d.update(blob.subarray(32)), d.final()]);
}

// write to a temp file first, so a crash or power cut never leaves a half-written note
function writeAtomic(file, data) {
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

// A header comes from disk or from a backup file, so its scrypt settings are
// checked before use: absurd values could freeze the app or exhaust memory.
function validKdf(k) {
  return k && Number.isInteger(k.N) && k.N >= 2 ** 14 && k.N <= 2 ** 20 && (k.N & (k.N - 1)) === 0
    && Number.isInteger(k.r) && k.r >= 1 && k.r <= 16 && Number.isInteger(k.p) && k.p >= 1 && k.p <= 4;
}

// password + header -> the data key, or WRONG_PASSWORD
async function unwrapKey(header, password) {
  if (typeof password !== 'string' || !password) throw new Error('WRONG_PASSWORD');
  if (!header || !validKdf(header.kdf) || typeof header.salt !== 'string' || typeof header.key !== 'string') {
    throw new Error('BAD_HEADER');
  }
  const kek = await deriveKey(password, Buffer.from(header.salt, 'base64'), header.kdf);
  try {
    return open(kek, Buffer.from(header.key, 'base64'), 'savtxt-key');
  } catch {
    throw new Error('WRONG_PASSWORD');
  } finally {
    kek.fill(0);
  }
}

// a MAC bound to the data key, so a backup cannot be altered without the password
function macFor(dek, text) {
  const k = Buffer.from(crypto.hkdfSync('sha256', dek, Buffer.alloc(0), 'savtxt-backup-mac', 32));
  try { return crypto.createHmac('sha256', k).update(text).digest('hex'); } finally { k.fill(0); }
}

function checkNewPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new Error('WEAK_PASSWORD');
}

class Vault {
  constructor(dir) {
    this.dir = dir;
    this.key = null;
  }

  get headerFile() { return path.join(this.dir, 'vault.json'); }
  get notesDir() { return path.join(this.dir, 'notes'); }
  get foldersFile() { return path.join(this.dir, 'folders.stx'); }
  get unlocked() { return !!this.key; }

  exists() { return fs.existsSync(this.headerFile); }

  async create(password) {
    checkNewPassword(password);
    if (this.exists()) throw new Error('VAULT_EXISTS');
    fs.mkdirSync(this.notesDir, { recursive: true });
    const dek = crypto.randomBytes(32);
    await this._writeHeader(dek, password);
    this.key = dek;
    this.saveFolders([]);
  }

  async unlock(password) {
    this.lock();
    this.key = await this._unwrap(password);
  }

  lock() {
    if (this.key) this.key.fill(0);
    this.key = null;
  }

  // same data key, new password: notes do not need re-encrypting
  async changePassword(oldPassword, newPassword) {
    checkNewPassword(newPassword);
    const dek = await this._unwrap(oldPassword);
    try { await this._writeHeader(dek, newPassword); } finally { dek.fill(0); }
  }

  async _writeHeader(dek, password) {
    const salt = crypto.randomBytes(16);
    const kek = await deriveKey(password, salt, KDF);
    const header = {
      app: 'SavTxt',
      version: 1,
      kdf: { name: 'scrypt', ...KDF },
      salt: salt.toString('base64'),
      key: seal(kek, dek, 'savtxt-key').toString('base64'),
    };
    kek.fill(0);
    writeAtomic(this.headerFile, JSON.stringify(header, null, 2));
  }

  async _unwrap(password) {
    return unwrapKey(JSON.parse(fs.readFileSync(this.headerFile, 'utf8')), password);
  }

  // the raw header, for backups
  readHeader() {
    return JSON.parse(fs.readFileSync(this.headerFile, 'utf8'));
  }

  _need() {
    if (!this.key) throw new Error('LOCKED');
    return this.key;
  }

  // the id comes from the page, so it must never be able to point outside the notes folder
  _noteFile(id) {
    if (typeof id !== 'string' || !ID.test(id)) throw new Error('BAD_ID');
    return path.join(this.notesDir, id + '.stx');
  }

  saveNote(note) {
    const key = this._need();
    if (!note || typeof note !== 'object') throw new Error('BAD_NOTE');
    const file = this._noteFile(note.id);
    writeAtomic(file, seal(key, Buffer.from(JSON.stringify(note)), 'note:' + note.id));
  }

  // One call for many notes. Each file is still written atomically on its own.
  // If the disk fails partway, report how far it got so the caller can undo the rest.
  saveNotes(notes) {
    if (!Array.isArray(notes)) throw new Error('BAD_NOTE');
    this._need();
    for (let i = 0; i < notes.length; i++) {
      try { this.saveNote(notes[i]); } catch (err) { return { saved: i, error: err.message }; }
    }
    return { saved: notes.length, error: null };
  }

  deleteNotes(ids) {
    if (!Array.isArray(ids)) throw new Error('BAD_ID');
    const files = ids.map((id) => this._noteFile(id)); // validate every id before deleting any
    this._need();
    for (let i = 0; i < files.length; i++) {
      try { fs.rmSync(files[i], { force: true }); } catch (err) { return { deleted: i, error: err.message }; }
    }
    return { deleted: files.length, error: null };
  }

  // the encrypted files as they are on disk, for a backup
  exportEntries() {
    this._need();
    const files = [];
    if (fs.existsSync(this.foldersFile)) files.push({ name: 'folders.stx', data: fs.readFileSync(this.foldersFile) });
    for (const name of fs.readdirSync(this.notesDir)) {
      if (/^[a-f0-9]{32}\.stx$/.test(name)) files.push({ name: 'notes/' + name, data: fs.readFileSync(path.join(this.notesDir, name)) });
    }
    return { header: this.readHeader(), files };
  }

  mac(text) {
    return macFor(this._need(), text);
  }

  saveFolders(list) {
    const key = this._need();
    if (!Array.isArray(list)) throw new Error('BAD_FOLDERS');
    writeAtomic(this.foldersFile, seal(key, Buffer.from(JSON.stringify(list)), 'folders'));
  }

  loadAll() {
    const key = this._need();
    const folders = fs.existsSync(this.foldersFile)
      ? JSON.parse(open(key, fs.readFileSync(this.foldersFile), 'folders'))
      : [];
    const notes = [];
    let damaged = 0;
    for (const name of fs.readdirSync(this.notesDir)) {
      const m = /^([a-f0-9]{32})\.stx$/.exec(name);
      if (!m) continue;
      try {
        notes.push(JSON.parse(open(key, fs.readFileSync(path.join(this.notesDir, name)), 'note:' + m[1])));
      } catch {
        damaged++; // tampered or corrupted file: skip it and report, never crash the whole vault
      }
    }
    return { folders, notes, damaged };
  }
}

module.exports = { Vault, unwrapKey, openSealed: open, macFor, writeAtomic };
