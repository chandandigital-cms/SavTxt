<div align="center">

<img src="build/icon.png" width="96" alt="SavTxt icon">

# SavTxt: encrypted offline notepad for Windows

**Password-protected notes and folders, encrypted with AES-256 and stored only on your own PC.**
No cloud, no account, no internet. Free and open source.

[![Download for Windows](https://img.shields.io/github/v/release/chandandigital-cms/SavTxt?label=Download%20for%20Windows&style=for-the-badge&color=c99a3e)](https://github.com/chandandigital-cms/SavTxt/releases/latest)

[![License: MIT](https://img.shields.io/github/license/chandandigital-cms/SavTxt)](LICENSE)
![Platform: Windows 10 and 11](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-1c1c1e)
![Works offline](https://img.shields.io/badge/internet-not%20needed-1c1c1e)
[![Downloads](https://img.shields.io/github/downloads/chandandigital-cms/SavTxt/total)](https://github.com/chandandigital-cms/SavTxt/releases)

</div>

![SavTxt notebook with folders, a pinned note and the encrypted save status](docs/screenshots/notebook-dark.png)

SavTxt is a secure notepad for people who want their notes private. Every note,
title and folder name is encrypted on your computer before it is saved, and the
app blocks all network access, so nothing you write can leave your PC through it.

## Features

- **Encrypted notes.** AES-256-GCM encryption, master password stretched with scrypt. Titles and folder names are encrypted too
- **Fully offline.** No sign-up, no sync, no tracking. The app refuses every network request
- **Folders and subfolders** to organise notes, with move, rename and delete
- **Select many notes at once** to move, delete or restore them (Ctrl + A, Shift + click, Delete)
- **Trash** with restore and delete forever
- **Encrypted backup and restore** to a single file, with merge or replace and an automatic recovery point
- **Auto-lock** after idle time, when Windows locks and when the PC sleeps
- **Plain text or formatted Article mode** with headings, lists, tables, links and colours
- **Search across all notes**, pinning, light and dark themes, keyboard shortcuts
- **Signed updates** that install from a file, so the app never needs to go online to update

## Download and install

### Install with one command

Open **PowerShell** and run:

```powershell
irm https://raw.githubusercontent.com/chandandigital-cms/SavTxt/main/install.ps1 | iex
```

It downloads the latest release from GitHub, checks the file against the SHA-256
checksum GitHub publishes, installs SavTxt and opens it. Run the same command
again later to update; your notes are kept. You can read
[install.ps1](install.ps1) before running it.

With the [GitHub CLI](https://cli.github.com/) instead:

```powershell
gh release download --repo chandandigital-cms/SavTxt --pattern "*.exe" --dir $env:TEMP --clobber; Start-Process (Get-ChildItem $env:TEMP\SavTxt*.exe | Sort-Object LastWriteTime | Select-Object -Last 1).FullName
```

### Install from the download page

1. Download `SavTxt.Setup.exe` from the [latest release](https://github.com/chandandigital-cms/SavTxt/releases/latest)
2. Run it and choose a master password. There is no password reset, so pick one you will remember

Windows may show **"Windows protected your PC"** because the installer is new and
not yet code-signed. Click **More info**, then **Run anyway**. The full source is
in this repository if you want to check what it does.

## How SavTxt protects your notes

1. **Your master password never leaves your PC and is never stored.** SavTxt stretches it with scrypt, a slow key function that makes guessing passwords expensive.
2. **Every note is encrypted with AES-256-GCM** before it is written to disk, one file per note. Titles and folder names are inside the encryption too, so the vault folder reveals nothing readable.
3. **Tampering is detected.** If an encrypted file is changed outside the app, SavTxt refuses to open it instead of showing altered text.
4. **The app is cut off from the network.** It loads nothing from the internet and sends nothing out, so your private notes stay on your Windows PC.

## SavTxt compared with Windows Notepad

| | Windows Notepad | SavTxt |
|---|---|---|
| Password protection | No | Yes, master password |
| Encryption on disk | No | AES-256-GCM |
| Folders | No | Yes, nested |
| Trash and restore | No | Yes |
| Encrypted backup | No | Yes |
| Works without internet | Yes | Yes, network is blocked |

<details>
<summary>More screenshots</summary>

![SavTxt in light theme](docs/screenshots/notebook-light.png)

![SavTxt lock screen asking for the master password](docs/screenshots/lock-screen.png)

</details>

## FAQ

### Is SavTxt free?
Yes. It is free and open source under the MIT License.

### Does it need internet or an account?
No. It works fully offline and has no account. It never connects to a server.

### Where are my notes stored?
In `%APPDATA%\SavTxt\vault` on your PC, as encrypted files. Without your master password they cannot be read.

### What if I forget my master password?
The notes cannot be recovered, by design. Nobody, including the developer, can open them.

### How do I move my notes to another computer?
Tools > Back up everything creates one encrypted file. On the other PC, install SavTxt and use Tools > Restore from backup.

### Is it safe to install?
The code is public in this repository. The installer is not yet code-signed, which is why Windows shows a warning the first time.

## For developers

SavTxt is built with Electron and plain JavaScript, with no runtime dependencies.
See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) to build, test and release it.

## License

[MIT](LICENSE). Copyright © 2026 [Chandan Digital](https://chandandigital.com/).
Maintained and developed by Chandan Digital.
