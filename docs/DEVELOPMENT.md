# Developing SavTxt

An offline, encrypted notebook for Windows (Electron). Notes live encrypted in
`%APPDATA%\SavTxt\vault` on the PC where the app is installed.

Maintained and developed by [Chandan Digital](https://chandandigital.com/).
Copyright © 2026 Chandan Digital. Open source under the MIT License, see `LICENSE`.

## Release a bug fix or update

1. Install the build tools once: `npm install`
2. Make your change, then run the tests: `npm test`
3. Raise `"version"` in `package.json`, for example `2.2.3`
4. Build and sign: `npm run release`
5. Give out both files from `dist\`: `SavTxt Setup <version>.exe` and `SavTxt Setup <version>.exe.sig`
6. In the app: Tools > Install update, pick the `.exe` (the `.sig` must sit next to it)

Signing needs your private key at `%USERPROFILE%\.savtxt\update-key.pem` (created once by `npm run keygen`, never part of this repository).
Back it up and keep it secret. Never run `npm run keygen` again while it exists:
a new key makes installed copies refuse your updates.

If the build fails with `could not open file ... .nsh`, the folder path is too
long for the installer tool. Build from a short drive letter:

```powershell
subst Z: . ; Push-Location Z:\ ; npm run release ; Pop-Location ; subst Z: /D
```

## Change the icon

Edit `build\icon.svg`, copy the same drawing into the `#mark` symbol in
`index.html`, then regenerate `build\icon.ico` and `build\icon.png`:

```powershell
npx electron scripts\render-icon build\icon.svg build
```

## Files

- `main.js`: window, offline lock-down, all file access (vault, backups, updates)
- `vault.js`: encryption and the vault on disk
- `backup.js`: backup format, checks, merge and replace restore
- `update.js`: signed update checks
- `preload.js`: the only bridge between the page and `main.js`
- `index.html`, `style.css`, `app.js`: the interface
- `test\`: unit tests, run with `npm test`
