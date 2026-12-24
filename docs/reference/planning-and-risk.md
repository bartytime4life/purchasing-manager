# Planning and risk in detail

How the forecast, the schedule, the scores and the simulations are calculated, and what they can't tell you. For the everyday steps, start with [Demand and capacity](../help/planning.md) and [Risk and recovery](../help/risk.md).

## Demand intelligence

Load a shared production plan, then open **Demand intelligence** in Purchasing Manager or expand the same section in Production Demand Desk. Both apps use the same server. Training runs locally on the server and needs no cloud AI account. The preview recalculates from shared records. It excludes what-if sliders.

1. A Planner or Admin imports completed weekly product demand in either app. Use CSV with the header `Product,Week,Actual`, plan product IDs, Monday dates in YYYY-MM-DD format and whole units from 0 to 1,000,000. Record actual demand including unfilled demand where known. A zero explicitly means none. Missing weeks break the series. Each file accepts up to 10,000 rows and 500,000 characters. Correct a value by reimporting its product and week. Duplicate keys within one upload are rejected. Export **Actuals CSV** to inspect the retained history of up to 156 weeks per product. Keep product IDs consistent across plans.
2. Select a product to inspect its weekly proposal and model errors. **Demand signal** adds a documented adjustment for a specific open week, such as a promotion or cancellation. Replacing the entry updates that week. Enter zero to clear it. Orders always set the minimum production quantity. Signal-only proposals work without training history.
3. **Planning policy** sets the model weight (default 70%) and safety buffer percentile (default 95). Review purchasing recommendations by material, including proposed lots, release dates, eligible inventory, expiring stock, holds and any mapped independent alternate. Download **Export supply plan** for weekly requirements. Check availability, price and terms before committing. Budget checks are per recommendation. Funding is checked again against actual commitments when requests are created.
4. Choose **Submit supply plan** in either app. A different Approver or Admin opens the pending run in Purchasing Manager and chooses **Review supply plan**. Publication checks the proposal against current inputs. If it changed, submit a new run. A new submission supersedes the previous pending run.
5. Publishing applies forecasts and buffers to shared planning, including the digital twin and control tower. Existing stock policies and the original input plan are preserved. Enabled replenishment rules can submit requisitions subject to existing controls. Purchase orders still require normal processing. **Restore original** removes the published overlay and recalculates replenishment. Existing purchasing documents remain. Loading a replacement base plan also retires the overlay, clears plan-specific signals and supersedes pending submissions.

**How the model works.** The engine uses the latest 12–104 consecutive completed weeks. A gap of over eight weeks before the forecast horizon falls back to the plan. For each product it compares regularized lag regression, a four-week moving average, a four-week cycle and last-week demand. It scores up to 16 rolling one-week predictions by mean absolute error (MAE), fitting each prediction on earlier weeks. The recent two-week average versus the previous six gives a capped ±35% demand signal. Half that change applies to the next week and decays by half per week. The proposal blends the result with the original forecast. Completed buckets retain their live forecasts.

The bill of materials converts aligned product errors to material errors. Safety stock uses the selected empirical percentile of cumulative errors over lead time, with at least one week of exposure and four aligned windows. Sparse data retains the inventory floor. This estimate cannot guarantee a service level. The plan nets eligible supply against demand and rounds lots to purchase multiples. Risk warnings flag exposed receipts separately. Open a published run after importing actuals to compare original and published MAE, bias and weighted absolute percentage error. Only weeks beginning on or after publication count. The latest 20 runs and the live publication are retained.

To practise the import, load the demo plan and the [invented weekly actuals](../../demo-weekly-demand.csv). They cover completed weeks through December 20, 2026, so use current dates for a plan that starts later. The [sample company](../help/install.md#try-the-sample-company-first) comes with its own history.

### Weekly production capacity

Open **Demand intelligence → Production capacity** after loading a plan. A Planner or Admin can configure up to 40 work centers. Capacity is optional. Products without a routing remain unconstrained and appear in the preview when other products are routed.

1. **Add work center** and give it a unique name. Enter whole minutes per unit for each product using the center. Zero skips that step. A product can require several centers in the same week.
2. Set regular minutes, planned downtime and allowed overtime for each week. **Copy first week to all** fills a recurring calendar. Adjust individual weeks afterwards. Available minutes equal regular time less downtime plus overtime. Select a center to revise or remove it from the preview.
3. Inspect loads and scheduled units. The scheduler preserves firm units in their due weeks. It moves flexible demand to earlier open weeks only when every required center can accept the build. It tries nearby regular slots before earlier overtime slots. For shared resources it compares up to four distinct product sequences, minimizing excess minutes, then overtime minutes, then units multiplied by weeks advanced. This heuristic can miss a feasible schedule. It assumes same-week processing, fixed per-unit times and no changeover or storage constraints.
4. Resolve reported overloads before submitting. If firm work alone exceeds capacity, check shifts and delivery commitments. Check the material changes table for earlier purchase lots and release dates. Capacity feasibility alone does not guarantee parts will arrive on time. Use **Export capacity** and **Export changes** for CSV reports.
5. Submit the plan for independent approval. A capacity-only proposal can use the base forecast without historical demand. Publication applies the scheduled builds to material planning and existing replenishment rules. Demand Desk shows proposed and published work-center loads and quantities separately. Revising a center leaves the approved schedule in place until publication. Reviewers must request a fresh proposal if inputs changed.

The forecast remains separate from production timing. What-if increases add incremental demand in the affected week and can exceed approved capacity. Completed weeks stay fixed when replanning. Prior advances into closed weeks count as scheduled supply against remaining flexible demand. Verify actual production before relying on that assumption. **Restore original** removes the published overlay but retains draft capacity settings. Replacing the base plan clears its work centers. The portable scheduled-plan JSON uses the approved build quantities as its forecast for offline compatibility.

## The bundled Demand Desk

Open Demand Desk from the sidebar. It works on the shared server and signs you in with the same account.

- An Admin or Planner loads a base plan or demo. The first import initializes stock and rules for new SKUs. Later imports reuse live balances and rules by material ID, even across plan changes. Reserve each SKU for the same material. Exclude purchasing-managed receipts from the base plan.
- **Demand Desk → Remove plan** in Purchasing Manager takes the plan and its demand out of the workspace. Inventory items, requests and orders stay. Use it with **Remove item** to clear the demo.
- The clients check for updates about every 1.3 seconds while active. Decisions are shared in both directions by material ID, supplier and need week. A CSV import is available for offline records. Live demand takes precedence.
- Issued SKU lines add remaining supply to their expected week. Cancellation removes it. Partial and full deliveries move received units into stock. Live inventory shows outstanding document references and suggested quantities alongside the production outlook.
- Review excluded orders outside the plan horizon or beyond planning limits. Review revised demand against any existing requests. Use an original base plan for imports to avoid double counting.

To connect a separate older copy of the planner to this server, stop it and run `node connect-desk.mjs "path-to-the-planner"` from this folder. It installs two client scripts and updates that copy's page and static server. Set `DESK_ORIGIN` for this server to the planner's exact address, such as `http://127.0.0.1:3000`, then restart both. Edits made there before connecting do not merge automatically. The full [Production Demand Desk](../help/connect-the-suite.md#production-demand-desk) app does not need this, because it shares files instead.

## Continuity

Open **Continuity** from Demand, Inventory, Suppliers or Scorecards. Select a material to see its primary source, forecast minimum, delayed or declined orders, disruptions and recovery options. The production plan supplies the primary name when available. Otherwise the inventory supplier is used. Export the exposure list to CSV for review.

### Control tower

Open **Control tower** in Purchasing Manager or expand **Control tower** in Production Demand Desk. Both read the shared workspace roughly every 1.3 seconds. New revisions refresh the dashboard. Purchasing Manager defers refresh during an open dialog and rejects stale saves. Watch the connection indicator if either server is unavailable. News, weather and other external integrations still follow their own refresh schedules.

The server checks the following sources on workspace updates and during daily refresh. The live plan includes mapped facility outages and linked receipts. Demand Desk sliders and digital twin simulations stay outside the exception queue. Without a plan the tower still tracks operational records such as purchase orders.

| Source | What opens a case | Default queue |
| --- | --- | --- |
| Shortage | A projected negative weekly material balance. A shortage within seven days is critical. | Planner |
| Inbound | An open order is overdue, declined or has a late promise or shipment. Overdue and declined orders are critical. | Buyer |
| Outage | An open facility loss. At least 50% loss or overdue recovery is critical. | Buyer |
| Disruption | An unresolved supplier incident. Critical severity or overdue recovery is critical. | Buyer |
| Quality | Supplier corrective action due today or overdue. Overdue cases are critical. | Quality |
| Contingency | An approved, unarchived scenario has overdue tasks. These cases are critical. | Planner |
| Intelligence | A monitored location has current signals awaiting review. | Quality |

**Response workflow**

1. An Admin can change the queue and calendar-day deadlines per source under **Response rules**. Defaults are one day for Critical and three days for High. Zero means today. Rules apply to new cases. A later rise to Critical can shorten an existing deadline. Missed deadlines escalate in the app after the due date. No external messages or orders are sent by the tower.
2. Buyers, Planners, Quality users and Admins can claim work in either app. Queues indicate responsibility and allow cross-team coverage. Open the case in Purchasing Manager to inspect the source, record evidence or release it back to the queue. An Admin can release another owner's working case.
3. A different Approver or Admin accepts or returns the response. Accepted responses stay visible under **Monitoring**. Changed impact can send them back to the owner. Correct the underlying record through its usual workflow. When the triggering condition clears, the server closes the case automatically. A recurrence opens a new case with its own history. The shared desk displays active cases and omits review notes.
4. Filter by source, priority or status, or select **My work** and choose **Export queue** for CSV. **Executive dashboard** shows current supplier exposure, delivery performance, response queues and 7-, 14- or 30-day case activity. Export supplier exposure or daily metrics separately.

At-risk inbound value sums remaining quantities times workspace unit prices on flagged orders, before taxes and landed costs. This amount represents open commitments. Actual loss depends on the outcome of each delivery. On-time performance uses all dated completions and open overdue orders. Mean time to clear uses calendar days between detection and clearance for cases cleared during the selected period. The server retains the latest snapshot for each of 30 recorded days starting at first use. Days without a reading are omitted.

### Digital twin

Load a production plan in Production Demand Desk. In Purchasing Manager, open **Scorecards → Digital twin** to compare the current plan, a disruption and a proposed recovery. Demand Desk also shows scores, proposed tasks and shared scenario status under **Live inventory → Digital twin**. **Save contingency scenario** there captures the current Demand Desk settings. Simulations leave production demand, orders and inventory unchanged.

1. Map the primary and alternate facilities for each material in **Supplier network**. Submit alternate sources in **Continuity** for independent approval. Enter unit price estimates in workspace currency. A zero or missing estimate falls back to the inventory price.
2. Open **What-if scenario**. Combine demand growth, late receipts, supplier loss and a partial facility or regional outage. Set a price premium, spending ceiling, shared unit limit per supplier and optional safety stock target. A blank limit is unrestricted. A zero budget blocks purchases. Only priced options qualify with a budget. Without one, check unpriced quantities separately.
3. Use **Sensitivity grid** to compare demand and delay combinations with other assumptions held fixed. Select a case, then a material to inspect weekly balances and allocations. Weekly bars sum deficits across materials. The headline shortage adds each material’s largest deficit, even when those peaks occur in different weeks. Unit-weeks count a continuing shortage each week. Check individual materials when units differ.
4. A Buyer, Planner or Admin can **Save scenario** with a response owner. A different Approver or Admin can approve or return the snapshot. If recalculation changes the proposal, save a fresh case for approval. Buyers, Planners and Admins can record completion notes for approved tasks, export the checklist and archive scenarios. The overview flags pending reviews and due work. Approval authorizes the checklist only. Use normal recovery and purchasing workflows to activate a response or place orders.

**How to interpret results.** The score assigns up to 70 points for material-weeks with nonnegative balances, 20 for the share of materials with an eligible independent backup and 10 for the share with approved continuity plans. Backup coverage measures availability before applying spending and pooled limits. Treat this index as a planning aid. It does not estimate failure probability.

The model compares three allocation heuristics prioritizing scarce coverage, low cost or speed. Each addresses earliest deficits first, then optional safety stock. The highest score wins, with ties settled by fewer short unit-weeks, fewer unpriced units and lower estimated spend. Results depend on mapped dependencies and available data. There is no guarantee of a global optimum. The model uses the first weekly boundary reachable after lead time and excludes shared, disrupted, flagged or expired alternatives. Each route’s capacity is available once per horizon. Supplier limits pool units across materials, so choose comparable units. Order multiples can leave capacity unused.

### Supplier network

Open **Continuity → Supplier network**. The network starts empty. Buyers and Admins maintain facilities and links. Planners and Quality users can also report and resolve outages. Approvers can review the map and run simulations.

1. **Add facility** for each direct supplier and upstream site. Use the exact supplier name for a primary or alternate. Each facility needs a unique name, region and coordinates. Use consistent region names for regional scenarios. Optionally associate an existing risk watch. A watch warning prompts review without changing physical capacity.
2. Open a direct facility and choose **Map material**. Each material can have one direct facility per supplier. The same facility can supply several materials. Map eligible alternates separately to check for common dependencies.
3. Open the downstream facility and choose **Add upstream**. Enter the upstream source's share of this facility's inputs and the days of buffer stock. Repeat for further tiers. Shares apply across the facility's outputs and cannot exceed 100% in total. Unmapped shares are assumed unaffected. Cycles and duplicate links are rejected.
4. Select a numbered pin or facility row to inspect suppliers, neighbors, links and outage history. Arrows point downstream. The deepest tier is the longest mapped path from a direct facility, starting at tier 1. Use the zoom buttons and scroll to inspect nearby sites. The map runs locally with [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) land outlines.
5. **Simulate outage** applies a capacity reduction to one site or all sites with the same region name, ignoring case. The simulation starts today or on the plan start date, whichever is later. It replaces the selected sites' losses for the scenario and includes other open outages. Select a material for its dependency trace, weekly balances and alternate comparison. Export the analysis to CSV. Simulations do not save incidents, modify purchasing records or change the production plan.
6. For a confirmed event, select **Report outage** on the facility or use **Live inventory → Supply continuity → Facility dependencies** in Demand Desk. Restore the site in Purchasing Manager when it recovers. Both views update through the shared server. A reported loss runs through its expected recovery date. An overdue open outage remains in the model until restored.

**How to read the estimates.** Each upstream loss is multiplied by its input share after buffer days have elapsed. Local losses apply to the remaining capacity. The model estimates missed units at weekly boundaries for base-plan receipts and on scheduled dates for linked orders. It uses the actual PO supplier where known. Scheduled orders from suppliers without mapped facilities are assumed unaffected. Missed units round up and remain absent from later balances. Added deficit is the largest weekly increase in shortage. Product links identify bills of materials that use the input. They do not establish actual missed builds.

Mitigation suggestions compare ready alternates against known common facilities, location warnings, outages, available capacity and lead time. Review a recommendation before activating a recovery plan. The model cannot establish independence beyond the mapped data. It does not reserve capacity, split orders automatically or commit funds.

### External intelligence

In **Continuity → Risk intelligence**, an Admin can choose **Monitor location**. Enter a public place name, coordinates and a comma-separated list of inventory IDs. Use a port, regional hub or country name that appears in the news. Use separate watches for different places. No locations are monitored by default.

The server checks one due location every 15 seconds, targeting one refresh per location every 15 minutes for up to 40 active watches. Leave the server running. Provider delays, throttling and timeouts can extend this interval. The server sends the place name to the configured news provider and GOV.UK. Open-Meteo receives coordinates rounded to three decimal places when weather is enabled. Material IDs, orders, supplier records and review notes stay local.

| Feed | Server configuration | Coverage |
| --- | --- | --- |
| [GDELT DOC](https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/) | Default news source, no key | Recent articles on logistics, conflict, sanctions and trade. Public service limits may cause HTTP 429. |
| [NewsAPI](https://newsapi.org/docs/endpoints/everything) | Set `NEWS_API_KEY` to use it in place of GDELT | The same 24-hour query window applies. Use a plan with appropriate freshness, request limits and rights. |
| [GOV.UK announcements](https://docs.publishing.service.gov.uk/repos/search-api/using-the-search-api.html) | Automatic independent feed | News stories and press releases from the last seven days with the place name and relevant geopolitical or transport terms in the headline. Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). |
| [Open-Meteo](https://open-meteo.com/en/docs) | Set `OPEN_METEO_API_KEY` for the customer endpoint. For eligible noncommercial evaluation only, set `RISK_WEATHER_MODE=noncommercial`. See [provider terms](https://open-meteo.com/en/pricing). | Weather data by Open-Meteo. Local thresholds flag seven-day forecasts with daily precipitation of at least 50 mm or gusts of at least 80 km/h on UTC days. |

Set environment variables on the server and restart it. Keep keys out of Git and browser code. No key is needed for the government source. Weather remains unconfigured without one of its settings. Each location shows the last attempt, last success and errors separately for each feed. A failed feed retains previous results for inspection but removes its signals from current risk. Results older than 45 minutes are stale.

News and government queries each inspect up to 50 recent results per poll. English headline filters can miss local-language events or flag unrelated stories. An alert is a lead for review. It can raise a material to Watch and appears in the in-app notifications and Demand Desk **Supply continuity** panel. It does not create an incident, suspend a supplier, issue an order or notify a supplier. Current events are deduplicated per location. Up to 500 recent signals are retained per active location.

Buyers, Planners, Quality staff and Admins can open the source, acknowledge a signal or dismiss it with notes. Acknowledgment clears the new alert while keeping the signal in the outlook. Dismissal removes its influence. Select an affected material to report a confirmed disruption. Admins can stop a watch from the location row.

### Delay outlook

For each SKU, the server counts distinct completed POs due in the last 365 days with recorded receipts. It compares the last receipt with the PO due date. With five or more observations, the estimated late rate is `(late + 1) / (sample + 2)`. Each order counts once per SKU, so a late line can affect every SKU in a multi-line order.

The outlook compares the peak unit shortage under the base production plan with a one-week receipt delay. It also weights the change in peak shortage across zero to four weeks of delay using observed frequencies, rounding late days up to weeks and adding one on-time and one week-late observation. This is a planning estimate based on past performance. A late rate of at least 40% with positive estimated extra shortage raises a Watch signal. External reports remain separate from the statistical estimate. Missing plans or small samples leave unavailable measures blank.

### Monitoring and supplier mix

- Purchasing Manager checks open orders, requested delivery changes, shipment arrival dates, qualification holds, supplier risk, base forecast shortages and recovery deadlines alongside configured external feeds. Carrier tracking depends on reported shipment updates.
- **Supplier mix** groups ordered units by supplier for the SKU over the last 365 calendar days, including today. Issued, in-transit, partially received and received POs count once each. The calculation uses the order date. A largest share of 80% or more flags concentration. A dash means there is no qualifying order history. The alternate detail estimates the largest share after adding the recovery quantity to that source. This estimate does not change the orders.
- **Watch** highlights exposure such as concentration, an open disruption, missing backup, overdue review or multiple ready alternates in one region. **High** flags critical or overdue incidents, a primary problem or projected shortage without a ready backup, and an active response with an unavailable backup, invalid plan or missed target. Critical and overdue incidents also raise the affected supplier's risk across materials.
- In Production Demand Desk, open **Live inventory → Supply continuity**. Planners, Buyers, Quality users and Admins can report a primary-source disruption there. The shared revision updates the purchasing workspace, supplier risk and production action queue. The desk shows risk summaries, available alternates, expected recovery and response targets. Procedure details and review notes stay in Purchasing Manager.

For a production material, use **Simulate delay** to compare base and delayed weekly balances. The simulation shifts all scheduled receipts for that material by one to four weeks. If a plan and ready source exist, select it to model one additional delivery of the plan quantity. Arrival rounds up to the next weekly boundary from the plan start. A delivery outside the horizon adds no stock to the displayed weeks. This exercise uses the base forecast, excludes proposed orders and leaves stock, purchase orders and the shared scenario unchanged.

### Prepare and respond

1. A Buyer selects **Add alternate** for a registered supplier. Record region, lead days, available capacity in the item's unit and a validity date. An independent Approver or Admin reviews the source. To replace an approved source, retire it and submit its updated terms. RFQs highlight ready alternatives with capacity across all requested SKUs.
2. A Buyer or Planner creates a plan with an owner, trigger, recovery steps, minimum quantity, recovery target in calendar days and review date. An independent Approver or Admin reviews it. Submitting a revision replaces the current plan and preserves previous versions. Changing the primary or unit requires a new plan. Admins can perform each role but cannot approve their own submissions.
3. Log exercises with evidence and a pass or fail outcome. A failed drill blocks activation until a successful retest or approval of a revised plan. A ready alternate must be approved, current, distinct from the primary and free of disqualifying risk, qualification, disruption and delivery issues. Capacity and lead time must meet the current plan when one exists.
4. Report disruptions against a primary or approved alternate. Enter impact, severity and expected recovery. Update mitigation notes or resolve the incident as conditions change. A critical disruption to the inventory supplier pauses automatic replenishment requests for that SKU. An active response also pauses those requests.
5. Select a ready source and **Activate recovery**. Record the rationale. A Buyer can submit one linked **Recovery requisition** per response within the remaining lead time and capacity. Check existing demand and open orders before submitting. The request follows normal budgeting, approval and sourcing workflows. Activation itself creates no order, changes no stock and leaves the primary supplier in place.
6. Resolve the incident and **End recovery** separately, recording the outcome. Existing purchasing documents keep their own lifecycle. Ending a response releases its replenishment hold and preserves the request link and response history.
