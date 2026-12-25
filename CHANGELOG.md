# What changed

The newest changes come first. With the business suite installed, updates [arrive by themselves](docs/help/install.md#updates). The number after an entry leads to the full story with every line that changed.

## Not released yet

- An Admin can make a [recovery code](docs/help/people-and-access.md#forgotten-passwords) under **Settings** and use it to choose a new password after a lost one. Until now nobody could let the only Admin back in.

## December 24, 2026

- Workflow can tell the approver when an order still needs a second approval, tell the buyer when an approved order is ready to issue, and list stock counts that wait for approval. The [shared files](docs/reference/shared-files.md) now say so.
- An invoice recorded here before bills moved to Ledger can be finished there. Once its bill is entered in Ledger, it shows **In Ledger** and can't be paid here as well.
- When the Production Demand Desk plans for the site, the smaller planner in this app takes no new plan. One that is already loaded keeps working until you remove it.
- **Settings → Other apps** lists every app of B.A.R.T.A and shows which are open on this PC.
- **Budgets** also lists the account budgets that someone shares in Ledger, with their period and amount. They are shown for reference and don't limit orders.
- An older planner joined with `connect-desk.mjs` now needs [`DESK_ORIGIN`](docs/help/configuration.md#links-to-the-other-apps). Until now any page on port 3000 of this PC was trusted.
- Signing in takes the same time whether or not the name exists.
- On an iPad or iPhone, a date field no longer sticks out of its form.

## December 23, 2026

**For everyone**

- A [sample company](docs/help/install.md#try-the-sample-company-first) shows the whole app with a year of made-up records, seen through the eyes of nine people. It runs beside the real app and never touches it. [#28](https://github.com/bartytime4life/purchasing-manager/pull/28)
- **Overview**, **Reports** and other pages draw their figures as charts that can be read at a glance, with the mouse or with the keyboard. [#28](https://github.com/bartytime4life/purchasing-manager/pull/28)
- **Help** is part of the app: 30 guides that can be searched, one of them a button away on every page. They take in everything the earlier guides and the long reference file said, and the [wiki](https://github.com/bartytime4life/purchasing-manager/wiki) is made from them. [#29](https://github.com/bartytime4life/purchasing-manager/pull/29)
- More charts: open cases and deliveries on time for managers, how much of each contract is used, an item's stock week by week, where the stock value sits, when the bills are due and how much of an order has arrived. [#29](https://github.com/bartytime4life/purchasing-manager/pull/29)
- Text is easier to read. On the app's own pages it has the contrast that the accessibility guideline WCAG asks for at level AA. [#29](https://github.com/bartytime4life/purchasing-manager/pull/29)
- Opening the app while it already runs shows its page instead of an error. [#29](https://github.com/bartytime4life/purchasing-manager/pull/29)
- The first product tour, with an [interactive walkthrough](docs/Tour.html). [#27](https://github.com/bartytime4life/purchasing-manager/pull/27)
- Someone who works alone can finish every review: orders, counts, contracts, budgets, plans and supplier documents. [#25](https://github.com/bartytime4life/purchasing-manager/pull/25)
- With the suite installed, what you type into a form is kept if the browser closes, the computer restarts or the app updates itself.

**New areas** [#23](https://github.com/bartytime4life/purchasing-manager/pull/23)

- Buying: competitive quotes, contracts with a ceiling, department budgets and orders in other currencies.
- Suppliers: a portal of their own, scorecards, qualification with documents and expiry dates, audits and improvement plans.
- Goods: inspection on arrival, returns to vendors, corrective actions, and stock values by weighted average and FIFO.
- Planning: forecasts from real sales, production capacity, a control tower, an executive dashboard, a map of the supplier network, continuity plans and a digital twin.

**Working with the other apps**

- Books, bills and payments stay in Ledger. The general ledger, treasury and accounting connections are for practice in the demo workspace only. [#26](https://github.com/bartytime4life/purchasing-manager/pull/26)
- Links to Sales, Operations and Workflow, and the state of each app's files under **Settings**. [#22](https://github.com/bartytime4life/purchasing-manager/pull/22)
- Goods that the dock sends back to a vendor are taken out of stock once. [#19](https://github.com/bartytime4life/purchasing-manager/pull/19), [#21](https://github.com/bartytime4life/purchasing-manager/pull/21)
- A delivery that was already booked in can be joined to its arrival at the dock, so that stock never counts twice. [#20](https://github.com/bartytime4life/purchasing-manager/pull/20)
- A warning before you undo a delivery that Ledger has paid for. [#17](https://github.com/bartytime4life/purchasing-manager/pull/17)
- Vendor bills are read from Ledger, with their due dates and status. New bills are no longer entered here. [#15](https://github.com/bartytime4life/purchasing-manager/pull/15)
- Arrivals recorded in Shipping & Receiving are listed under **Receiving**. [#14](https://github.com/bartytime4life/purchasing-manager/pull/14)
- What production needs is listed under **Requisitions**, ready to turn into requests. [#13](https://github.com/bartytime4life/purchasing-manager/pull/13)

**Setting up**

- Suppliers and items can be loaded from a spreadsheet, with a preview before anything is saved. [#18](https://github.com/bartytime4life/purchasing-manager/pull/18)
- The setup fetches Node.js and Python by itself if they are missing, and installs Central Storage Backup.

## December 22, 2026

- **One shared folder** joins this app with the others. It publishes suppliers, items, stock, requests, orders and receipts there. [#10](https://github.com/bartytime4life/purchasing-manager/pull/10), [#11](https://github.com/bartytime4life/purchasing-manager/pull/11), [#12](https://github.com/bartytime4life/purchasing-manager/pull/12), [#16](https://github.com/bartytime4life/purchasing-manager/pull/16)
- **Daily copies** of all records, checked and kept for 14 days. **Settings** shows the latest one. [#7](https://github.com/bartytime4life/purchasing-manager/pull/7), [#9](https://github.com/bartytime4life/purchasing-manager/pull/9)
- **Working alone:** an Admin may approve their own work, and **Place order** does every step in one press. [#5](https://github.com/bartytime4life/purchasing-manager/pull/5), [#8](https://github.com/bartytime4life/purchasing-manager/pull/8)
- **Putting things right:** close an order short, reopen or withdraw a request and undo a receipt. [#1](https://github.com/bartytime4life/purchasing-manager/pull/1), [#4](https://github.com/bartytime4life/purchasing-manager/pull/4)
- A form keeps what you typed when someone else saves a change. [#3](https://github.com/bartytime4life/purchasing-manager/pull/3)
- Several invoices for one order, with shipping and tax. [#2](https://github.com/bartytime4life/purchasing-manager/pull/2)
- Fixes in stock, lot tracking and the Demand Desk. [#6](https://github.com/bartytime4life/purchasing-manager/pull/6)

## December 21, 2026

- The [first version](https://github.com/bartytime4life/purchasing-manager/commit/85fdd05): requests, orders, approvals and a shared workspace for a team, joined with the Demand Desk.
- Spending limits, warehouses and bins, lots and serial numbers, barcodes, stock counts and automatic reordering.

All commits are in the [history](https://github.com/bartytime4life/purchasing-manager/commits/main/).
