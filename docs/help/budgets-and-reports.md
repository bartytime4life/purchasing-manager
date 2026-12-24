# Budgets and reports

Stop overspending before the order goes out, and see where the money went.

## Budgets

A budget gives a department one ceiling for a period, and each of its cost centers a limit within it.

![A budget with what is reserved, ordered, paid and still available](../images/budgets.png)

1. Someone with the Finance role chooses **New cost center** for each group that spends money. You can name the logins that may charge it.
2. **New budget** sets the period, the department's ceiling and the limit for each center.
3. A different Approver or Admin approves it.
4. From then on people pick a cost center on each request and order. One that would go over its limit is refused, with the reason.

| Figure | What it counts |
| --- | --- |
| Reserved | Requests and orders that are not placed yet. |
| Committed | Orders that are placed. They stay here when Ledger pays the bill, because the money is spent either way. |
| Paid | Orders whose invoice was recorded and paid in this app, before bills moved to Ledger. |
| Available | What is left. |

The delivery date decides which period an order belongs to. Rejecting, withdrawing or cancelling gives the money back.

**Budget controls** decides whether a cost center is **Optional** or **Required** on new purchases. Start with optional, look through **Unfunded documents**, then switch.

**Financial forecast** adds what your production plan will still need to what is already ordered, month by month. It shows the gap while you can still do something about it.

### Budgets from Ledger

Ledger keeps budgets of its own, each for one account in the books, such as Inventory. When someone there shares one, **Budgets in Ledger** lists it on this page with its period and amount.

These are here to look at. They don't limit orders, and only the department budgets above can do that. How much of one is used is shown in Ledger, because this app doesn't see everything posted to an account.

To share one, open it in Ledger under **Budgets** and tick **Share with Production Demand Desk and the other apps**. Both apps need to be [connected](connect-the-suite.md#ledger) first.

## Reports

**Reports** shows what you ordered in the last 7, 30, 90 or 365 days, compared with the period before.

![Spend by month, supplier, category and project](../images/reports.png)

- **Committed spend** counts orders from the day they were issued. Drafts and cancelled orders are left out.
- Three tables break it down by supplier, category and project.
- **Export** saves any table as a CSV file for Excel or Google Sheets. So does the **Export** button above every other list.

## Figures for the accountant

Purchasing Manager is not an accounting program. Bills, payments and your books belong in [Ledger](connect-the-suite.md#ledger), which reads the orders and deliveries from here. What this app can give your accountant:

- The value of your stock, with its history: **Valuation → Export cost ledger**.
- Differences from stock counts: **Counts → Export variances**.
- Orders, receipts and deliveries: **Export** on each list.
