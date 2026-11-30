const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Vault } = require('../vault');
const { writeBackup, readBackup, openBackup, restoreBackup } = require('../backup');

const hex = (c) => c.repeat(32);
const note = (id, title, body, folder = '', extra = {}) => ({ id, title, body, folder, mode: 'text', created: 1, updated: 2, pinned: false, trashed: false, ...extra });

async function makeVault(dir, pw) {
  const v = new Vault(dir);
  await v.create(pw);
  return v;
}
// what someone editing the file would do: fix up the unkeyed digest
function redigest(b) {
  return require('crypto').createHash('sha256').update(JSON.stringify([b.format, b.version, b.created, b.appVersion, b.header, b.prefs, b.entries.map((e) => [e.name, e.size, e.sha256])])).digest('hex');
}
function editBackup(file, change) {
  const b = JSON.parse(fs.readFileSync(file, 'utf8'));
  change(b);
  const out = file + '.edited';
  fs.writeFileSync(out, JSON.stringify(b));
  return out;
}

test('backup, validation, replace, merge and recovery', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'savtxt-bk-'));
  try {
    // source vault: nested folders, a trashed note, a large note
    const a = await makeVault(path.join(root, 'a'), 'password A1');
    const work = { id: hex('1'), name: 'Work', parent: '' };
    const clients = { id: hex('2'), name: 'Clients', parent: hex('1') };
    a.saveFolders([work, clients]);
    const big = 'x'.repeat(5 * 1024 * 1024);
    a.saveNotes([
      note(hex('a'), 'Plan', 'ship it', hex('1')),
      note(hex('b'), 'Invoice', 'paid', hex('2')),
      note(hex('c'), 'Old', 'gone', '', { trashed: true }),
      note(hex('d'), 'Big', big),
    ]);
    const file = path.join(root, 'a.savtxt');
    const progress = [];
    const out = await writeBackup(file, a, { prefs: { theme: 'dark' }, appVersion: '2.2.0', onProgress: (d, t) => progress.push([d, t]) });
    assert.strictEqual(out.notes, 4);
    assert.deepStrictEqual(progress.at(-1), [5, 5]);
    assert.ok(!fs.readFileSync(file, 'latin1').includes('ship it'), 'note text leaked into the backup');

    // checks before any password
    const parsed = readBackup(file);
    assert.strictEqual(parsed.summary.notes, 4);
    assert.throws(() => readBackup(editBackup(file, (b) => { b.version = 2; })), /BACKUP_TOO_NEW/);
    assert.throws(() => readBackup(editBackup(file, (b) => { b.entries[1].name = 'notes/../../evil.stx'; })), /BAD_BACKUP/);
    assert.throws(() => readBackup(editBackup(file, (b) => { b.entries[1].data = b.entries[0].data; })), /BACKUP_CORRUPT/);
    assert.throws(() => readBackup(editBackup(file, (b) => { b.prefs.theme = 'light'; })), /BACKUP_CORRUPT/);
    fs.writeFileSync(path.join(root, 'junk.savtxt'), 'not a backup');
    assert.throws(() => readBackup(path.join(root, 'junk.savtxt')), /BAD_BACKUP/);

    // password and MAC
    await assert.rejects(openBackup(parsed, 'wrong'), /WRONG_PASSWORD/);
    const forged = readBackup(editBackup(file, (b) => {
      b.prefs.theme = 'light';
      b.digest = redigest(b);
    }));
    await assert.rejects(openBackup(forged, 'password A1'), /BACKUP_CORRUPT/);
    const huge = readBackup(editBackup(file, (b) => { b.header.kdf.N = 2 ** 30; b.digest = redigest(b); }));
    await assert.rejects(openBackup(huge, 'password A1'), /BAD_HEADER/);

    const data = await openBackup(parsed, 'password A1');
    assert.strictEqual(data.notes.find((n) => n.id === hex('d')).body.length, big.length);
    assert.strictEqual(data.prefs.theme, 'dark');

    // REPLACE into a vault with a different password and other notes
    const bDir = path.join(root, 'b');
    const b = await makeVault(bDir, 'password B1');
    b.saveNotes([note(hex('e'), 'Mine', 'keep me safe')]);
    const rep = await restoreBackup(b, data, 'replace', { recoveryDir: path.join(bDir, 'recovery'), prefs: {}, appVersion: '2.2.0' });
    assert.strictEqual(rep.removed, 1);
    assert.ok(fs.existsSync(rep.recoveryFile));
    b.lock();
    await b.unlock('password B1');
    const after = b.loadAll();
    assert.deepStrictEqual(after.notes.map((n) => n.id).sort(), [hex('a'), hex('b'), hex('c'), hex('d')]);
    assert.strictEqual(after.folders.find((f) => f.id === hex('2')).parent, hex('1'), 'folder tree kept');
    assert.ok(after.notes.find((n) => n.id === hex('c')).trashed, 'trash state kept');

    // the recovery point brings the old note back
    const rec = await openBackup(readBackup(rep.recoveryFile), 'password B1');
    await restoreBackup(b, rec, 'replace', { recoveryDir: path.join(bDir, 'recovery') });
    assert.deepStrictEqual(b.loadAll().notes.map((n) => n.title), ['Mine']);

    // MERGE: same-name folder, identical note, same id with different text
    const c = await makeVault(path.join(root, 'c'), 'password C1');
    const myWork = { id: hex('9'), name: 'work', parent: '' };
    c.saveFolders([myWork]);
    c.saveNotes([note(hex('7'), 'Plan', 'ship it', hex('9')), note(hex('b'), 'Invoice', 'unpaid', '')]);
    const merged = await restoreBackup(c, data, 'merge', {});
    assert.deepStrictEqual(
      { added: merged.added, duplicates: merged.duplicates, keptBoth: merged.keptBoth, foldersMerged: merged.foldersMerged, foldersAdded: merged.foldersAdded },
      { added: 2, duplicates: 1, keptBoth: 1, foldersMerged: 1, foldersAdded: 1 });
    const cAll = c.loadAll();
    assert.strictEqual(cAll.notes.find((n) => n.id === hex('b')).body, 'unpaid', 'merge never overwrites');
    assert.ok(cAll.notes.some((n) => n.title === 'Invoice (restored)' && n.body === 'paid'));
    assert.strictEqual(cAll.folders.find((f) => f.name === 'Clients').parent, hex('9'), 'subfolder joins the existing folder');

    // an interrupted replace deletes nothing
    const d = await makeVault(path.join(root, 'd'), 'password D1');
    d.saveNotes([note(hex('f'), 'Precious', 'do not lose')]);
    const realSave = d.saveNote.bind(d);
    let writes = 0;
    d.saveNote = (n) => { if (++writes === 2) throw new Error('DISK_FULL'); realSave(n); };
    await assert.rejects(restoreBackup(d, data, 'replace', { recoveryDir: path.join(root, 'd', 'recovery') }), /DISK_FULL/);
    d.saveNote = realSave;
    assert.ok(d.loadAll().notes.some((n) => n.title === 'Precious'), 'old note survived the failed restore');
    assert.strictEqual(fs.readdirSync(path.join(root, 'd', 'recovery')).length, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
