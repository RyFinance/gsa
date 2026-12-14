![GSA · Globally Secured Assets](docs/assets/gsa.svg)

[![Verify](https://github.com/RyFinance/gsa/actions/workflows/verify.yml/badge.svg)](https://github.com/RyFinance/gsa/actions/workflows/verify.yml)
**macOS** &nbsp;·&nbsp; Swift + TypeScript &nbsp;·&nbsp; [MIT](LICENSE)

**GSA is a local market research terminal for macOS.** Link charts to company filings and news, replay a selloff across 11 assets, or measure what an allocation rule adds after costs. The desktop app also supports manual order entry through IBKR and Alpaca.

[Quick start](#quick-start) &nbsp; / &nbsp; [Commands](#function-directory) &nbsp; / &nbsp; [Data connections](#data-connections) &nbsp; / &nbsp; [Strategy methodology](docs/strategy.md) &nbsp; / &nbsp; [Broker guide](docs/trading.md)

![GSA benchmark screen comparing an active allocation, buy and hold, and periodic rebalancing](docs/assets/benchmarks.png)

*The BENCH view shows a hypothetical $100,000 portfolio. In this sample, the active rule reduced drawdowns and finished behind holding. [See how the comparison works](docs/strategy.md).*

## Quick start

Install Node.js 24.4 or newer and the Xcode Command Line Tools on macOS. Public research and demo portfolios work without broker credentials.

```sh
git clone https://github.com/RyFinance/gsa.git
cd gsa
npm ci
npm run desktop
open dist/GSA.app
```

Press **⌘K** and enter **DEMO** for a sample portfolio. Try **BENCH** to compare strategies, **PRES** to inspect losses over the same dates, or **NVDA GP** to explore a price chart.

> [!WARNING]
> The desktop **TRADE** ticket can send real orders. Live order routing has only been exercised with test fixtures. Read the [broker guide](docs/trading.md) before connecting an account. Simulations cannot guarantee future performance or protect capital.

The app embeds the compiled interface and service, records the local Node executable path and runs its own loopback process. Rebuild after moving or replacing Node. The app is signed locally, not notarized for public distribution. For a browser session use `npm start` and open [127.0.0.1:8876](http://127.0.0.1:8876). Quit the Mac app before using the same port. Closing the last app window stops its child service. Local simulator orders persist without matching. Resting broker orders can still fill. No background agent or unattended execution runs.

## First session

* Choose **Markets**. Click a row to link the chart and news. Double-click to chart. Use the star to maintain a watchlist. Sort market columns by clicking their headings.
* Press **⌘K** or **/** and enter `NVDA US Equity GP`. Enter `SPY` in the comparison field to plot percentage moves from the first common date. Use the chart crosshair, mouse wheel and drag. Press **Shift+Enter** in the command bar to open another panel beside the focused one.
* Click a panel title to change functions. Hover over the header for docking controls. Drag a divider to resize, drag a header to exchange panes, or use the split, link, window and expand controls. Esc exits expansion. The + near the workspace tabs duplicates a layout. The settings menu adjusts typography and table spacing. Desks, layouts, linked symbols, pins, history, watchlist and alerts persist in WebKit or browser local storage. Temporary chart ranges, sort order, filters and forms reset. Detached windows are independent.
* Use **POS** or **Execution → Positions** for broker shares, average costs, marks, value and unrealized P&L where available. Open a ticket directly from a position. **RISK**, **ALLOC**, **SCEN** and **DNA** use eligible long USD stocks and cash from the active broker with daily research prices. When disconnected, they can use an explicitly identified simulator account with holdings. Legacy imported books remain on disk and cannot receive orders.
* Open **Execution** or enter **NVDA TRADE** for the desktop broker ticket, account limits, orders and fills. The ticket starts disconnected. Connect an account, review limits and arm before submitting orders. Live order routing has only been exercised against fixtures. **Simulator** opens the local simulated account.
* Check **MDT** before simulating orders. The separate simulator starts with $100,000 of simulated cash and editable example limits. **ORD** sends a local paper market order when the limit is empty. Otherwise the limit must cross the modeled price. Match requests process one clip and recheck eligibility. Check the blotter for rejection, partial fill or open status. **EXEC** stops matching globally, optionally canceling outstanding orders. It never liquidates holdings.
* The default paper engine uses the last completed daily mark and rejects partial sessions, failed feeds, marks over 96 hours old and observations retrieved over one hour ago. Use **DATA** to refresh. If the current daily bar is still forming, matching is unavailable. This is an end-of-day simulator, not a venue emulator.

## Demo portfolio

Enter **DEMO** or use the DEMO button on the Execution desk. Expand the pane for side-by-side results. Pick Balanced, Defensive or Growth, then select a replay row to see the contribution of each position to the selected period. Each replay starts with a separate $100,000 at the first close and holds fractional units through the last close. SPY is the comparison. Black Friday runs from the previous trading close through November 28, 2025. The April selloff and one-day rebound are separate windows. The dates indicate market moves around each event, without assigning a cause.

Choose a three-, five- or eight-year sample to rerun 10,000 simulated years. Hover over the return distribution to inspect the count in each interval. **Refresh prices** reloads the underlying history. The demo uses public data and a local worker. It cannot submit orders or change broker or simulator holdings. See [simulation assumptions](docs/status.md#demo-risk-model).

## Active strategy research

Type **PERF**, or select PERF from DEMO. Choose a profile, a three-, five- or eight-year sample and a trading cost multiplier. The tabs preserve those selections. Hover over the history for daily values or change the third comparison. **BENCH** separates rebalancing from the active signals and tests all 21 cycle offsets. **PRES** measures losses over matched dates. Select Continuous to check results with positions carried into each event.

The active rule reduces exposure to assets lagging BIL and cuts risk when recent volatility rises. It uses preceding closes and applies costs on buys and sells. These hypothetical portfolios are separate from broker positions and simulator orders. See the [research methodology](docs/strategy.md) for calculation details, test scope and limitations.

## Chart controls

Wheel or pinch to zoom, then drag to pan. Expand a panel or widen the window to reveal more history at the current zoom. Double-click the plot or use Reset to return to the selected preset. Daily charts fetch up to ten years when you choose 5Y or 10Y or approach the start of the initial two years. Actual coverage depends on listing history and feed availability. Intraday charts use 15-minute bars. Add a symbol in **+ Compare** for percentage price changes from the first common session in view. The visible date range and number of bars appear below the chart.

## Function directory

| Command | Workflow |
|---|---|
| WORLD, WEI, FX, SECT, EQS | Cross-asset monitor, world indices, currencies, sector ETF returns and sortable screen of the built-in equity, fund and watch lists |
| DATA | Check configured providers and public feeds. The sample US stock is AAPL. A successful check verifies that request only. |
| BOC, BLS, WB, FRED | Canadian exchange rates and policy target, CPI and labor statistics, World Bank country comparison, US macro series by ID |
| COT | CFTC weekly futures positions by contract, commercial and noncommercial net, open interest, changes and history |
| NVDA FMP, NVDA FA, NVDA WIRE | Company profile, annual or quarterly FMP statements, annual SEC XBRL and Finnhub news |
| NVDA TAPE | Linked symbol and watchlist snapshots from Alpaca IEX. Polls every ten seconds while visible. |
| MON, ALRT | Watchlist, threshold checks while open, timestamps and feed quality |
| ECO, ERN, YC | US BLS schedule, dated Nasdaq earnings estimates and US Treasury par curve |
| NVDA GP, GIP, HP, DVD | Daily bars, extended-session 15-minute bars, price table, distributions and splits |
| NVDA DES, FA, RV, FIL, CN | Security metadata, annual and quarterly accounts, peer multiples, optional filings and headlines |
| POS, PORT, RISK, DNA, CORR | Broker positions, marginal variance shares, factor proxies and paired correlations |
| PERF, ACTIVE | Net performance, comparison chart and daily, monthly, quarterly, year-to-date and calendar returns |
| P&L, PNL, ATTR | Realized and unrealized USD gains, distributions, expenses, holding contributions and estimated US sector exposures |
| PRES, DD | Matched losses, event replays, peak-to-trough paths, time underwater and recovery |
| BENCH, EFF, EXPOSURE | Passive controls, timing sensitivity, risk-adjusted results, correlations and variance shares |
| MC, STRESS | Paired simulations, conditional tail protection and five hypothetical cross-asset shocks |
| COST, WEALTH | Turnover, slippage, commissions, drag, deposits, withdrawals, inflation and future purchasing power |
| DEMO | Multi-asset test portfolios, historical events, one-year Monte Carlo and loss contributions |
| MDT, ALLOC, SCEN | Versioned limits, candidate trades, single-name and market shocks, worst paired day, reverse loss thresholds |
| TRADE, OMS | Desktop broker account, order review, fills, cancel and revise, emergency stop and audit |
| ORD, EXEC, AUD | Local order blotter, halt and resume, JSON event export |
| RLY, EQ, FCST, SHIFT, LAB, EVO | Lead-lag study, explanatory fit, empirical intervals, session gaps, costed replay and experiment archive |
| HELP | In-app command directory |

## Data connections

Open **GSA → Data Connections** to add, replace or remove a provider credential in the macOS login Keychain. Use **SEC contact email** for EDGAR. Give the service up to ten seconds to refresh, then run **DATA** and choose **Check all**. The Mac app passes keys to its service through a private process pipe. The research interface receives normalized data. Dedicated paid and keyed research requests use memory caches. The browser version supports public feeds and optional GSA_MASSIVE_KEY. No live broker keys are saved by the data menu. Rotate exposed credentials at the provider and replace the saved values here. Disconnect any open paper session before replacing its credentials.

Use **AAPL GIP** for [Massive](https://massive.com/docs/llms.txt), **AAPL FA** to switch between [FMP](https://site.financialmodelingprep.com/developer/docs/stable/income-statement), Yahoo and annual SEC XBRL, and **AAPL WIRE** for [Finnhub](https://finnhub.io/docs/api) company headlines. **AAPL TAPE** shows [Alpaca snapshots](https://docs.alpaca.markets/us/reference/stocksnapshots-1) from IEX only. Volume and prices are venue-specific. **FRED** accepts a [series ID](https://fred.stlouisfed.org/docs/api/fred/series_observations.html). Custom series retain source units.

**FIL** accepts a ticker or a numeric filing manager CIK. Filter recent filings by 3/4/5, 13F, 10-K, 10-Q or 8-K. These link to documents. The SEC annual facts view maps selected USD US GAAP fields from 10-K and 10-K/A filings, keeps later revisions and omits unsupported fields. It does not parse institutional holdings from the 13F information tables.

**YC** offers year-to-date Treasury curve dates and 10Y minus 2Y. **BOC** shows [Bank of Canada averages](https://www.bankofcanada.ca/valet-api-how-to/) and the overnight target. **BLS** uses [monthly US data](https://www.bls.gov/developers/api_signature.htm). **WB** uses [World Bank indicators](https://datahelpdesk.worldbank.org/knowledgebase/articles/1886674-new-features-and-enhancements-in-the-v2-api) for 20 economies. Years may differ. **COT** uses the latest 4,000 [CFTC Legacy futures-only records](https://publicreporting.cftc.gov/Commitments-of-Traders/Legacy-Futures-Only/6dca-aqww). Changes compare matching contract codes with the preceding report. Net positions are long less short, excluding spreads.

## Massive feed

Enter **NVDA GIP**, then choose **Massive** in the source selector. GSA requests [US stock aggregates](https://massive.com/docs/rest/stocks/aggregates/custom-bars) via HTTPS with bearer authentication. This view starts at five sessions and retains up to 30 sessions of 15-minute bars within a 45-calendar-day request. Timestamps are bar starts. The selected provider is explicit. Access failures appear in the panel. No automatic fallback or streaming connection. Massive data is cached in memory for one minute and throttled to five requests per minute. Daily bars, portfolio analytics and the simulator continue to use the existing daily provider. The subscription controls data latency. A real-time entitlement does not make the chart tick-by-tick.

## Sources and privacy

* Price bars, adjusted closes, company data, related searches and news come from best-effort Yahoo Finance endpoints. Requests are throttled and cached. This is an unofficial dependency with no uptime guarantee or real-time entitlement. Use only where permitted. Check vendor terms before use or redistribution. No market dataset ships with the project.
* [Treasury XML](https://home.treasury.gov/treasury-daily-interest-rate-xml-feed), [BLS release schedule](https://www.bls.gov/schedule/news_release/), [Nasdaq earnings calendar](https://www.nasdaq.com/market-activity/earnings) and [SEC EDGAR](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) have independent coverage. For browser-only use, set `GSA_SEC_CONTACT` to identify EDGAR requests. For example use `GSA_SEC_CONTACT="your-email" npm start` with a real address. If access is unavailable, FIL offers a direct public search link.
* The app requests symbols including holdings, comparison instruments and partial search strings from data providers. The optional broker connection exchanges account, order and symbol data with the selected broker. Local simulation stays separate. External links open in your browser. No AI API, telemetry, sibling repositories or associated caches are used.
* SQLite is under `~/Library/Application Support/GSA/ledger.sqlite`. Set `GSA_HOME` for an isolated run. Quit before backing up the whole folder including WAL files. Layouts are origin-specific and separate from SQLite. Data is not encrypted by the app. Use a trusted local machine. The service binds IPv4 loopback, checks Host, origin and a custom request header. These checks do not authenticate other processes on the same machine.
* The daily feed cache normally expires after 15 minutes. Intraday cache lifetime is one minute, news five minutes, and other datasets six hours. Active windows request updates every five minutes. Refresh forces daily requests. Cached fallback shows an error and blocks matching. Historical dates are local trading dates. Retrieval stamps are UTC. Avoid treating a daily bar timestamp as a guaranteed exchange closing time.

## Verification

```sh
npm run verify
npm run qa:models
npm run qa:demo
npm run qa:strategy
npm run qa:chart
npm run qa
npm run desktop
npm run qa:native
```

Unit tests use isolated deterministic test data and temporary SQLite stores. Browser tests require installed Chrome and network access. They use isolated services on ports 8895, 8897, 8898 and 8899, exercise actual provider responses, submit only to an isolated simulator, restart the service and save local screenshots to the ignored qa-artifacts folder. Delays and outages can cause failures. The demo check writes a local report covering all nine combinations to `qa-artifacts/demo-report.md`. The strategy check writes paired comparisons to `qa-artifacts/strategy-report.md`. No market data or test ledgers are checked in.

See [design and acceptance plan](docs/design.md) and [methods, coverage and gaps](docs/status.md). MIT for original code. The build generates third-party notices and includes them in the app. Charts use [TradingView Lightweight Charts](https://www.tradingview.com/lightweight-charts/).
