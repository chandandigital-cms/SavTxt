'use strict';
// Signed offline updates.
//
// A release is the installer plus "<installer>.sig", a small JSON file:
//   { app: "SavTxt", version: "2.1.0", sha256: "<installer hash>", sig: "<base64>" }
// where sig is an Ed25519 signature over "SavTxt|<version>|<sha256>" made with
// the private update key. The app ships only the public key, so it can check an
// update but nobody can make one it accepts without the private key.

const fs = require('fs');
const crypto = require('crypto');

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('error', reject)
      .on('data', (chunk) => h.update(chunk))
      .on('end', () => resolve(h.digest('hex')));
  });
}

const message = (version, sha256) => Buffer.from(`SavTxt|${version}|${sha256}`);

async function signInstaller(file, version, privateKeyPem) {
  const sha256 = await sha256File(file);
  const sig = crypto.sign(null, message(version, sha256), privateKeyPem).toString('base64');
  return { app: 'SavTxt', version, sha256, sig };
}

// returns the signed version, or throws BAD_SIGNATURE
async function verifyInstaller(file, info, publicKeyPem) {
  const wellFormed = info && info.app === 'SavTxt' && /^\d+\.\d+\.\d+$/.test(info.version)
    && /^[a-f0-9]{64}$/.test(info.sha256) && typeof info.sig === 'string';
  if (!wellFormed) throw new Error('BAD_SIGNATURE');
  if (!crypto.verify(null, message(info.version, info.sha256), publicKeyPem, Buffer.from(info.sig, 'base64'))) {
    throw new Error('BAD_SIGNATURE');
  }
  if ((await sha256File(file)) !== info.sha256) throw new Error('BAD_SIGNATURE');
  return info.version;
}

function isNewer(candidate, current) {
  const a = candidate.split('.').map(Number);
  const b = current.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

module.exports = { signInstaller, verifyInstaller, isNewer, sha256File };
