# Working on Purchasing Manager

Use Node.js 24, Git and Chrome. Run `npm ci` for development dependencies. The server itself runs without third-party dependencies.

## Project map

| Path | Responsibility |
| --- | --- |
| server.mjs | Local HTTP and optional team HTTPS listeners |
| api.mjs | Accounts, sessions, SQLite transactions, revisions and audit events |
| workflow.mjs | Permissions, order state changes and demand reconciliation |
| compliance.mjs | Supplier enrollment, document review, qualification gates and renewal reminders |
| development.mjs | Supplier audits, action plans, evaluations, goal measurements and supplier-visible progress |
| continuity.mjs | Material exposure, order concentration, alternate sources, disruption reports, continuity plans and recovery requests |
| network.mjs | Facility permissions, dependency validation, outage lifecycle and live network summary |
| assets/cascade.mjs | Shared tier traversal, loss propagation, supplier-specific receipt modeling and mitigation advice |
| assets/twin.mjs | Weekly simulation, constrained alternate allocation, scores and contingency tasks |
| twin-plans.mjs | Scenario validation, snapshot review, task evidence and Demand Desk summaries |
| tower.mjs | Live exception detection, routing rules, escalation, owner responses, independent review and daily metrics |
| forecast.mjs | Actuals, model fitting, rolling evaluation, planner signals, buffer sizing, net requirements, publication and forecast accuracy |
| capacity.mjs | Work-center calendars, product routings, weekly load balancing, frozen advances and scheduling comparisons |
| assets/land.svg | Offline map derived from Natural Earth 1:110m land polygons |
| assets/charts.mjs, charts.test.mjs | Columns, ranked bars, levels and stat blocks as plain HTML, with every value also written as text |
| intelligence.mjs | External feeds, alert history, review permissions, freshness checks and material delay forecasts |
| inventory.mjs | SKU and bin balances, transfers, warehouse eligibility, incoming supply and replenishment calculations |
| counts.mjs | Count snapshots, saved sheets, stale checks, variance valuation and independent posting |
| costing.mjs | Perpetual weighted-average and FIFO inventory values, receipt cost allocation and opening estimates |
| performance.mjs | Price benchmarks at issue, receipt-based price variance, delivery outcomes and supplier risk |
| quality.mjs | Protected inbound quarantine, inspection decisions, returns, vendor credits and corrective action verification |
| sourcing.mjs | RFQ deadlines, offer revisions, full-order awards, agreement lifecycle and contract capacity checks |
| budgets.mjs | Cost centers, departmental limits, independent budget reviews, document commitments and production forecasts |
| payables.mjs | Invoice recording, schedule proposals, payment records, early discounts and monthly cash projections |
| ledger.mjs | Purchase tax, account mappings, balanced invoice, payment and receipt journals, monthly summaries and cumulative closes |
| finance.mjs | Order currency snapshots, rate validation and supplier statement comparisons |
| connectors.mjs | Configured HTTPS and SQLite delivery, batch acknowledgments and replay protection |
| providers.mjs | QuickBooks Online and Xero posting, OAuth refresh and ECB reference rates |
| treasury.mjs | Bank statements, payment runs, matching and liquidity estimates |
| portal.mjs | Supplier-only order views, confirmations, shipment balances, invoice staging and order messages |
| notifications.mjs | Optional transactional supplier notification queue and HTTPS delivery |
| trace.mjs | Lot and serial identities, receipt metadata, holds and rotation |
| model.mjs | Shared calculations, CSV handling and synthetic data |
| index.html, app.mjs, style.css | Purchasing interface |
| sample.mjs, demo.mjs, Demo.cmd, sample.test.mjs | The sample company: a year of invented records built through the app's own rules, and how to open it on its own port |
| desk/ | Bundled Demand Desk client and planning logic |
| connect-desk.mjs | Installs the optional connector into a separate checkout |
| assets/ | Offline font, icons and ZXing barcode decoder with their licenses |
| assets/help.mjs, help.test.mjs | The help inside the app: the list of guides, their Markdown and the search. The test also follows every link in all documents |
| docs/ | The guides (help), the exact rules (reference), the page for decision makers, the design and the pictures |
| scripts/ | Makes the pictures, the drawings, the film, the brief and the wiki |
| start.test.mjs | Opening the app while it already runs, or while another program has its port |
| origin.test.mjs | Which other address may use the planning data |
| recovery.test.mjs | An Admin's way back in after a lost password |
| intake.mjs, intake.test.mjs | Suppliers and items loaded from a spreadsheet |
| snapshot.mjs, backup.mjs | Checked database snapshots, daily and on demand |
| dataroot.mjs, dataroot.test.mjs | Shared data folder: placement, synced-folder refusal and `site.json` checks |
| outbox.mjs, outbox.test.mjs | Supplier numbers, and the files shared with the other apps |
| needs.mjs, needs.test.mjs | What production needs and the sales behind it, read from the Production Demand Desk and turned into requests |
| arrivals.mjs, arrivals.test.mjs | What reached the dock, read from Shipping & Receiving and posted as receipts |
| returns.mjs, returns.test.mjs | Goods sent back to vendors, read from Shipping & Receiving and taken out of stock |
| apps.mjs, apps.test.mjs | Links to the other apps, and whether their files could be read |
| bills.mjs, bills.test.mjs | Vendor bills with their status, and shared budgets, read from Ledger |
| fixtures/desk, fixtures/ledger, fixtures/returns, fixtures/shipping | Files written by those apps' own code, for the tests. Do not edit them by hand |
| docs/alignment/, alignment.test.mjs | Shared contract with Ledger, Production Demand Desk and Shipping & Receiving, identical in all four repositories, and its check |

## Change and test

1. Pull the latest main branch with `git pull --ff-only` and create a branch with `git switch -c feature/short-description`.
2. Use a separate development checkout and sample data. Set PORT to an unused port if another server already uses 4320. Use a different PURCHASING_DB path for each environment.
3. Run `npm run verify` for isolated database and workflow tests. Run `npm run test:browser` for the two-user Chrome test on port 4397. Run both with `npm test`. Leave TEST_DESK unset unless deliberately testing a separate Demand Desk checkout.
4. Review `git diff` and `git status --short`, stage the intended files and open a pull request. GitHub Actions repeats both test suites.

## Deploy an update

Run `npm run backup` from the live installation before updating it. Keep a protected copy outside the repository. Stop the app, update the source, retain the database and environment settings, then restart and verify the workflow with test accounts. Never commit a production database, exports, private keys or real user data.

## Change the documents

The files in docs/help and docs/reference are the only copy of the guides. The app shows them under **Help**, and the wiki is made from them. They use plain Markdown: headings, lists, tables, notes and pictures, but no HTML. Write for someone who has never seen the app, and check every step in it.

1. A new guide needs a row in [docs/README.md](docs/README.md), which is also the menu of the wiki, and a line in assets/help.mjs, which is the menu in the app. Its first heading is its title in both.
2. Run `node --test help.test.mjs`. It follows every link, heading and picture, and checks that the app and the wiki can show each guide.
3. When a screen has changed, take its picture again with `node scripts/pictures.mjs` and the picture's name. Without a name it takes all of them and prints the one-page brief. `node scripts/film.mjs` films the purchase on the front page. Both use the sample company, never real records, and need Chrome and ffmpeg. The drawings are in scripts/drawings.mjs.
4. `node docs/build-tour.mjs` puts the offline walkthrough and the demand chart together from the template, the sample CSV and the artwork. If the CSV changes, check the totals and dates in the template too.
5. After a merge, .github/workflows/wiki.yml publishes the guides to the wiki. It replaces the pages it made, so change those here. A page that someone writes in the wiki by hand stays. To look at the pages first, run `node scripts/wiki.mjs` with the name of a new folder.

The suite's updater copies these files to people's PCs. Windows can't tell `Install.md` from `install.md`, so never add a name that differs from another one only in capitals. The short pages in docs/guide keep links from the other apps working.
