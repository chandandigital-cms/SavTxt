// Part of: npm run release
// Signs the installer that `npm run dist` just built, so Tools > Install update accepts it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { signInstaller, verifyInstaller } = require('../update');
const { version } = require('../package.json');

const keyFile = path.join(os.homedir(), '.savtxt', 'update-key.pem');
const exe = path.join(__dirname, '..', 'dist', `SavTxt Setup ${version}.exe`);

(async () => {
  const info = await signInstaller(exe, version, fs.readFileSync(keyFile, 'utf8'));
  // the public key inside the app must accept what we just signed
  await verifyInstaller(exe, info, fs.readFileSync(path.join(__dirname, '..', 'update-pub.pem'), 'utf8'));
  fs.writeFileSync(exe + '.sig', JSON.stringify(info, null, 2) + '\n');
  console.log('Signed ' + path.basename(exe) + ' as version ' + version);
  console.log('Ship both files together: the .exe and the .exe.sig');
})().catch((e) => {
  console.error('Signing failed: ' + e.message);
  process.exit(1);
});
