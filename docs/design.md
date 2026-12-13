# GSA • implementation contract

A standalone workstation. No sibling imports, data migration, login reuse, code sharing or broker sessions. Reviewed [Launchpad and terminal navigation](https://data.bloomberglp.com/professional/sites/10/Getting-Started-Guide-for-Students-English.pdf), [PORT](https://professional.bloomberg.com/products/bloomberg-terminal/portfolio-analytics/), [EMSX](https://professional.bloomberg.com/products/trading/electronic-markets/listed/) and [Workspace](https://www.lseg.com/en/data-analytics/products/workspace/data-and-content). Apply security + function commands, linked context, benchmark comparisons and visible order states. No Bloomberg data or branding.

## Architecture and dependency plan

* AppKit + WKWebView on macOS, same build served on IPv4 loopback for testing. Native windows, independent persistent layouts, one local service per database. Node 24+ with built-in SQLite handles providers, snapshots, transactions and simulator checks. No external trading route. TypeScript for shared pure calculations and React panes. esbuild bundles both entry points. No runtime CDN.
* React (MIT), Lucide (ISC), Lightweight Charts (Apache 2.0, retain attribution), fast-xml-parser (MIT), csv-parse (MIT). Development uses esbuild and TypeScript plus Playwright on installed Chrome. Verify dependency tree, licenses and runtime builds locally.
* Terminal chrome stays compact. Near-black background, amber commands, white prices, muted metadata, green/red changes. Primary split pairs a grouped market monitor with a linked price and volume series. Lower panes keep holdings and headlines accessible. Dedicated desks for deeper analysis and paper orders. Use split handles, drag headers, expand and detach, context locks, keyboard access and CSV.
* Public historical bars, issuer metadata and headlines are best effort. [SEC submissions and XBRL](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) and [Treasury XML](https://home.treasury.gov/treasury-daily-interest-rate-xml-feed) use separate providers. Retain timestamps and last successful response through outages. Suppress missing analytics. No real-time entitlement implied.
* Brokerage boundary. [IB Canada restrictions](https://www.interactivebrokers.com/support/faq/content/use-api-canada-73525898) exclude client API order submission for equities traded on Canadian marketplaces. [Alpaca order rules](https://docs.alpaca.markets/us/docs/orders-at-alpaca) require eligible extended-hours limit orders with day or GTC. [Questrade positions](https://corporatefx.questrade.com/api/documentation/rest-operations/account-calls/accounts-id-positions) would be read-only. No assumptions on eligibility. Keep external accounts disconnected throughout development.

## Acceptance cases before implementation

1. Parse NVDA US Equity GP, FA, HP, CN and PORT without inference. Switching symbols must update linked panes without leaking the previous instrument. Restore a resized layout on reload. Check desktop, tablet and narrow widths.
2. Obtain actual price history, statements and source links. Show dates and stale/error states. Test an outage with and without cache.
3. Hand-check paid cost, sale proceeds, average basis, realized profit, historical loss quantiles, drawdown and risk shares. Refuse partial or non-USD valuation. Include no-trade, mandate constraints and costs.
4. Exercise an order through partial and full fills, duplicate request, cancellation, stale mark, invalid input, emergency stop and process restart. Never accept a UI-supplied execution price.
5. Align by trading dates. Compare forecasts with out-of-sample outcomes. Preserve reports and limitations. Run type checks, automated cases and actual browser interactions before reporting coverage.
