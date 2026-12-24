# Backups and restoring

The app copies its own records every day, and with the suite installed, Central Storage Backup copies every app. This guide shows where the copies are, how to keep one somewhere else and how to go back to one.

## Where your records are

| Your setup | Records | Daily copies |
| --- | --- | --- |
| Suite, without a shared folder | `%LOCALAPPDATA%\Programs\Business Suite\Purchasing Manager\purchasing.sqlite` | `backups` in the same folder |
| Suite, with a [shared folder](connect-the-suite.md) | `purchasing\purchasing.sqlite` in the shared folder | `snapshots\purchasing` in the shared folder |
| Just this app | `purchasing.sqlite` in the app's folder | `backups` in the app's folder |

Everything is in that one file: orders, stock, suppliers, accounts, uploaded certificates and the activity record.

## What is copied, and when

**The app itself** makes a copy for each day it runs and refreshes today's about once an hour. Each copy is opened and checked before it counts. The newest 14 days are kept.

**Central Storage Backup** makes one archive of all apps every day at 9 AM and whenever you start an app. It checks each archive by unpacking it. Archives are never deleted, so clear out old ones yourself when space gets short.

Both work while people are using the app. An Admin sees the time of the latest copy, or what went wrong, under **Settings**.

## Keep a copy somewhere else

A copy on the same disk doesn't help if the disk fails. Pick at least one of these:

- **Central Storage Backup** can add a copy to OneDrive, Google Drive or Dropbox. Open it, choose the folder of the service and then **Save destinations**.
- **A second drive for the daily copies.** Set `PURCHASING_BACKUPS` to a folder on it. [Every setting](configuration.md#records-and-copies) shows how.
- **By hand.** Copy the newest archive to a USB drive once a week.

> [!WARNING]
> The copies are not encrypted. Anyone who can open one can read your business records. Use a private folder or an encrypted drive.

## Make a copy right now

Do this before anything big, such as a large import. In the suite, open **Central Storage Backup** and choose **Back up now**. With just this app, [close it](install.md#open-and-close-the-app) and copy every file that starts with `purchasing.sqlite` to another folder.

If you are used to a command line, `npm run backup` in the app's folder makes a checked copy while the app is running. Those copies are never removed automatically.

## Go back to an earlier day

You lose what was entered after that copy, so keep the current records until you are sure.

1. **[Close the app](install.md#open-and-close-the-app).** Nobody can be working while you do this. After an update it can run without a window, so check that its page no longer opens.
2. Open the folder with the records. Move **every file whose name starts with `purchasing.sqlite`** to a new folder named `before-restore`. There can be up to three, and they belong together.
3. In the daily copies, find the day you want. The name ends in the date, such as `purchasing.sqlite.2026-12-18.sqlite`.
4. Copy it into the folder with the records and rename the copy to `purchasing.sqlite`.
5. Start the app. Everyone has to sign in again. Check a few recent orders before people carry on.

To undo the restore, close the app and move the files from `before-restore` back.

> [!IMPORTANT]
> If the apps share a folder, the others have already seen the newer records. Restore all of them from the same archive instead, as described below. If you restore only this app, it notices that its shared files are newer, stops sharing and says so in **Settings**. [Shared files in detail](../reference/shared-files.md) explains how to start sharing again.

## Restore from a suite archive

The archive is an ordinary ZIP file named `Central-` followed by the date, in `%USERPROFILE%\Central Storage Backups`.

**For this app alone,** open the archive in File Explorer. The records are in `data\projects\Purchasing Manager`, or in `data\site\purchasing` if the apps share a folder. Copy `purchasing.sqlite` out and follow the steps above from step 4.

**To check an archive or unpack everything,** open PowerShell and run:

```powershell
cd "$env:LOCALAPPDATA\Programs\Business Suite\Central-storage-backup"
Set-ExecutionPolicy -Scope Process RemoteSigned -Force
. .\Ensure-Python.ps1
$python = Resolve-CentralPython
$set = Get-ChildItem "$HOME\Central Storage Backups" -Filter "Central-*.zip" |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
& $python live.py verify $set.FullName
& $python live.py restore $set.FullName "$HOME\Central Recovery Trial"
```

This takes the newest archive, checks it and unpacks it into a new folder. It never overwrites your live records. Copy the parts that you need from there while the apps are closed.

## Move to a new PC

The same archive carries your records to another computer.

1. On the old PC, choose **Back up now** and copy the new archive to a USB drive. Then stop using the apps there.
2. On the new PC, [install the suite](install.md#install-the-whole-suite), but don't open the apps yet.
3. Put the records in place:
   - **With a shared folder,** copy `data\site` from the archive to the new PC, for example as `C:\SiteData`, and [point the apps to it](connect-the-suite.md#3-tell-the-apps-where-it-is).
   - **Without one,** copy each app's records from its folder in `data\projects` to its folder in `%LOCALAPPDATA%\Programs\Business Suite`. They are `purchasing.sqlite`, `desk.sqlite` and `shipping.sqlite`. For Ledger, copy the whole `data` folder.
4. Copy `data\sales` to `%USERPROFILE%\.sales` and `data\workflow` to `%USERPROFILE%\.workflow`, if they are in the archive.
5. Start each app and sign in with your old login. Settings that you made on the old PC, such as addresses and certificates, have to be made again.

## Practice once

A backup you have never restored is only a hope. Once a year, open a copy beside the live app. It takes ten minutes, and nothing live is touched.

1. Copy one of the daily copies to a new folder, for example as `C:\RestoreTest\copy.sqlite`.
2. Open PowerShell and run this. It starts the app a second time, with that copy and at another address:

```powershell
cd "$env:LOCALAPPDATA\Programs\Business Suite\Purchasing Manager"
$env:PURCHASING_DB = "C:\RestoreTest\copy.sqlite"
$env:PURCHASING_BACKUPS = "C:\RestoreTest\copies"
$env:CENTRAL_BACKUP_ON_START = "0"
$env:PORT = "4396"
# Keep the copy away from other devices and from suppliers.
foreach ($name in "PUBLIC_ORIGIN", "TEAM_IP", "TLS_CERT", "TLS_KEY", "SUPPLIER_WEBHOOK_URL") {
  Set-Item -Path "Env:$name" -Value ""
}
.\Launch.cmd
```

3. Open `http://127.0.0.1:4396` in a private browser window and sign in with your usual login. In an ordinary window it would sign you out of the live app.
4. Compare the newest order, a receipt and the stock of one item with the live app. If it asks you to set up a workspace, it did not find the copy. Check the path.
5. Close the PowerShell window. That stops the copy and forgets the settings above. Then delete the test folder.

A copy opened like this shares nothing with the other apps.
