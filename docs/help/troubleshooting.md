# When something goes wrong

Find what you see on the screen, and what to do about it. Your records are safe in all of these cases: the app would rather refuse a change than save half of it.

> [!TIP]
> Two things solve most problems: [close the app](install.md#open-and-close-the-app) and start it again, then reload the page in the browser.

## The app doesn't open

| What you see | What to do |
| --- | --- |
| **Cannot connect to the shared server** or "This site can't be reached" | The app isn't running. Start it from **Start → Business Suite**, or with `Launch.cmd`, and keep its window open. |
| **Reconnecting** at the top of the page, or **The guides could not be read** | The page has lost the app, usually because its window was closed. Start it again. The page carries on by itself, and an open form stays. |
| **Another program is using port 4320** | Something else on this PC uses the same number at the end of its address. Close that program, or [give this app another number](configuration.md#address-and-other-devices). |
| The window shows another error | Read its last lines, and look for them further down this page. |
| A message that Windows blocked a script | The download is still marked as coming from the internet. Delete the folder, right-click the ZIP, choose **Properties**, tick **Unblock** and extract it again. |
| The setup stops while it downloads Node.js or Python | Connect to the internet and run `Install.cmd` again. It carries on where it stopped. |
| The data root is **inside a synced folder** | Choose a folder that OneDrive, Dropbox and Google Drive don't synchronize, such as `C:\SiteData`. |
| **Existing data was found at …** | You have records from before the shared folder. [Move them](connect-the-suite.md#move-existing-records) and start again. Nothing was changed. |
| **site.json is not valid** | The rest of the message says which line to fix. Compare it with [the example](connect-the-suite.md#2-describe-your-business). |
| **Set PUBLIC_ORIGIN, TLS_KEY, TLS_CERT and TEAM_IP** | One of the four settings for other devices is missing. [Set all four](other-devices.md#way-1-let-the-app-do-it), or remove them. |

## Signing in

| What you see | What to do |
| --- | --- |
| **Incorrect login or password** | Check the Caps Lock key. An Admin can set a new password for you. |
| **Try again in a minute** | There were too many tries. Wait a minute. |
| You are asked to sign in again | A sign-in lasts eight hours. It also ends when an Admin changes your access or restores a backup. |
| **Set up your workspace** instead of your records | The app is looking in another place, usually because a setting is missing or changed. Don't create a new workspace. Close the app and check [where your records are](backups.md#where-your-records-are). |
| **Create the first administrator on the local server** | The very first account has to be made on the PC that runs the app. |
| Another tab suddenly shows someone else's name | All tabs of a browser profile share one sign-in. Give each person their own profile, or use a private window for the second one. |
| A supplier sees another company's orders | Set the account to **Disabled** at once. Then check which supplier it was set up for, because an account sees every order of that one supplier. |

## Saving and approving

| What you see | What to do |
| --- | --- |
| **Someone else changed this record** | Your entries are still in the form. Copy what you need, close it and open the record again. |
| **Workspace changed. Review the latest records and try again** | Someone saved something a moment before you. Look at the record again, then repeat. |
| **Another person must review this submission** | You wrote or submitted it yourself. Ask someone else, or [allow Admins to approve their own work](approvals.md#working-on-your-own). |
| **Order exceeds the current purchase order limit** | Lower the order, or ask an Admin to [change the limit](approvals.md#set-the-rules). |
| **Cost center … would exceed its budget** | Pick another cost center or date, or have Finance [revise the budget](budgets-and-reports.md#budgets). |
| **No approved budget for …** | There is no budget for that cost center on the delivery date. |
| **Vendor bills are recorded in Ledger now** | Enter the bill in Ledger. It shows here once Ledger has [read your orders](connect-the-suite.md#ledger). |
| **Currency is locked** | It can't change once prices, rates or stock values exist, because it would relabel them. |
| **Approve** is missing | You wrote, last edited or submitted it, you have already approved it once, or your role is not Approver or Admin. |
| Another button is missing | Your role may not do that, or the record is in another state. [See the roles](people-and-access.md#the-ten-roles). |

## Deliveries and stock

| What you see | What to do |
| --- | --- |
| An arrival is still listed after you booked it in | Open it. If your own receipt covers it, choose **Link receipt**. Don't book it in again. [Which button to choose](receiving-and-quality.md#when-the-dock-has-already-unloaded-it). |
| **Undo** is refused | Some of the goods were used, moved, counted or sent back since. Correct the stock under **Inventory** instead. |
| The goods arrived, but planning ignores them | Open the item and look at its bins. Goods that wait for inspection, sit in a **Hold** bin or are past their date count as yours, but not as available. |
| A shortage doesn't go away after you ordered | Only an issued order counts as supply. Choose **Mark issued**, and check that the delivery date is early enough. |
| **Invoices** stays empty | In Ledger, choose [Read orders](connect-the-suite.md#ledger) and enter the bill from its order. The practice workspace doesn't read Ledger. |

## Loading a list

| What you see | What to do |
| --- | --- |
| **This is an Excel workbook** | In Excel, choose **Save as** and pick **CSV UTF-8 (Comma delimited)**. |
| **Some letters can't be read** | The same: save the file as CSV **UTF-8**. |
| **Load up to 2000 rows at a time** | Split the file. |
| Rows are marked to fix | Each one says what is wrong. Correct them in the file and choose it again. Nothing has been saved. |
| Rows are **already here** | They are left unchanged. Change existing records in the app. |

## Shared files

These appear under **Settings**, or above a list that comes from another app. The app keeps the last figures it could trust until the problem is solved.

| What you see | What it means and what to do |
| --- | --- |
| **There is no site.json in the data folder** | Create it as described in [Connect the suite](connect-the-suite.md#2-describe-your-business), then restart. |
| **Has shared nothing yet** | Open the other app once, and [turn its sharing on](connect-the-suite.md#4-turn-on-what-each-app-shares). |
| **it belongs to another site** | The apps use different folders, or `site` in `site.json` was changed. Use one folder and the original name. |
| **its contents changed after it was written** or **it is missing** | Someone edited, moved or deleted a file in `outbox`. Put the original back from the last backup. Never edit these files. |
| **was not written from this database** | The records were restored from an older backup. See [Shared files in detail](../reference/shared-files.md). |
| A record is **not shared or not up to date** | **Settings** names it. Quantities must be whole numbers to be shared. For half a box, count pieces instead. |
| A link opens the other app, but its figures here are old | [Check the two separately](connect-the-suite.md#when-a-link-works-but-the-figures-are-old). |

## Backups

| What you see | What to do |
| --- | --- |
| **Automatic backup failed** in Settings | Usually the disk is full or the folder in `PURCHASING_BACKUPS` isn't there. The rest of the message says which. |
| Central Storage Backup says that **projects** or **databases** are **missing** | An app's folder or records have moved, or an older backup app is waiting for an app that you have never opened. Put the folder back, or open that app once. If you removed an app on purpose, [tell the backup](uninstall.md#remove-only-purchasing-manager). If you reinstalled the suite, [put back the records of every app](uninstall.md#coming-back-later). If every name it lists is in a `backups` folder and has a date in it, nothing is lost: rename `status.json` in `%USERPROFILE%\Central Storage Backups` to `status-old.json` and back up again. |
| No new archive for days | Open **Task Scheduler** and check that **Central Storage Backup** is enabled. It runs only while you are signed in. |
| **Central Storage Backup is disabled** during the setup | Someone turned the scheduled task off. If that was not on purpose, enable it in **Task Scheduler**. |
| **Another Windows task has the backup task name** | It belongs to another installation. Leave it alone and ask whoever set it up. |

## Updates

| What you see | What to do |
| --- | --- |
| **Applying update. Your work will reopen automatically** | Wait a moment. The page reconnects by itself, and an open form stays. |
| An app is **deferred** in `Updates\status.txt` | The line says why. Often the backup failed, or a program file was changed by hand. |
| Nothing ever updates | Check that **Business Suite Updates** is enabled in **Task Scheduler**. An app that you installed without the suite installer [is updated by hand](install.md#updates). |

## Still stuck?

1. Look for the message in the [issues on GitHub](https://github.com/bartytime4life/purchasing-manager/issues). Someone may have had it before.
2. If not, try to make it happen again in the [sample company](install.md#try-the-sample-company-first). Then you can describe it with made-up records.
3. [Open a new issue](https://github.com/bartytime4life/purchasing-manager/issues/new) with the exact message, the steps that lead to it, what you expected instead, your role and your version of Windows. The last lines from the app's window help too.

> [!IMPORTANT]
> The issues are public. Leave out names, prices and passwords, and never attach your records file, a backup, `site.json` or a picture of real orders. For a security problem, follow [SECURITY.md](../../SECURITY.md) instead.
