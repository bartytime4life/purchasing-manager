# Install and update

Purchasing Manager runs on one Windows PC and opens in the browser. There is no cloud account to create and no database server to look after.

![What goes where: the program, your records and the backups are kept apart, and updates only touch the program](../images/install-map.png)

## Pick your way in

| You want to | Do this | Time |
| --- | --- | --- |
| Look around first | [Try the sample company](#try-the-sample-company-first) | 5 minutes |
| Run the whole business suite | [Install everything with one download](#install-the-whole-suite) | 15 minutes |
| Run only Purchasing Manager | [Install just this app](#install-just-this-app) | 10 minutes |
| Let a team sign in from their own computers | Install it on one PC, then [open it to other devices](other-devices.md) | An hour, with someone technical |

Install it on **one** PC only, even for a team. Everyone else opens it in the browser. A second installation would keep records of its own.

You need Windows 10 or 11 and an internet connection for the first installation. You don't need administrator rights. Afterwards the app works offline.

## Try the sample company first

The sample is a made-up bike maker with nine people and a year of requests, orders, deliveries and problems to look at. Every picture in these guides comes from it.

1. [Download Purchasing Manager](https://github.com/bartytime4life/purchasing-manager/archive/refs/heads/main.zip).
2. Right-click the downloaded file, choose **Properties**, tick **Unblock** and choose **OK**. Then extract it.
3. Double-click `Demo.cmd` in the extracted folder. The first time, it may need a minute to fetch what it needs.
4. Your browser shows the nine people who work there. Choose **Riley Brooks** to see everything, or someone else to see their part of the work.
5. Use the **Sample company** button at the top to sit at another desk at any time. Try **Avery Stone** to see what a supplier sees.

Nothing you do there is kept. Close the black window to stop it, and the sample is gone. It never touches real records and can run beside the real app.

## Install the whole suite

One installer sets up Purchasing Manager together with Sales, Production Demand Desk, Shipping & Receiving, Ledger, Operations, Workflow, Maintenance, Compliance & Safety, and Continuing Education & Training, and Central Storage Backup.

1. Sign in to Windows as the person who will run the apps. Everything is installed for that account only.
2. [Download BusinessSuiteSetup.ps1](https://github.com/bartytime4life/Business-Central-storage-Backup/releases/latest/download/BusinessSuiteSetup.ps1), then right-click it and choose **Run with PowerShell**.
3. Windows asks **Do you want to open this file?** and shows an **Unknown Publisher**, because the script is not signed yet. To be sure you have the genuine file, choose **Cancel** and [compare its checksum](#check-the-download) first. You can also read it in Notepad, it is short. Then choose **Open**.
4. Leave the PC online while it works. It fetches Node.js and Python if they are missing.
5. When it says that all suite apps are ready, open **Start → Business Suite → Purchasing Manager**.

The black window that opens is the app itself, so [keep it open while you work](#open-and-close-the-app). Your browser opens at `http://127.0.0.1:4320`, which only this PC can reach.

While a backup runs, for example just after an app starts, a second, empty black window can appear for a moment. Leave it alone, it closes by itself.

Carry on with [Getting started](getting-started.md). To let the apps share orders and stock, follow [Connect the suite](connect-the-suite.md).

### What the installer changes

| It adds | Where |
| --- | --- |
| The apps | `%LOCALAPPDATA%\Programs\Business Suite` |
| A **Business Suite** folder in the Start menu | One shortcut for each app |
| Its own copies of Node.js and Python, only if yours are missing or too old | `%LOCALAPPDATA%\CentralStorage` and `%LOCALAPPDATA%\Business Central Storage Backup` |
| Two scheduled tasks | **Central Storage Backup**, every day at 9 AM and whenever an app starts. **Business Suite Updates**, at sign-in and every 15 minutes. |
| A folder for the backups | `%USERPROFILE%\Central Storage Backups` |

It does not install a Windows service, open the firewall, change your PATH or touch other programs. If a folder for one of the apps already exists, the installer keeps it and its records.

You can paste any of these paths into the address bar of File Explorer.

### Check the download

Open PowerShell in the folder with the download and run:

```powershell
Get-FileHash .\BusinessSuiteSetup.ps1
```

The result must match the line for `BusinessSuiteSetup.ps1` in `SHA256SUMS.txt` on the [release page](https://github.com/bartytime4life/Business-Central-storage-Backup/releases/latest).

## Install just this app

1. [Download Purchasing Manager](https://github.com/bartytime4life/purchasing-manager/archive/refs/heads/main.zip). Right-click the file, choose **Properties**, tick **Unblock**, then extract it to a folder that will stay where it is, such as `C:\Purchasing Manager`. Don't use a folder that OneDrive, Dropbox or Google Drive synchronizes.
2. Double-click `Install.cmd`. It fetches Node.js and Python if needed, sets up the daily backup and places Central Storage Backup in the folder next to it.
3. Double-click `Launch.cmd` whenever you want to use the app. Keep its window open.

Your records are kept in the same folder, in `purchasing.sqlite`, with the daily copies in `backups`. Never delete that folder without [saving the records](backups.md) first.

### On a Mac or on Linux

Install [Node.js 24](https://nodejs.org/) or newer, then run this in the extracted folder:

```sh
npm start
```

Then open http://127.0.0.1:4320 in your browser. `npm run demo` starts the sample company instead, at http://127.0.0.1:4321. The app and its own daily copies work the same. The installer, automatic updates and Central Storage Backup are for Windows.

## Open and close the app

Open it from **Start → Business Suite → Purchasing Manager**, or with `Launch.cmd` in its folder. If it is already running, this only shows the page again. Closing the browser doesn't stop the app, so others can go on working.

To close it, close its black window. **After an automatic update the app runs on without a window.** If [its page](http://127.0.0.1:4320) still opens, paste this into PowerShell:

```powershell
Get-NetTCPConnection -LocalPort 4320 -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Confirm }
```

It asks before it stops anything, and the program it names should be **node**. Signing out of Windows closes the app too. Neither harms your records, because everything you saved is already on the disk.

## Updates

**With the suite,** updates arrive by themselves. Every 15 minutes the PC checks for a new version, makes a backup and then replaces program files only. Your records and settings are never touched. If the app is open, it restarts by itself without its window, and a form you were filling in stays on the screen.

- To see what happened, open `%LOCALAPPDATA%\Programs\Business Suite\Updates\status.txt`.
- To turn updates off for a while, open **Task Scheduler** and disable **Business Suite Updates**. Enable it again to catch up.
- An app is skipped if someone changed its program files or if the backup before the update failed.

**With just this app,** you update when you want to:

1. [Close the app](#open-and-close-the-app), and copy `purchasing.sqlite` and the `backups` folder somewhere safe.
2. Download the new version, unblock it and extract it.
3. Copy the new files over the old folder. Your records have other names, so they stay.
4. Start `Launch.cmd` and check that your latest orders are there.

If you used Git to download the app, close it and run `git pull` instead.

## Check that all is well

Before you trust it with real work, spend ten minutes on [the first checks](getting-started.md#7-check-it-before-you-rely-on-it).

An Admin can open **Settings** at any time to see when the last copy of the records was made and, if you share data with other apps, when the last files were shared. If something is wrong, it says what. [When something goes wrong](troubleshooting.md) has the answers to the usual messages.
