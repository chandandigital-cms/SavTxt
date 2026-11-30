const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { signInstaller, verifyInstaller, isNewer } = require('../update');

test('only an installer signed with the update key is accepted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'savtxt-upd-'));
  try {
    const pem = (k, type) => k.export({ type, format: 'pem' });
    const mine = crypto.generateKeyPairSync('ed25519');
    const other = crypto.generateKeyPairSync('ed25519');
    const pub = pem(mine.publicKey, 'spki');

    const exe = path.join(dir, 'SavTxt Setup 2.1.0.exe');
    fs.writeFileSync(exe, crypto.randomBytes(4096));
    const info = await signInstaller(exe, '2.1.0', pem(mine.privateKey, 'pkcs8'));

    assert.strictEqual(await verifyInstaller(exe, info, pub), '2.1.0');

    // signed by someone else
    const forged = await signInstaller(exe, '2.1.0', pem(other.privateKey, 'pkcs8'));
    await assert.rejects(verifyInstaller(exe, forged, pub), /BAD_SIGNATURE/);

    // version edited in the .sig file
    await assert.rejects(verifyInstaller(exe, { ...info, version: '9.9.9' }, pub), /BAD_SIGNATURE/);

    // installer changed after signing
    const buf = fs.readFileSync(exe);
    buf[100] ^= 1;
    fs.writeFileSync(exe, buf);
    await assert.rejects(verifyInstaller(exe, info, pub), /BAD_SIGNATURE/);

    await assert.rejects(verifyInstaller(exe, null, pub), /BAD_SIGNATURE/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('version comparison', () => {
  assert.ok(isNewer('2.1.0', '2.0.0'));
  assert.ok(isNewer('2.0.10', '2.0.9'));
  assert.ok(isNewer('3.0.0', '2.9.9'));
  assert.ok(!isNewer('2.0.0', '2.0.0'));
  assert.ok(!isNewer('1.9.9', '2.0.0'));
});
