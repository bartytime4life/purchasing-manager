# Shared files in detail

What Purchasing Manager writes for the other apps, what it reads from them and how it reacts when a file is wrong. To set the connection up, start with [Connect the suite](../help/connect-the-suite.md).

## What passes between the apps

No app opens another's database.

| App | What passes between them | Usual address |
| --- | --- | --- |
| [Sales](https://github.com/bartytime4life/Sales) | Sales shows the stock, requests and orders kept here. **Requisitions** names the sales order each production need is for. | http://127.0.0.1:4360 |
| [Production Demand Desk](https://github.com/bartytime4life/production-demand-desk) | The desk shares what production needs to buy. It can plan with the stock and orders kept here. | http://127.0.0.1:4387 |
| [Shipping & Receiving](https://github.com/bartytime4life/bartytime4life-Shipping---Receiving) | The dock sees orders to expect, and shares arrivals and goods sent back to vendors. | http://127.0.0.1:4340 |
| [Ledger](https://github.com/bartytime4life/Accounting) | Ledger enters bills from orders and receipts, and shares what is due and paid, and the budgets chosen there. | http://127.0.0.1:8766 |
| [Operations](https://github.com/bartytime4life/Operations) | Compares all the shared files and lists what disagrees. It changes nothing. | http://127.0.0.1:4350 |
| [Workflow](https://github.com/bartytime4life/Workflow) | Turns open requests, late orders and arrivals to post into tasks. The work itself is still done here. | http://127.0.0.1:4370 |

**Settings → Other apps** links to each one, and to the apps that exchange nothing with this one. It shows which are open on this PC and says whether its files could be read. A link works only while that app is running. [Every setting](../help/configuration.md#links-to-the-other-apps) shows how to use another address.

## Shared data folder

To keep Purchasing Manager's data beside Ledger's and the Production Demand Desk's, set PURCHASING_DATA_ROOT to one folder that all the apps use. The database then lives at `purchasing/purchasing.sqlite` inside it and the daily copies in `snapshots/purchasing`. PURCHASING_DB and PURCHASING_BACKUPS still win when set, and without PURCHASING_DATA_ROOT nothing changes.

The folder must be on the computer's own disk. The server refuses to start if it is inside a Dropbox, OneDrive or Google Drive folder, because syncing a live database can damage it. It also refuses to start empty when a database is still beside server.mjs: stop the server, run `npm run backup`, move purchasing.sqlite into the `purchasing` folder, then start again. An optional `site.json` in the folder names the site, currency and time zone, and the server refuses a `site.json` that breaks the shared rules. The full rules are in [data-root.md](../alignment/data-root.md).

## Shared files

With PURCHASING_DATA_ROOT set and a `site.json` in that folder, each saved change also publishes the changed records to `outbox/purchasing` for the other apps to read, in the format of [outbox.md](../alignment/outbox.md): suppliers, items, stock by bin, requests, orders and receipts. Files are only added, never changed, and `manifest.json` lists them with their checksums. The first start publishes everything already recorded. The app never reads this folder back as data, and demo workspaces publish nothing. An Admin can see the latest files, or why something was not shared, in **Settings**. A problem there never blocks a save, and the app retries every minute. Restart after editing `site.json`.

A few records need care when read elsewhere:

- Suppliers are matched by number, such as VEN-0001, never by name. Each supplier gets a number automatically.
- An order that is approved but not issued is shared as `pending_approval`, because the shared list has no separate word for it. Until it is issued, `approved` says whether the review is finished, and `approvals_required` how many approvals it needs. A request that needs two approvals also carries `approvers` and `approvals_required` while it waits.
- An item with differences in a stock count that waits for approval names the count in `counts_to_approve`. The stock figures stay as they were until someone approves it. A count of several items is named on each one that differs.
- Shared quantities are whole numbers and amounts are whole cents. An order or receipt with a quantity such as 2.5 is left out, or stays as last shared, and Settings lists it. Use a smaller unit to share it.
- Receipts from before undo was available have no line details and are left out. Receipts recorded before this version have no `received_by`.
- `mr` names the material requirement a line was [requested for](#requests-from-the-production-demand-desk), and is empty on other lines.
- Receipt lines give the bin as warehouse and bin together, such as `MAIN/GENERAL`.
- Delivery dates follow the computer's clock, so set it to the site's time zone.

The database keeps a copy of every published file, so a missing file is written again. If you restore an older database, restore `outbox/purchasing` from the same time. Otherwise the app finds files it does not know, stops sharing and says so in Settings, and overwrites nothing. To start sharing again from the restored records, stop the server and rename `outbox/purchasing`, then start it. The app writes a fresh set, and the other modules must import it from the beginning.

## Orders that are not for production

Operations asks about every order line that has no production requirement, because one may have been forgotten. Mark the lines production does not use:

- Tick **Not for production** on the line when you write the request or order. An order keeps the mark from its request.
- For an item production never uses, tick **Not used in production** under **Inventory → item → Edit rules**. New lines for it, including automatic requests, start with the mark.
- For an order that already exists, open it and choose **Production use**. This works after issue too, and does not affect its approval.

The mark is shared as `not_for_production` on the line and is left off the printed order. These choices appear once the shared data folder is set up.

## Requests from the Production Demand Desk

When the Production Demand Desk publishes to the same shared data folder, **Requisitions** lists what production needs to buy, with the sales order or forecast it is for, the date it is needed, the date to order by and how much is still to be requested. The app reads `outbox/desk` every 15 seconds and never writes to it.

1. Give each purchased item the same item ID in both apps. An item that is not in Inventory is listed, but cannot be requested until it is added.
2. In the desk, choose **Purchasing → Use Purchasing Manager**, so it subtracts the stock and issued orders kept here. Without it, the list warns that the figures leave out this app's stock.
3. Open a row and choose **Create requisition** to check it first, or **Request all**, which makes one request for each supplier and date. Quantities are rounded up to the item's order multiple. The usual approvals still apply.

The same need is not requested twice. Requests and orders awaiting approval or issue are subtracted from what is still to request, including automatic replenishment for the same item. An issued order counts here until the desk has planned with it. Rejecting or withdrawing a request puts the need back on the list.

If a file is missing or was altered, the list keeps the last figures it could trust and says why. Demo workspaces do not show it.

## Bills from Ledger

Vendor bills and payments are recorded only in Ledger, so nothing is entered twice. **Invoices** lists the bills Ledger has for this app's orders with the amount, due date and status, and each order shows its own bills. The app reads `outbox/ledger` every 15 seconds and never writes to it.

1. Give both apps the same PURCHASING_DATA_ROOT folder with a `site.json` in it.
2. In Ledger, choose **Settings → Purchasing Manager → Read orders**.
3. In Ledger, enter each bill from its order under **Bills → Orders**. Correct, pay or void it there too.

**Awaiting delivery** means Ledger is holding payment until the goods are received here. **On hold** means Ledger could not check the order. An order with a bill in Ledger can't be cancelled until the bill is voided there. Undoing a delivery that Ledger has already paid for shows the paid bills and asks you to confirm. It does not change the bill or the payment.

Invoices recorded here before bills moved to Ledger stay below that list. Finish each one either here or [in Ledger](#move-an-older-invoice-to-ledger). Here, they can still be corrected and marked paid. Each one records the items amount separately from shipping, tax and other charges. Such an invoice can be paid once the value of the items received covers it, after paid and earlier invoices on the same order. Shipping, tax and other charges are recorded but are not checked against the approved order, and spend reports leave them out. **Awaiting delivery** marks an invoice for goods that have not arrived. **On hold** means it claims more than the order allows. Orders without a bill in Ledger work as before.

If a file is missing or was altered, the list keeps the last bills it could trust and says why. Demo workspaces do not show bills from Ledger.

### Move an older invoice to Ledger

1. In Ledger, enter the bill from its order under **Bills → Orders**, with the same invoice number.
2. Within about 15 seconds the invoice shows **In Ledger** here. It can no longer be corrected, scheduled or paid in this app, so it can't be paid twice.

The two are matched by order and invoice number. Capitals don't matter. Nothing is copied, so compare the amounts. If the bill is voided in Ledger, the invoice opens here again. If an invoice was already marked paid here and its bill is still open in Ledger, **Invoices** warns you before you pay again.

## Budgets from Ledger

**Budgets** lists the budgets someone chose to share in Ledger, each with its account, period and amount. The app reads them from `outbox/ledger` every 15 seconds and never stores or changes them.

- They are separate from the [department budgets](money.md#department-budgets) kept here. They cover a whole account, so no request or order is checked against them.
- Ledger does not share what was spent, so the list does not show it.
- **Active** means today is inside the period, **Upcoming** that it has not started and **Ended** that it is over. A budget that Ledger removes or stops sharing leaves the list.
- Both apps number budgets as BUD-. The numbers are not related, so the list names the account instead.

If a file is missing or was altered, the list keeps the last budgets it could trust and says why. Demo workspaces do not show them.

## Arrivals from Shipping & Receiving

When Shipping & Receiving publishes to the same shared data folder, **Receiving** lists what reached the dock and has no receipt yet. The app reads `outbox/shipping` every 15 seconds and never writes to it.

1. Open the arrival. **Review receipts** means an existing receipt may already cover this delivery. Check the paperwork and any match in Shipping & Receiving. A match made there may be visible only there.
2. If the goods are already in the records, a Receiver or Admin can select the matching receipt and choose **Link receipt**, even on a fully received order. Purchasing shares the arrival number on a new revision of that receipt. Its original date, receiver and stock movements stay the same.
3. For new goods, choose **Receive a separate delivery** if a possible match was shown. Check the quantities, lots, serials and bins. The suggested quantity excludes damaged units. Confirm that this is a different delivery and choose **Record receipt** to add stock.

Purchasing suggests active, unlinked receipts on the same order dated on or after the arrival. The item and quantity kept must agree on each order line. For example, three wheels with one damaged can match a receipt for two. Lot numbers must agree and any serials kept must be among those that arrived. If the trace records cannot distinguish two lines for the same tracked SKU, check the order manually. Never receive goods again just to clear a row.

To correct a link added later, open the order, choose **Unlink** beside the receipt and enter a reason. This leaves the receipt and stock intact. Activity records the link and its removal. **Undo** reverses a delivery and removes stock. If the shared files fail validation, the last list remains visible and posting or linking from it pauses until the files are usable again.

An arrival can be posted once. Its number is shared on the receipt, so Shipping & Receiving marks it posted. Undoing the receipt puts the arrival back on the list. To correct an arrival, cancel it there and record it again. Deliveries can still be received without one.

If a file is missing or was altered, the list keeps the last arrivals it could trust and says why. Demo workspaces do not show it.

## Returns to vendors

Shipping & Receiving records goods that go back to a vendor. **Receiving → Vendor returns** lists each one that left. For an order in Purchasing, match the arrival to its receipt before deducting stock. If the goods were already recorded, use **Link receipt** to avoid receiving them twice. You can still enter zero for goods never stocked.

1. Open a row. Check the receipt, quantities and bins. Enter only the quantity that went into stock. If three wheels went back and two were damaged and never stocked, enter **1**. Enter **0** if none were stocked.
2. Press **Take out of stock**. For a linked arrival, Purchasing checks the order line, quantity remaining on the receipt, and any lot or serial numbers. If a shipment mixes stocked and unstocked serial numbers, correct only the stocked serials under **Inventory** and enter **0** for that line.

Each shipment is settled once. If Shipping cancels it, open the row again and choose **Put back in stock** to restore the same units, or **Already corrected** if you restored them by hand. An active stock deduction prevents undoing or unlinking that receipt. If Purchasing cannot verify the shipment files, the last list stays visible for review and stock changes for returns pause until the files are fixed.

The order keeps its received quantity, so order any replacement again. Record the vendor's credit on its bill in Ledger.

## Central Storage Backup

After the server starts listening, it asks Windows Task Scheduler to run the **Central Storage Backup** task. The local server requests one backup even when team HTTPS access is enabled.

Windows setup includes an offline copy of [Central Storage Backup](https://github.com/bartytime4life/Business-Central-storage-Backup). Run **Install.cmd** to set up backups. Windows setup reuses Node.js 24+ with SQLite and Python 3.13+ with Tk and SQLite. On x64 and ARM64, setup downloads missing runtimes from Nodejs.org and Python.org, verifies their checksums and installs private copies for this account. Downloads require internet access. Existing installations and the system PATH stay unchanged. To run npm without a system installation, use **powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Ensure-Node.ps1 npm --version** and replace **--version** with your npm arguments. Direct npm installs also run setup. The first app installs the backup panel in a sibling folder and registers the daily 9 AM task for the signed-in account. Subsequent installs reuse it. Existing schedules and cloud settings are preserved. Open **Launch.cmd** in the backup folder to check the last archive. If setup fails, correct the reported issue and rerun Install.cmd. Set `CENTRAL_BACKUP_ON_START=0` to skip automatic setup and backup requests during testing.
