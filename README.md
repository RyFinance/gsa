# GSA · Globally Secured Assets

A local macOS terminal for market research, read-only USD holdings and portfolio analysis. The optional simulator is separate from imported holdings. The desktop **TRADE** ticket can send real orders through IBKR and Alpaca. Read the [trading guide](docs/trading.md) before connecting. Its name does not imply protection of capital.

## Start

On macOS with Node 24.4+ and Xcode Command Line Tools, run from the GSA checkout.

```sh
npm ci
npm run desktop
open dist/GSA.app
```

The app embeds the compiled interface and service, records the local Node executable path and runs its own loopback process. Rebuild after moving or replacing Node. The app is signed locally, not notarized for public distribution. For a browser session use `npm start` and open [127.0.0.1:8876](http://127.0.0.1:8876). Quit the Mac app before using the same port. Closing the last app window stops its child service. Local simulator orders persist without matching. Resting broker orders can still fill. No background agent or unattended execution runs.

## First session

* Choose **Markets**. Click a row to link the chart and news. Double-click to chart. Use the star to maintain a watchlist. Sort market columns by clicking their headings.
* Press **⌘K** or **/** and enter `NVDA US Equity GP`. Enter `SPY` in the comparison field to plot percentage moves from the first common date. Use the chart crosshair, mouse wheel and drag. Press **Shift+Enter** in the command bar to open another panel beside the focused one.
* Click a panel title to change functions. Hover over the header for docking and export controls. Drag a divider to resize, drag a header to exchange panes, or use the split, link, window, CSV and expand controls. Esc exits expansion. The + near the workspace tabs duplicates a layout. The settings menu adjusts typography and table spacing. Desks, layouts, linked symbols, pins, history, watchlist and alerts persist in WebKit or browser local storage. Temporary chart ranges, sort order, filters and forms reset. Detached windows are independent.
* Choose **Portfolio** and **Import CSV**. Set available cash separately. The default creates a new read-only snapshot. Choose Order simulation explicitly for a simulator portfolio. The server refuses orders against read-only snapshots. Pre-existing simulator accounts keep their original mode. It does not replace an existing one. Use the account selector to switch. Only USD equities and ETFs support book valuation. CSV takes 1–50 unique symbols, positive quantities and average cost per share including prior commissions. A blank file creates a cash-only account.
* Open **Execution** or enter **NVDA TRADE** for the desktop broker ticket, account limits, orders and fills. The ticket starts disconnected. Live broker routes have only been exercised against fixtures. **Simulator** opens the local simulated account.
* Check **MDT** before simulating orders. The separate simulator starts with $100,000 of simulated cash and editable example limits. **ORD** sends a local paper market order when the limit is empty. Otherwise the limit must cross the modeled price. Match requests process one clip and recheck eligibility. Check the blotter for rejection, partial fill or open status. **EXEC** stops matching globally, optionally canceling outstanding orders. It never liquidates holdings.
* The default paper engine uses the last completed daily mark and rejects partial sessions, failed feeds, marks over 96 hours old and observations retrieved over one hour ago. Use **DATA** to refresh. If the current daily bar is still forming, matching is unavailable. This is an end-of-day simulator, not a venue emulator.

Example input for testing the CSV format, with illustrative quantities and costs only.

```csv
symbol,qty,cost
AAPL,10,150
SPY,5,500
```

## Function directory

| Command | Workflow |
|---|---|
| WORLD, WEI, FX, SECT, EQS | Cross-asset monitor, world indices, currencies, sector ETF returns and sortable screen of the built-in equity, fund and watch lists |
| MON, ALRT, DATA | Watchlist, threshold checks while open, timestamps and feed quality |
| ECO, ERN, YC | US BLS schedule, dated Nasdaq earnings estimates and US Treasury par curve |
| NVDA GP, GIP, HP, DVD | Daily bars, extended-session 15-minute bars, price table, distributions and splits |
| NVDA DES, FA, RV, FIL, CN | Security metadata, annual and quarterly accounts, peer multiples, optional filings and headlines |
| PORT, RISK, DNA, CORR | Accounts, marginal variance shares, factor proxies and paired correlations |
| MDT, ALLOC, SCEN | Versioned limits, candidate trades, single-name and market shocks, worst paired day, reverse loss thresholds |
| TRADE, OMS | Desktop broker account, order review, fills, cancel and revise, emergency stop and audit |
| ORD, EXEC, AUD | Local order blotter, halt and resume, JSON event export |
| RLY, EQ, FCST, SHIFT, LAB, EVO | Lead-lag study, explanatory fit, empirical intervals, session gaps, costed replay and experiment archive |
| HELP | In-app command directory |

## Optional Massive feed

In the Mac menu choose **GSA → Massive API Key…**. The masked value travels over a local process pipe and stays in memory until cleared or the app exits. Use the same menu to clear the key. The status refresh can take ten seconds. For browser-only operation the server also accepts a GSA_MASSIVE_KEY environment variable. Keep credentials outside Git and chat.

Enter **NVDA GIP**, then choose **Massive** in the source selector. GSA requests [US stock aggregates](https://massive.com/docs/rest/stocks/aggregates/custom-bars) via HTTPS with bearer authentication. This view shows the last five available sessions of 15-minute bars, timestamps at bar start. The selected provider is explicit. Access failures appear in the panel. No automatic fallback or streaming connection. Massive data is cached in memory for one minute and throttled to five requests per minute. Daily bars, portfolio analytics and the simulator continue to use the existing daily provider. The subscription controls data latency. A real-time entitlement does not make the chart tick-by-tick.

## Sources and privacy

* Price bars, adjusted closes, company data, related searches and news come from best-effort Yahoo Finance endpoints. Requests are throttled and cached. This is an unofficial dependency with no uptime guarantee or real-time entitlement. Use only where permitted. Check vendor terms before use or redistribution. No market dataset ships with the project.
* [Treasury XML](https://home.treasury.gov/treasury-daily-interest-rate-xml-feed), [BLS release schedule](https://www.bls.gov/schedule/news_release/), [Nasdaq earnings calendar](https://www.nasdaq.com/market-activity/earnings) and [SEC EDGAR](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) have independent coverage. Set `GSA_SEC_CONTACT` to your contact email in the launching environment to identify EDGAR requests. For example use `GSA_SEC_CONTACT="your-email" npm start` with a real address. If access is unavailable, FIL offers a direct public search link.
* The app requests symbols including holdings, comparison instruments and partial search strings from data providers. The optional broker connection exchanges account, order and symbol data with the selected broker. Local simulation stays separate. External links open in your browser. No AI API, telemetry, sibling repositories or associated caches are used.
* SQLite is under `~/Library/Application Support/GSA/ledger.sqlite`. Set `GSA_HOME` for an isolated run. Quit before backing up the whole folder including WAL files. Layouts are origin-specific and separate from SQLite. Data is not encrypted by the app. Use a trusted local machine. The service binds IPv4 loopback, checks Host, origin and a custom request header. These checks do not authenticate other processes on the same machine.
* The daily feed cache normally expires after 15 minutes. Intraday cache lifetime is one minute, news five minutes, and other datasets six hours. Active windows request updates every five minutes. Refresh forces daily requests. Cached fallback shows an error and blocks matching. Historical dates are local trading dates. Retrieval stamps are UTC. Avoid treating a daily bar timestamp as a guaranteed exchange closing time.

## Verification

```sh
npm run check
npm test
npm run build
npm run qa
```

Unit tests use isolated deterministic test data and temporary SQLite stores. Browser tests require installed Chrome and network access. They spawn a temporary service on port 8897, exercise actual provider responses, submit only to an isolated simulator, restart the service and save local screenshots to the ignored qa-artifacts folder. Delays and outages can cause failures. No market data or test ledgers are checked in.

See [design and acceptance plan](docs/design.md) and [methods, coverage and gaps](docs/status.md). MIT for original code. The build generates third-party notices and includes them in the app. Charts use [TradingView Lightweight Charts](https://www.tradingview.com/lightweight-charts/).
