const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Vault } = require('../vault');

test('notes are encrypted on disk and open only with the right password', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'savtxt-'));
  try {
    const v = new Vault(dir);
    await assert.rejects(v.create('short'), /WEAK_PASSWORD/);
    await v.create('correct horse battery');

    const note = { id: 'a'.repeat(32), title: 'Secret title', folder: 'b'.repeat(32), mode: 'text', body: 'bank pin 4321' };
    v.saveNote(note);
    v.saveFolders([{ id: 'b'.repeat(32), name: 'Private folder', parent: '' }]);

    // nothing readable anywhere in the vault folder
    const files = fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile());
    const raw = files.map((f) => fs.readFileSync(f, 'latin1')).join('');
    for (const s of ['Secret title', 'bank pin', 'Private folder', 'correct horse']) assert.ok(!raw.includes(s), s + ' leaked to disk');

    assert.throws(() => v.saveNote({ id: '..\\..\\evil', body: 'x' }), /BAD_ID/);

    v.lock();
    assert.throws(() => v.saveNote(note), /LOCKED/);
    await assert.rejects(v.unlock('wrong password!'), /WRONG_PASSWORD/);
    await v.unlock('correct horse battery');
    assert.deepStrictEqual(v.loadAll().notes[0], note);

    await v.changePassword('correct horse battery', 'a brand new password');
    v.lock();
    await assert.rejects(v.unlock('correct horse battery'), /WRONG_PASSWORD/);
    await v.unlock('a brand new password');
    assert.strictEqual(v.loadAll().notes[0].body, 'bank pin 4321');

    // a flipped bit is detected, the note is skipped, the rest still opens
    const file = path.join(dir, 'notes', note.id + '.stx');
    const buf = fs.readFileSync(file);
    buf[buf.length - 1] ^= 1;
    fs.writeFileSync(file, buf);
    const all = v.loadAll();
    assert.strictEqual(all.notes.length, 0);
    assert.strictEqual(all.damaged, 1);
    assert.strictEqual(all.folders[0].name, 'Private folder');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('batch save and delete report how far they got', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'savtxt-batch-'));
  try {
    const v = new Vault(dir);
    await v.create('batch password');
    const ok = (c) => ({ id: c.repeat(32), title: c, body: c, mode: 'text' });
    assert.deepStrictEqual(v.saveNotes([ok('a'), ok('b')]), { saved: 2, error: null });
    // the second note has a bad id: the first is saved, the rest is reported
    assert.deepStrictEqual(v.saveNotes([ok('c'), { id: 'nope' }, ok('d')]), { saved: 1, error: 'BAD_ID' });
    assert.deepStrictEqual(v.loadAll().notes.map((n) => n.title).sort(), ['a', 'b', 'c']);
    // a bad id anywhere stops the whole delete before anything is removed
    assert.throws(() => v.deleteNotes(['a'.repeat(32), '../x']), /BAD_ID/);
    assert.strictEqual(v.loadAll().notes.length, 3);
    assert.deepStrictEqual(v.deleteNotes(['a'.repeat(32), 'b'.repeat(32)]), { deleted: 2, error: null });
    assert.deepStrictEqual(v.loadAll().notes.map((n) => n.title), ['c']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
