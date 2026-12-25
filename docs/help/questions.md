# Common questions

## About the app

### What does it cost?

The app has no subscription, license key or charge per person built in, and it runs on a PC you already have. The price and terms are between you and whoever supplies it to you.

### Do I need the internet?

For the first installation and for updates. The app itself works without it, and so do these guides.

### Where is my data?

On your own PC, in one file. [Where your records are](backups.md#where-your-records-are) shows the exact place, and [Security and privacy](security.md) lists everything that ever leaves the PC.

### How many people can use it at the same time?

It is built for one small team that shares one server. Everyone works in the same workspace and sees changes within about two seconds. It isn't meant for several companies in one installation, or for hundreds of users.

### Does it use AI?

No. The forecasts are statistics on your own history, and every figure can be traced back. Nothing is sent to an AI service.

### Can I try it without risk?

Yes. The [sample company](install.md#try-the-sample-company-first) opens beside the real app, never touches your records and forgets everything when you close it.

## About buying

### Does it send orders to suppliers?

No. You print an order or save it as a PDF and send it as you do today, or the supplier sees it in the [supplier portal](supplier-portal.md). It doesn't send email on its own.

### Can I use it alone?

Yes. Choose **Just me** when you set it up, and you can approve your own work. [Working on your own](approvals.md#working-on-your-own).

### Can I buy in another currency?

Yes. Enter the rate under **Invoices → Exchange rates** and choose the currency on the order. Reports and budgets stay in your own currency. The connected suite works in US dollars only for now.

### Where do shipping and tax go?

If the supplier quotes a price for shipping, add it to the order as a line of its own, so that it is approved with the rest. Tax and other charges come with the supplier's bill, which is recorded in [Ledger](connect-the-suite.md#ledger). To count freight or duty in the value of your stock, enter it when you [book in the delivery](receiving-and-quality.md#book-in-a-delivery).

### Can I change an order after it was issued?

No, because the supplier is already working from it. Close the rest of it with **Close short**, or cancel it and make a new one. [Put something right](requests-and-orders.md#put-something-right) has the steps.

### Why can't I delete anything?

So that the history stays complete. Orders are cancelled, requests withdrawn, receipts undone and accounts disabled. An item without any history can be removed.

## About stock and money

### Do I have to use the stock features?

No. Type anything you like on an order line and leave Inventory empty.

### Can it handle half quantities?

Order lines can have up to three decimals, such as 2.5 hours. Items in stock are counted in whole units, so choose a small enough unit.

### Is it an accounting program?

No. Bills, payments and your books belong in [Ledger](connect-the-suite.md#ledger) or in the accounting program you use. This app gives you orders, receipts and stock values for it.

### Can I get my data out?

Yes. Every list has **Export**, which makes a CSV file for Excel. An Admin can also choose **Settings → Export records** for everything at once. The records file is a standard SQLite database.

## About running it

### Does it work on a Mac?

The app does, with Node.js 24. The installer, automatic updates and Central Storage Backup are for Windows. Other devices only need a browser, whatever they are.

### Can I run it in the cloud?

It needs a computer that keeps its files, so simple web hosting such as GitHub Pages won't do. It can run on a server of your own. Follow [Use it from other devices](other-devices.md).

### I forgot the only Admin password. What now?

Use your [recovery code](people-and-access.md#forgotten-passwords), if you made one. Without it nobody can reset the password, not even the people who wrote the app. If you have a backup from before you changed the password, [go back to it](backups.md#go-back-to-an-earlier-day). Make a recovery code next time.

### Can it be removed again?

Completely. [Uninstall](uninstall.md) has the steps, and how to keep your records.
