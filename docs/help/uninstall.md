# Uninstall

There is no uninstall button yet, so you remove it by hand. It takes about ten minutes and needs no administrator rights. Your records and backups stay until you delete them yourself.

![The program goes when you uninstall. Your records and the backups stay, but save a copy of the records first](../images/install-map.png)

> [!WARNING]
> Unless you use a shared data folder, **your records are inside the program folder**. Save a copy before you delete anything.

| You want to | Do this |
| --- | --- |
| Stop using it for a while | [Close the app](install.md#open-and-close-the-app). Nothing else is needed, and it's all there when you come back. |
| Take away the whole suite | [Save your records](#first-save-your-records), then [remove the suite](#remove-the-whole-suite). |
| Take away this app and keep the others | [Remove only Purchasing Manager](#remove-only-purchasing-manager). |
| Take away an app that you installed by itself | [Remove a single-app installation](#remove-a-single-app-installation). |
| Get rid of the sample company | [Delete one folder](#remove-the-sample-company). |
| Use it on another PC instead | [Move to a new PC](backups.md#move-to-a-new-pc). |

The steps for the whole suite and for a single app were run in order on 24 December 2026, by a script on a clean Windows Server 2025 machine with an ordinary user account. Nobody has gone through them by hand on a Windows 10 or 11 PC yet, so look at each folder before you delete it, and [tell us](https://github.com/bartytime4life/purchasing-manager/issues) if something looks different.

## If other people use it

Tell them when it stops, then look through what is still open, because nobody will be reminded of it afterwards:

- drafts and forms that someone is still writing
- orders that have not arrived, under **Receiving**
- arrivals to book in and goods going back to vendors
- bills in Ledger that wait for a delivery

**Receiving → Export** and **Purchase orders → Export** save the open orders as a list to work from.

## First, save your records

1. Open **Start → Business Suite → Central Storage Backup** and choose **Back up now**. Wait until it shows the new archive.
2. Open `%USERPROFILE%\Central Storage Backups` in File Explorer and copy the newest `Central-….zip` to a USB drive or another computer.

If you have only Purchasing Manager, [close it](install.md#open-and-close-the-app) and copy `purchasing.sqlite` and the `backups` folder instead. **Settings → Export records** also gives you your purchasing data in a readable form.

The archive holds everything needed to come back later. [Backups and restoring](backups.md) explains how. It is not encrypted, so keep it somewhere private.

## Remove the whole suite

1. **Close everything.** Close the black window of every app and the window of Central Storage Backup.
2. **Remove the Demand Desk with its own uninstaller.** In File Explorer, open `%LOCALAPPDATA%\Programs\Business Suite\Production-demand-desk`, double-click `uninstall.cmd` and type `y`. It stops the desk, takes away its shortcuts and shows where its records are.
3. **Remove the two scheduled tasks.** Open **Task Scheduler**, select **Task Scheduler Library** and delete **Central Storage Backup** and the task whose name starts with **Business Suite Updates**.
4. **Sign out of Windows and back in.** An app that restarted after an update has no window to close. This stops the last of them, and nothing starts them again.
5. **Remove the shortcuts.** Press <kbd>Win</kbd> <kbd>R</kbd>, enter `shell:programs` and delete the **Business Suite** folder.
6. **Delete the programs.** In File Explorer, open `%LOCALAPPDATA%\Programs` and delete **Business Suite**.
7. **Delete what they used.** Open `%LOCALAPPDATA%` and delete **ProductionDemandDesk**, **CentralStorage** and **Business Central Storage Backup**. The first one can hold files that you exported from the Demand Desk, in its **Exports** folder, so move those out first. The other two hold only the private copies of Node.js and Python.
8. **Remove your own settings, if you made any.** Search the Start menu for **Edit environment variables for your account** and delete those that end in `_DATA_ROOT`, along with any others you added for the suite.

An older copy of the Demand Desk has no `uninstall.cmd`. Right-click its icon beside the clock and choose **Quit**. Then delete **Production Demand Desk** in `shell:programs` and **Production Demand Desk Monitor** in `shell:startup`.

> [!NOTE]
> If someone also put Ledger online with its own server setup, that has separate tasks, firewall rules and a folder in `%ProgramData%`. Its [own guide](https://github.com/bartytime4life/Accounting) covers those.

### Then decide about the records

These folders hold your business records. The steps above leave them alone. Delete them only if you are sure.

| Folder | What is in it |
| --- | --- |
| The shared data folder, if you made one | Orders, stock, books, deliveries and plans |
| `%USERPROFILE%\.sales`, or an older folder ending in `-sales` | Quotes and orders from Sales |
| `%USERPROFILE%\.workflow` | Tasks from Workflow |
| `%USERPROFILE%\.maintenance-desk` | Machines and work orders from Maintenance |
| `%USERPROFILE%\Business Suite Data` | Records from Compliance & Safety, and Continuing Education & Training |
| `%USERPROFILE%\Central Storage Backups` | All backup archives, and drafts of unfinished forms |
| `Central Storage Backups` and `Business Suite Drafts` in Google Drive, Dropbox or OneDrive | Copies, if you turned those on |

### The last traces

- **The Demand Desk** keeps its sign-in to Google Drive, Dropbox or OneDrive in `%APPDATA%\rclone`, if you connected one. Delete that folder, unless you use rclone for something else.
- **Python** may have left copies of downloaded parts in `%LOCALAPPDATA%\pip`. If nothing else on the PC uses Python, you can delete it.
- **The browser** keeps unfinished drafts for the address `127.0.0.1`. Clear them in the browser's settings under site data.
- **Windows** can remember two names for notifications. They do no harm. To remove them, run this in PowerShell:

```powershell
Remove-Item "HKCU:\Software\Classes\AppUserModelId\ProductionDemandDesk.Monitor" -ErrorAction SilentlyContinue
Remove-Item "HKCU:\Software\Classes\AppUserModelId\BusinessSuite.CentralStorageBackup" -ErrorAction SilentlyContinue
```

## Remove only Purchasing Manager

The easy way is to [close it](install.md#open-and-close-the-app) and delete its shortcut, as in step 2. The folder does no harm, and backups and updates of the other apps carry on.

To delete it as well, and keep the rest of the suite running:

1. [Save your records](#first-save-your-records), then [close the app](install.md#open-and-close-the-app).
2. Delete **Purchasing Manager** from the **Business Suite** folder in the Start menu. Press <kbd>Win</kbd> <kbd>R</kbd> and enter `shell:programs` to find it.
3. Delete the folder `%LOCALAPPDATA%\Programs\Business Suite\Purchasing Manager`.
4. **Tell the backup that this was on purpose.** Otherwise it reports the missing app and stops, and updates for the other apps wait too. Open `%USERPROFILE%\Central Storage Backups` and rename `status.json` to `status-old.json`. If there is an `apps.json` that mentions Purchasing Manager, remove that entry. If you ever set `PURCHASING_DB`, [delete that setting](configuration.md#on-the-computer).
5. Open **Central Storage Backup** and choose **Back up now** to see that it works again.

These are still needed as long as one other app of the suite stays:

| Leave this | Because |
| --- | --- |
| The shared data folder, with its `purchasing` and `outbox` folders and `site.json` | The other apps look up your past orders there, and know the site by that file. |
| The scheduled tasks **Central Storage Backup** and **Business Suite Updates** | They look after every app. |
| `CentralStorage` and `Business Central Storage Backup` in `%LOCALAPPDATA%` | They can hold the Node.js and Python that the other apps run on. |
| `Central Storage Backups` in your user folder | It holds the archives and unfinished drafts of all apps. |

The others keep showing the last orders you shared, so tell the people who use them that nothing new will come.

The update log will list Purchasing Manager as skipped, which is fine. Running the installer again brings the app back.

## Remove a single-app installation

If you never used the suite installer:

1. [Close the app](install.md#open-and-close-the-app) and [save your records](#first-save-your-records).
2. Delete the app's folder.
3. If you have no other app from the suite, also delete the **Business-Central-storage-Backup** folder beside it, and the scheduled task **Central Storage Backup**.
4. Delete **CentralStorage** and **Business Central Storage Backup** from `%LOCALAPPDATA%`, if they are there.

## Undo the old connector

This matters only if someone once ran `connect-desk.mjs` to join an older copy of the Demand Desk. It changed that copy, not this app. Put back its `server.mjs` and `public/index.html` from before, delete `public/connect.mjs` and `public/live.mjs`, and check that it starts on its own.

## Remove the sample company

Close its window. It keeps nothing, so you only need to delete the folder that you extracted.

## Coming back later

1. [Install the suite](install.md#install-the-whole-suite) again, but don't open the apps yet.
2. Put back the records of **every** app from the archive, not only this one. Steps 3 and 4 of [Move to a new PC](backups.md#move-to-a-new-pc) say where they go. Records that you left on the PC are used again by themselves.
3. Start the apps, then open **Central Storage Backup** and choose **Back up now**.

If it says that **databases** are **missing**, an app from before has no records yet. Backups and updates of all apps wait until that is settled. Put its records back too, or, if you left it out on purpose, rename `status.json` in `%USERPROFILE%\Central Storage Backups` to `status-old.json` and back up again.
