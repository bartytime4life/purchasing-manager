# Connect the suite

Purchasing Manager works on its own. Together with the other apps of the business suite, an order that a customer places turns into parts to buy, goods on the shelf and a paid bill, without anyone typing it twice.

![The suite: seven apps around one shared folder, and what each one passes on](../images/suite-map.png)

## How it works

All apps run on the same PC and use **one shared folder** on its own disk. Each app keeps its own records and writes a copy of what others may see into that folder. The others only read it. No app can change another one's records, and if one is closed, the rest carry on.

| App | It gives Purchasing Manager | It gets from Purchasing Manager |
| --- | --- | --- |
| [Sales](https://github.com/bartytime4life/Sales) | The customer order that each part is for, through the Demand Desk | Stock, requests and orders, to answer customers |
| [Production Demand Desk](https://github.com/bartytime4life/production-demand-desk) | The parts production needs, and when | Stock, open orders and costs, to plan with |
| [Shipping & Receiving](https://github.com/bartytime4life/bartytime4life-Shipping---Receiving) | What reached the dock and what went back to a vendor | The orders to expect |
| [Ledger](https://github.com/bartytime4life/Accounting) | Each bill with its amount, due date and status, and the budgets you choose to share | Orders and receipts, to enter and check bills |
| [Operations](https://github.com/bartytime4life/Operations) | Nothing. It only checks | Everything shared, to compare it with the other apps |
| [Workflow](https://github.com/bartytime4life/Workflow) | Nothing. It only reminds | Open requests, late orders and arrivals to post, as tasks |

### One order through all of them

1. **Sales** confirms order SO-1001 and sends it to the desk.
2. **Production Demand Desk** works out that parts are missing and publishes the need.
3. **Purchasing Manager** lists the need under **Requisitions**, with the customer order it is for. One click makes the request. It is approved and ordered.
4. **Shipping & Receiving** shows the order as expected. When it arrives, the dock records it.
5. **Purchasing Manager** lists the arrival under **Receiving**. Recording the receipt puts the parts in stock.
6. **Ledger** sees what was ordered and received. You enter the bill from it, and it can be paid.
7. **Purchasing Manager** shows the order as billed and paid. **Operations** confirms that all of them agree.

## Set it up

Allow about half an hour. Install the suite [with the one installer](install.md#install-the-whole-suite) first.

> [!IMPORTANT]
> Do you already have orders in Purchasing Manager? Then read [Move existing records](#move-existing-records) before step 3.

### 1. Make the shared folder

Create a folder on the PC's own disk, such as `C:\SiteData`. It must not be inside OneDrive, Dropbox or Google Drive. Copying live records while they change can damage them, so the apps refuse to start there.

### 2. Describe your business

Create a text file named `site.json` in that folder, with this content. Change `site`, `name` and `time_zone` to your own.

```json
{
  "spec": "0.2.3",
  "site": "your-company",
  "name": "Your Company",
  "currency": "USD",
  "time_zone": "America/Chicago",
  "level": 1,
  "suite": null,
  "dropbox": { "intake": false, "exports": false, "backup": false, "bridge": false }
}
```

- `site` is a short name in lower-case letters, digits and hyphens. Choose it with care, because it can't be changed later.
- The suite works in US dollars for now. On its own, Purchasing Manager offers 15 currencies.
- In Notepad, choose **Save as type: All files**, so that the name doesn't end in `.txt`.

### 3. Tell the apps where it is

Open PowerShell and run this once. Change the folder if yours has another name.

```powershell
foreach ($app in "PURCHASING", "DESK", "SHIPPING", "LEDGER", "SALES", "OPERATIONS", "WORKFLOW") {
  [Environment]::SetEnvironmentVariable("${app}_DATA_ROOT", "C:\SiteData", "User")
}
```

Then sign out of Windows and back in, and open the apps you use from **Start → Business Suite**. The daily backup lists an app you have never opened as having no data yet. An older backup app reports it as missing instead, and automatic updates wait. If that happens, open the app it names and back up again.

If you ever set `PURCHASING_DB` for this app, delete it. It takes priority over the shared folder.

### 4. Turn on what each app shares

Purchasing Manager and Shipping & Receiving share as soon as they know the folder. Only a **Demo workspace** keeps its practice records to itself. Two of the others ask you first, because the choice matters.

#### Production Demand Desk

1. Save the Monday of your first planning week.
2. Under **Settings → Item policies**, give each purchased item the same ID as its SKU in Purchasing Manager. Items are matched by this code, never by name.
3. Turn on **Settings → Export files**. Only one desk can publish for a site, and that choice is permanent.
4. Open **Purchasing** and choose **Use Purchasing Manager**, so that the desk plans with your real stock.

Purchasing Manager also has a smaller planner of its own, under **Demand Desk** in the sidebar. Once the Production Demand Desk shares its needs, that planner takes no new plan, so nothing is bought twice. A plan that is already loaded keeps working but can't be replaced. Plan its materials in the Production Demand Desk, then choose **Remove plan**. **Demand intelligence**, production capacity and the digital twin work from that plan, so they stop when you remove it.

#### Ledger

1. Open **Ledger**. With the shared folder set, it starts in the edition that works with the other apps.
2. Create the company, then choose **Settings → Purchasing Manager → Read orders**.
3. Enter vendor bills under **Bills → Orders** from now on. Purchasing Manager shows them, and does not take new bills itself. [Invoices you recorded here earlier](../reference/shared-files.md#move-an-older-invoice-to-ledger) can move there too.
4. To see a budget from Ledger here, open it there under **Budgets** and tick the box that shares it. It is then listed under [Budgets](budgets-and-reports.md#budgets-from-ledger).

#### Shipping & Receiving

Nothing to turn on. Issued orders appear under **Expected**. Choose **Record arrival** when one comes in. The stock changes only when you record the receipt in Purchasing Manager.

#### Sales

To send customer orders to the desk, Sales needs the desk's ID and a password that both share. The [Sales guide](https://github.com/bartytime4life/Sales/blob/main/docs/companions.md) has the steps. Without them, Sales can still show stock and orders.

#### Operations and Workflow

Nothing to turn on. **Operations** lists what doesn't agree between the apps. **Workflow** turns open work into tasks for each person.

#### Maintenance

[Maintenance](https://github.com/bartytime4life/Maintenance) looks after machines, with equipment, recurring jobs and spare parts. When a spare runs low, someone there can send a task to the buyer in Workflow. The buyer then makes the request here, because Maintenance orders nothing itself. [Its guide](https://github.com/bartytime4life/Maintenance#readme) shows how to connect it to Workflow.

## Check the connection

In Purchasing Manager, open **Settings**. **Other apps** lists each one with the state of its files.

![Settings shows when the records were last backed up and shared, and the state of each other app's files](../images/settings.png)

| It says | What it means |
| --- | --- |
| Its shared files are read here | Connected. |
| Has shared nothing yet | The app hasn't been opened since you set the folder, or its sharing isn't turned on. |
| Reads what this app shares | It only reads, so there is nothing to receive. |
| Keeps its own records | It is part of the suite but exchanges nothing with this app. The link is there to open it. |
| A message in red | The files could not be used. The message says why, and [When something goes wrong](troubleshooting.md#shared-files) has the usual answers. |

**On this PC** says whether each app is open right now. **Mainspring**, the page that starts and opens every app of B.A.R.T.A, is listed while it is open.

**Records last shared** shows when this app last wrote its own files.

If a file is ever missing or was changed by hand, the apps keep the last figures they could trust, say so, and carry on. They never guess.

### Follow one test order

The surest check is one small, real order that passes through every app you use. Give the item the same code everywhere first.

1. **Production Demand Desk:** publish the need for one part. Within about 15 seconds it is listed under **Requisitions** in Purchasing Manager, with the quantity still to request.
2. **Purchasing Manager:** choose **Create requisition**, have it approved, make the order and choose **Mark issued**. An order that is only approved is not expected at the dock yet.
3. **Shipping & Receiving:** the order is listed as expected. Record an arrival for part of it.
4. **Purchasing Manager:** open the arrival under **Receiving** and record the receipt. The order now shows **Partial**, and the arrival leaves the list.
5. **Ledger:** enter a bill for the whole order under **Bills → Orders**. In Purchasing Manager it shows under **Invoices** as **Awaiting delivery**, because the rest is still missing.
6. **Operations and Workflow:** look for a mismatch or a leftover task that you can't explain.

### When a link works but the figures are old

The links under **Other apps** only open a page. The figures come from the shared files, so check the two separately. Files from the other apps are read about every 15 seconds. If a file could not be written, the app tries again about once a minute. If the figures stay old, look at **Settings** in the app they come from, since that is where the reason is shown.

## Move existing records

An app that already has records won't start empty beside them. It stops and tells you where the old ones are. To move Purchasing Manager:

1. [Close the app](install.md#open-and-close-the-app), then make a backup with **Central Storage Backup → Back up now**.
2. Create the folder `purchasing` in the shared folder.
3. Move every file that starts with `purchasing.sqlite` from the program folder into it. The program folder is `%LOCALAPPDATA%\Programs\Business Suite\Purchasing Manager`.
4. Do step 3 above, sign out and in, and start the app. Check that your latest orders are there.

From then on the records are in `purchasing\purchasing.sqlite` and the daily copies in `snapshots\purchasing`, both in the shared folder. The other apps move in the same way. Each one's guide names its files.

## Lines that production doesn't need

**Operations** asks about every order line without a production need, because one may have been forgotten. For office supplies, tools and the like, tick **Not for production** on the line, or **Not used in production** in the item's rules. For an order that already exists, open it and choose **Production use**.

## Disconnect

Remove the setting that ends in `_DATA_ROOT` for an app and it works alone again. To keep its records, move its files back into the program folder first. What it shared before stays in the folder for the others.

The exact format of every shared file is in [Shared files in detail](../reference/shared-files.md).
