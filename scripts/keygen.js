// Run once: npm run keygen
// Makes the key pair that signs SavTxt updates. The private key stays in your
// user folder, never in the project or the app. The public key ships in the app.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const priv = path.join(os.homedir(), '.savtxt', 'update-key.pem');
const pub = path.join(__dirname, '..', 'update-pub.pem');

if (fs.existsSync(priv)) {
  console.error('An update key already exists at ' + priv + '\nNot replacing it: apps built with the old key would stop accepting your updates.');
  process.exit(1);
}
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
fs.mkdirSync(path.dirname(priv), { recursive: true });
fs.writeFileSync(priv, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
fs.writeFileSync(pub, publicKey.export({ type: 'spki', format: 'pem' }));
console.log('Private key: ' + priv + '\n  Keep it secret and back it up. Without it you cannot sign updates.');
console.log('Public key:  ' + pub + '\n  Built into the app, safe to share.');
