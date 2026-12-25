# Every setting

Most people only need the settings inside the app. The ones on the computer are for connecting other apps and other devices.

## In the app

![Settings, with the company, the backups, the approval rules and the other apps](../images/settings.png)

| Setting | Where | Who |
| --- | --- | --- |
| Company name and currency | **Settings → Edit workspace** | Admin |
| Who approves, second approval, largest order | **Settings → Edit rules** | Admin |
| Accounts and roles | **Settings → Add member** | Admin |
| Your own password | **Settings → Change password** | Everyone |
| A copy of the purchasing data to read elsewhere | **Settings → Export records** | Admin |
| Whether purchases need a cost center | **Budgets → Budget controls** | Admin |
| Cost centers and which item is charged where | **Budgets → Cost centers** | Finance |
| Whether every supplier must be qualified | **Suppliers → Qualification → Qualification policy** | Admin |
| Reordering, tracking, inspection and barcode of an item | **Inventory → item → Edit rules** | Buyer, Planner |
| Sites and bins | **Warehouses** | Planner |
| How much the forecast trusts your history | **Demand intelligence → Planning policy** | Planner |
| Hours of each work center | **Demand intelligence → Add work center** | Planner |
| Who handles which problem, and by when | **Control tower → Response rules** | Admin |
| Places to watch for news | **Suppliers → Continuity → Risk intelligence** | Admin |
| Rates for orders in another currency | **Invoices → Exchange rates** | Finance |

An Admin can also do everything in this list.

## On the computer

These are Windows environment variables. Set them for your account:

1. Search the Start menu for **Edit environment variables for your account**.
2. Under **User variables**, choose **New** and enter the name and value from the tables below.
3. Sign out of Windows and back in, then start the app.

Or in PowerShell, with the name and value you need:

```powershell
[Environment]::SetEnvironmentVariable("PURCHASING_BACKUPS", "E:\Purchasing copies", "User")
```

To go back to the default, delete the variable the same way. On a Mac or on Linux, set them for the account that runs the app.

### Records and copies

| Name | What it does | Without it |
| --- | --- | --- |
| `PURCHASING_DATA_ROOT` | The folder that all apps of the suite share. See [Connect the suite](connect-the-suite.md). | Records stay in the program folder. |
| `PURCHASING_DB` | A full path for the records file, if you want it somewhere else. It takes priority over the shared folder. | `purchasing.sqlite` in the program folder, or in the shared folder. |
| `PURCHASING_BACKUPS` | A folder for the daily copies, for example on a second drive. Several computers can use the same one. | A `backups` folder beside the records. |
| `CENTRAL_BACKUP_ON_START` | Set it to `0` to stop the app from setting up and starting Central Storage Backup. | A backup starts with the app. |

Keep the records on a disk in the PC itself, never on a network drive or in a synchronized folder.

### Address and other devices

Other apps of the suite read some of these names too. Set them in a [start file](other-devices.md#way-1-let-the-app-do-it) for this app, not for your whole Windows account.

| Name | What it does | Without it |
| --- | --- | --- |
| `PORT` | The number at the end of the address on this PC. | `4320` |
| `PUBLIC_ORIGIN` | The exact `https://` address other devices use, without a slash at the end. | Only this PC can open the app. |
| `TEAM_IP` | This PC's own address in your network. | |
| `TLS_CERT`, `TLS_KEY` | The certificate and its private key. | |

[Use it from other devices](other-devices.md) explains how they work together.

### Links to the other apps

**Settings → Other apps** links to each app at its usual address. If yours is different, set `PURCHASING_SALES_URL`, `PURCHASING_DESK_URL`, `PURCHASING_SHIPPING_URL`, `PURCHASING_LEDGER_URL`, `PURCHASING_OPERATIONS_URL`, `PURCHASING_WORKFLOW_URL`, `PURCHASING_MAINTENANCE_URL`, `PURCHASING_SAFETY_URL`, `PURCHASING_TRAINING_URL`, `PURCHASING_PAYROLL_URL`, `PURCHASING_PORTAL_URL`, `PURCHASING_SUPPORT_URL` or `PURCHASING_MAINSPRING_URL`, without a slash at the end. Once `PUBLIC_ORIGIN` is set, only addresses that you give here are linked, because the usual ones would not open on another device.

If you [connected an older planner](../reference/planning-and-risk.md) with `connect-desk.mjs`, set `DESK_ORIGIN` to its exact address, such as `http://127.0.0.1:3000`. Without it, no other address can use this app's planning data.

### Messages to suppliers

| Name | What it does |
| --- | --- |
| `SUPPLIER_WEBHOOK_URL` | An `https://` address of a service that passes portal messages on, for example as email. |
| `SUPPLIER_WEBHOOK_TOKEN` | The secret that proves that the message comes from you. |

Both are needed. Without them, suppliers see messages when they sign in to the portal. The format is in [Buying in detail](../reference/buying.md#communications).

### Outside information

Nothing is fetched until an Admin adds a place to watch.

| Name | What it does |
| --- | --- |
| `NEWS_API_KEY` | Uses NewsAPI for the news in place of the free GDELT service. |
| `OPEN_METEO_API_KEY` | Adds the weather forecast, with your own Open-Meteo plan. |
| `RISK_WEATHER_MODE` | Set it to `noncommercial` to try the weather without a plan. Open-Meteo allows this only for noncommercial use. |

### The sample company

| Name | What it does | Without it |
| --- | --- | --- |
| `DEMO_PORT` | The number at the end of the sample's address. | `4321` |

### Accounting connections, for practice only

Names that start with `ACCOUNTING_`, `QBO_` or `XERO_` belong to connectors that work only in the demo workspace. Real books are kept in Ledger. [Budgets and money in detail](../reference/money.md#accounting-destinations) lists them.
