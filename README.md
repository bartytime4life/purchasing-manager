<p align="center">
  <a href="docs/help/tour.md"><img src="docs/media/cover.svg" width="100%" alt="Purchasing Manager. Know what’s approved, what’s on order and what actually arrived."></a>
</p>

<p align="center">
  <strong><a href="https://github.com/bartytime4life/Business-Central-storage-Backup/releases/latest/download/BusinessSuiteDemoKit.zip">⬇ Download the customer demo kit (ZIP)</a></strong><br>
  11 interactive demos, screenshots and printable briefs · Extract the ZIP and open <strong>Start here.html</strong> · No installation required
</p>

<p align="center">
  <a href="https://github.com/bartytime4life/purchasing-manager/actions/workflows/ci.yml"><img src="https://github.com/bartytime4life/purchasing-manager/actions/workflows/ci.yml/badge.svg?branch=main" alt="Automated checks on main"></a>
  <a href="docs/Tour.html"><img src="https://img.shields.io/badge/interactive_demo-offline-07685c" alt="Offline interactive sample"></a>
  <a href="docs/brief.pdf"><img src="https://img.shields.io/badge/customer_brief-PDF-225675" alt="Printable customer brief"></a>
</p>

<p align="center">
  <b><a href="#see-it-in-two-minutes">Try it in two minutes</a></b> &nbsp;·&nbsp;
  <b><a href="docs/help/tour.md">Tour</a></b> &nbsp;·&nbsp;
  <b><a href="docs/evaluate.md">Is it right for you?</a></b> &nbsp;·&nbsp;
  <b><a href="docs/help/install.md">Install</a></b> &nbsp;·&nbsp;
  <b><a href="docs/help/connect-the-suite.md">Connect the suite</a></b> &nbsp;·&nbsp;
  <b><a href="https://github.com/bartytime4life/purchasing-manager/wiki">Help</a></b> &nbsp;·&nbsp;
  <b><a href="docs/help/uninstall.md">Uninstall</a></b>
</p>

# Purchasing Manager

A truck delivers 24 of the 40 brackets you ordered. Production needs to know what it can build. The buyer needs to chase the other 16. Finance needs to know why the bill covers all 40.

**Purchasing Manager gives all of them the same order to look at,** from the first request to the paid bill. It runs on your own PC and opens in the browser, for one person or a small team.

<p><b><a href="docs/Tour.html">Try a partial delivery</a></b> · <a href="docs/brief.pdf">Printable brief (PDF)</a><br>
Move the receipt from 24 brackets to 40 and watch the outstanding amount change. Choose <b>Download raw file</b> on GitHub, then open the saved HTML in your browser. The sample works offline.</p>

<p align="center">
  <a href="docs/help/how-it-works.md"><picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/order.png">
    <img src="docs/images/one-purchase.gif" width="100%" alt="A short silent film of the app. A buyer orders 40 brackets, someone else approves the order, 24 of them arrive at the dock, and the order shows that 16 are still to come.">
  </picture></a>
  <br><sub>One purchase in the app. Every picture here shows Smoky Hill Cycles, an invented bike maker that comes with it.</sub>
</p>

## See it in two minutes

1. **[Download Purchasing Manager](https://github.com/bartytime4life/purchasing-manager/archive/refs/heads/main.zip).** Right-click the file, choose **Properties**, tick **Unblock** and choose **OK**. Then extract it.
2. **Double-click `Demo.cmd`.** On a Mac or on Linux, run `npm run demo` with [Node.js 24](https://nodejs.org/) instead.
3. **Choose one of nine people.** The buyer, the approver, the receiver at the dock and even a supplier each see their own part of the same year of purchasing.

Nothing you do there is kept, and it never touches real records. Close the black window and it is gone.

## One purchase, from the need to the paid bill

[![Six steps. A need turns into a request, someone approves it, the buyer orders 40 brackets, 24 of them arrive, and the bill for 40 waits until the rest is here](docs/images/purchase-flow.png)](docs/help/how-it-works.md)

- **Every step has a name and a time.** Who asked, who agreed, what was ordered and what came is all on the order.
- **Nobody approves their own order,** unless you work alone and allow it.
- **What is missing stays on the list** until it arrives or you close the order short.

[How a purchase moves](docs/help/how-it-works.md) explains it in five minutes.

## What each team can decide

| Question | Where to look | What to do next |
| --- | --- | --- |
| Do we need to order more? | [Inventory](docs/help/inventory.md) | Compare what is on the shelf and on its way with the reorder point. |
| May we spend this? | [Approvals](docs/help/approvals.md) and [Budgets](docs/help/budgets-and-reports.md) | See what is left in the budget, then approve or send it back. |
| Which offer is best? | [Sourcing](docs/help/sourcing-and-contracts.md) | Compare price, freight, lead time and record side by side. |
| Can production use this delivery? | [Receiving and Quality](docs/help/receiving-and-quality.md) | Book in what came and release what passed inspection. |
| Which supplier needs a call? | [Control tower](docs/help/risk.md) and [Scorecards](docs/help/suppliers.md) | Put a name on the problem and write down the answer. |
| Why is this bill still waiting? | [Invoices](docs/help/requests-and-orders.md#bills) | Compare what arrived with what was billed. |

## A closer look

[![The overview on a computer and an order on a phone, with spend, open orders, approvals and late deliveries](docs/images/hero.png)](docs/help/tour.md)

<table>
<tr>
<td width="50%" valign="top"><a href="docs/help/risk.md"><img src="docs/images/control-tower.png" alt="The control tower with the exceptions of the last days and a queue sorted by urgency"></a><br><b>See trouble while there is still time.</b> Late, short or failed goods come as one list, each with an owner and a date.</td>
<td width="50%" valign="top"><a href="docs/help/risk.md"><img src="docs/images/executive.png" alt="The executive dashboard with value at risk, open cases by day and deliveries on time"></a><br><b>Show the month on one page.</b> Money at risk, deliveries on time and the suppliers behind them.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/help/inventory.md"><img src="docs/images/item.png" alt="An item with its stock and open orders against the reorder point, and what was on hand each week"></a><br><b>Know where an item stands.</b> What you have, what is on its way and when to buy more.</td>
<td width="50%" valign="top"><a href="docs/help/sourcing-and-contracts.md"><img src="docs/images/bids.png" alt="Three bids side by side with goods, freight, total, lead time, on-time record and risk"></a><br><b>Compare offers fairly.</b> The cheapest price is not always the cheapest delivery.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/help/budgets-and-reports.md"><img src="docs/images/budgets.png" alt="Budgets with what is reserved, ordered, paid and still available"></a><br><b>Stop an overrun before it is ordered.</b> A budget counts what is reserved, not only what is paid.</td>
<td width="50%" valign="top"><a href="docs/help/receiving-and-quality.md"><img src="docs/images/receiving.png" alt="Receiving with deliveries from the dock, goods going back to vendors and open orders"></a><br><b>Book in what really came.</b> Parts of a delivery, damaged goods and returns included.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/help/inventory.md"><img src="docs/images/inventory.png" alt="The stock of every item against its reorder point and target"></a><br><b>Reorder before you run out.</b> The app can write the request, and a person still approves it.</td>
<td width="50%" valign="top"><a href="docs/help/supplier-portal.md"><img src="docs/images/supplier-portal.png" alt="The supplier portal with one supplier's open orders and what needs an answer"></a><br><b>Let suppliers answer themselves.</b> Each one sees its own orders, and nothing else.</td>
</tr>
</table>

There is more: [production planning and capacity](docs/help/planning.md), [lots, serial numbers and barcodes](docs/help/inventory.md#lots-serial-numbers-and-barcodes), [a map of the supplier network and a digital twin](docs/help/risk.md) and [stock values](docs/help/inventory.md#what-the-stock-is-worth). [Take the tour of every screen](docs/help/tour.md).

## Install it

[![What goes where. The program, your records and the backups are kept apart, and updates only touch the program](docs/images/install-map.png)](docs/help/install.md)

| You want to | Do this | Time |
| --- | --- | --- |
| Run the whole business suite | [Download the setup script](https://github.com/bartytime4life/Business-Central-storage-Backup/releases/latest/download/BusinessSuiteSetup.ps1) and [follow the steps](docs/help/install.md#install-the-whole-suite) | 15 minutes |
| Run only Purchasing Manager | [Install just this app](docs/help/install.md#install-just-this-app) | 10 minutes |
| Let the team in from their own computers and phones | [Open it to other devices](docs/help/other-devices.md) | An hour, with someone technical |
| Start with your own suppliers and items | [Load them from a spreadsheet](docs/help/getting-started.md#3-bring-in-your-lists) | 10 minutes |
| Take it off again | [Uninstall](docs/help/uninstall.md), and keep your records | 10 minutes |

It needs Windows 10 or 11 and no administrator rights. After the first installation it works without the internet. On a Mac or on Linux, the app runs [without the installer](docs/help/install.md#on-a-mac-or-on-linux).

## Works alone, or with the whole suite

[![The suite. Five apps pass an order along through one shared folder, Operations checks it, Workflow turns it into tasks and Central Storage Backup looks after all of them](docs/images/suite-map.png)](docs/help/connect-the-suite.md)

On its own, Purchasing Manager covers everything up to the goods on the shelf. Together with its sister apps, a customer's order turns into parts to buy, a delivery and a paid bill, without anyone typing it twice. They share one folder on your PC, and no app can change another one's records.

[Sales](https://github.com/bartytime4life/Sales) takes the customer's order. [Production Demand Desk](https://github.com/bartytime4life/production-demand-desk) works out the parts. [Shipping & Receiving](https://github.com/bartytime4life/bartytime4life-Shipping---Receiving) watches the dock. [Ledger](https://github.com/bartytime4life/Accounting) pays the bill. [Operations](https://github.com/bartytime4life/Operations) finds what doesn't agree, [Workflow](https://github.com/bartytime4life/Workflow) turns it all into a to-do list, and [Central Storage Backup](https://github.com/bartytime4life/Business-Central-storage-Backup) installs, updates and copies everything.

**[Connect the suite](docs/help/connect-the-suite.md)** takes about half an hour.

## Your records stay yours

- **On your own disk.** One file on your PC holds everything. There is no cloud account, and no record leaves it unless you set that up.
- **Copied every day.** Each copy is checked, and the last 14 days are kept.
- **Easy to take along.** Every list can be saved as a spreadsheet, and the file itself is a standard SQLite database that other tools can open.
- **Open to read.** All of the code is here, and GitHub tests every change.
- **No meter running.** No subscription, license key or charge per person is built in. The price and terms are between you and whoever supplies it to you.

[Security and privacy](docs/help/security.md) says what is protected, and what is not.

## Find your way

| Decide | Set up | Work | Look after it |
| --- | --- | --- | --- |
| [Is it right for you?](docs/evaluate.md) | [Install and update](docs/help/install.md) | [Requests and orders](docs/help/requests-and-orders.md) | [Backups and restoring](docs/help/backups.md) |
| [A tour of every screen](docs/help/tour.md) | [Getting started](docs/help/getting-started.md) | [Receiving and quality](docs/help/receiving-and-quality.md) | [When something goes wrong](docs/help/troubleshooting.md) |
| [Common questions](docs/help/questions.md) | [People and access](docs/help/people-and-access.md) | [Stock, counts and value](docs/help/inventory.md) | [Uninstall](docs/help/uninstall.md) |
| [What changed](CHANGELOG.md) | [Connect the suite](docs/help/connect-the-suite.md) | [All guides](docs/README.md) | [Report a security problem](SECURITY.md) |

The same guides are inside the app. The question mark at the top of each page opens the one that explains it, also without the internet.

**For developers:** Node.js 24, no packages at run time and no build step. Start with [how it is built](docs/architecture.md), then [how to work on it](CONTRIBUTING.md). The apps agree on [one shared contract](docs/alignment/README.md).

---

**Planning a pilot?** Bring one example order, one delivery that went wrong and the names of the teams involved. [Talk to Barta AI Solutions LLC](https://bartaaisolutions.com/#contact) about fitting it to your site. Use made-up data for a first conversation.


[Ask Qwen locally with Ollama](QWEN.md)
