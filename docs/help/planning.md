# Demand and capacity

If you make things, start from what you will build. The app works out which materials that needs, when to order them and whether your team has the hours.

You can skip all of this if you only buy and sell. Reorder points under [Stock](inventory.md#reorder-automatically) are enough for that.

## Demand Desk

**Demand Desk** lists every material the plan will run short of, with the week it is needed, the day to order by and how many to buy.

1. Choose **Open Demand Desk**. The planner opens in the same browser.
2. Load a plan. It holds your products, the parts in each one, the weekly forecast and the orders you have promised. The planner reads it from a file, and **Load demo** shows a complete example.
3. Back in Purchasing Manager, open a row and choose **Create requisition**. The usual approval follows.

Leave deliveries that you ordered here out of the plan file. The app adds them by itself, so they would count twice.

**Update decision** records what the buyer chose instead: expedite, resequence, confirm what is inbound, plan an order or accept the risk. The planner shows the same decision.

Stock, deliveries and issued orders update the plan by themselves, so a row disappears once it is covered. **Export plan** saves a copy, and **Remove plan** takes it out without touching your items or orders.

> [!TIP]
> The separate [Production Demand Desk](connect-the-suite.md#production-demand-desk) app does more: it takes customer orders from Sales and sends each production need straight to **Requisitions**. Use that one if you run the whole suite. Once it shares its needs, no new plan can be loaded here.

## Demand intelligence

A forecast is a guess. **Demand intelligence** compares it with what really happened and suggests a better one.

![Demand intelligence with the proposed build for each week against the original plan](../images/demand-intelligence.png)

1. Choose **Import weekly actuals** and load what was really asked for each week, in a CSV file with the columns `Product`, `Week` and `Actual`. Give each week by its Monday, and enter 0 for a week without demand. A missing week breaks the series, and each product needs at least 12 weeks in a row.
2. The app tries four methods on your own history, keeps the one that was least wrong and shows you by how much.
3. Add what the numbers can't know, such as a promotion or a lost customer, with **Demand signal**.
4. Look at the suggested purchases, then choose **Submit supply plan**.
5. Someone else reviews it and publishes it. Only then does it change what the app plans to buy.

**Planning policy** sets how much weight the history gets against your own plan (70% to begin with), and how careful the safety stock should be.

**Restore original** goes back to your own plan at any time. Orders that were already placed stay as they are.

> [!NOTE]
> This is statistics, not AI. Everything is calculated on your computer, nothing is sent out, and every step can be checked. [How the model works](../reference/planning-and-risk.md#demand-intelligence).

## Check that it can be built

**Production capacity**, on the same page, compares the plan with the hours you have.

![Production capacity shows each work center's hours used and free, week by week](../images/capacity.png)

1. Choose **Add work center** for each step that can hold you up, such as welding or assembly.
2. Enter the minutes each product takes there, and the minutes available each week. Take off planned downtime and add the overtime you allow.
3. The app moves flexible work into earlier weeks with free time. Promised orders keep their week.
4. Weeks that still don't fit are marked. Add hours, move the promise or build less.

The result is part of the supply plan, so it goes through the same review.
