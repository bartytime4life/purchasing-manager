# Getting started

This guide takes you from a fresh install to your first order. Everything is saved as you go, so you can stop after any step and carry on later.

> [!TIP]
> Only having a look? Open the [sample company](install.md#try-the-sample-company-first) instead. It is a made-up bike maker with a year of purchasing behind it, and nothing you do there is kept.

## 1. Create the workspace

The first time the app opens, it asks who you are and how you want to start.

![The first screen asks for your name, the company, who will use the app, the starting data and a login](../images/first-run.png)

| It asks | What to answer |
| --- | --- |
| Your name | The name others see on requests, orders and approvals. |
| Company | The name printed on your orders. |
| Who will use this? | **A team** if someone else will approve your work. **Just me** if you run purchasing on your own, so that you can approve it yourself. |
| Starting data | **Empty workspace** for real work. **Demo workspace** is filled with practice records. **Import this browser's records** is only for people who used the first version, which kept its records in the browser. |
| Login and password | The password needs at least 12 characters. A short sentence is easy to remember and hard to guess. |

You are now the first Admin.

> [!IMPORTANT]
> Keep this password somewhere safe. Only an Admin can give someone a new password. Make a [recovery code](people-and-access.md#forgotten-passwords) under **Settings** now, or nobody can let you back in if you are the only Admin and forget yours.

## 2. Set the company and currency

An empty workspace opens with a short **Get started** list. You can work through it in order, or go straight to your first order.

![An empty workspace with the three steps to set it up](../images/get-started.png)

Choose **Set company and currency**, then **Edit workspace**. Pick one of 15 currencies before you enter any prices. Amounts are never converted when you change it, and it locks once it would relabel prices you have already recorded.

## 3. Bring in your lists

You can type suppliers and items in one at a time, or load them from a spreadsheet.

1. Choose **Import suppliers**, then **Download template**. It opens in Excel, Google Sheets and similar programs.
2. Replace the example row with your own suppliers. Only **Name** is required. Leave the other columns blank or take them out.
3. Save the file as **CSV UTF-8**, then choose it in the app.
4. Check what the app found. It shows how many rows it will add, how many are already there and which ones need fixing. **Nothing is saved until you press Import.**
5. Do the same with **Import inventory**. Items need an **SKU** (your own item code), a **Name** and a **Supplier**.

![The import window shows what a file will add and which rows need fixing](../images/import.png)

A file can hold up to 2,000 rows. Records that are already in the app are never changed, so loading the same file twice does no harm. Imported items start with automatic reordering off, so nothing is requested until you say so.

## 4. Add the people

Skip this if you work alone. Otherwise choose **Settings → Add member** for each person and pick a [role](people-and-access.md#the-ten-roles). They sign in with the login and first password you give them, and can change the password themselves.

If they work on other computers, follow [Use it from other devices](other-devices.md) first.

## 5. Decide who approves

**Settings → Edit rules** holds three choices:

- **Who approves submissions.** Another person, or Admins themselves.
- **Second approval** from a certain amount upwards.
- **Maximum per purchase order.**

The usual setup is one independent approval and no limits. [Approvals and limits](approvals.md) explains each one.

## 6. Place your first order

1. Open **Purchase orders** and choose **New purchase order**.
2. Pick the supplier and the date you need it, then add a line for each item. Choose an inventory item to fill in its name, unit and price, or type anything you like for a service.
3. Choose **Save draft**, then **Submit for approval**. If you approve your own work, **Place order** does all of it in one press.
4. Once it is approved, send it to the supplier. The printer button makes a copy to print or save as a PDF. Then choose **Mark issued**.
5. When the goods arrive, open the order and choose **Receive items**.

The app does not email orders for you. You send them the way you do today, or your supplier sees them in the [supplier portal](supplier-portal.md).

## 7. Check it before you rely on it

Ten minutes now can save a bad day later. Use a small order that you really need, because test records can't be deleted. Or practise in the [sample company](install.md#try-the-sample-company-first).

1. **Your records stay.** Close the black window, start the app again and sign in. You should see the same company and orders. If it asks you to set up a workspace, stop there and [find out where your records are](backups.md#where-your-records-are).
2. **Approval works as you want it.** In a team, submit an order and try to approve it yourself. The app must refuse, and a colleague must be able to approve it.
3. **Part of a delivery is clear to everyone.** Receive only some of the units. Look at the order, at **Receiving** and at **Inventory**, and check that all three make sense to you.
4. **There is a copy.** Under **Settings**, the last copy should be from today. Put one [on another disk](backups.md#keep-a-copy-somewhere-else) as well.
5. **The other apps agree.** With the suite, [follow one order through all of them](connect-the-suite.md#follow-one-test-order).

## What a normal day looks like

| If you are | Start with |
| --- | --- |
| Running purchasing | **Overview** for what needs attention, then **Receiving** filtered to **Overdue**. |
| Approving | **Approvals**. The number in the sidebar is what is waiting. |
| Asking for goods | **Requisitions → New requisition**. |
| Receiving | **Receiving**, which lists every open order and what the dock has already unloaded. |
| Planning | **Demand intelligence** once a week, after the week's sales are in. |
| Finance | **Budgets**, and **Invoices** for the bills Ledger holds. |

Press <kbd>Ctrl</kbd> <kbd>K</kbd> anywhere to search orders, suppliers, items and these guides. The question mark at the top opens the guide for the page you are on.
