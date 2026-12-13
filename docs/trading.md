# Broker trading in GSA 0.3

**Development build.** Live routes can transmit real orders. An Alpaca paper snapshot was verified. Order routing was tested with local fixtures. Broker acceptance, entitlements, settlement, real fills and reconnection across actual sessions remain unverified. Start with an isolated broker test account and compare each state in the broker's own interface. Keep direct broker access available.

## Connection requirements

Open **Execution → Broker** or run **NVDA TRADE** in the Mac app. Connect one account at a time. The native dialog accepts session credentials. Live broker credentials stay in memory. The optional Alpaca Paper data keys are stored separately in the login Keychain and can be reused for a paper connection after native confirmation. Disconnect to clear the active client. Removing saved keys does not disconnect an existing broker session. There is no automatic login, cross-project sharing or broker endpoint on the browser service.

| Route | What to have locally | Scope |
|---|---|---|
| IBKR | An eligible individual U or DU account, a running authenticated TWS or IB Gateway session, a standard local socket port and tick-by-tick bid/ask access. Reserve client ID 73. Verify USD base and brokerage permissions. | [TWS API](https://www.interactivebrokers.com/docs/tws-api/doc/download-tws) through the third-party @stoqey/ib client. Accepts ports 7496, 7497, 4001 or 4002. Requires a unique USD stock contract on an allowed US primary exchange, SMART routing and verified Eastern liquid hours. Canadian marketplaces excluded under [IB Canada restrictions](https://www.interactivebrokers.com/support/faq/content/use-api-canada-73525898). |
| Alpaca Paper | Separate paper key ID and secret | [Paper API](https://docs.alpaca.markets/us/docs/paper-trading) and IEX quotes. |
| Alpaca Live | Eligible active USD account, live trading key ID and secret with data access | [Trading API](https://docs.alpaca.markets/us/docs/orders-at-alpaca) and [latest IEX quotes](https://docs.alpaca.markets/us/reference/stocklatestquotes-1). IEX represents one venue. |
| Questrade | Account number, access token and official API server origin from the broker | Read-only positions and USD balances. Costs use each listing's currency. Reconnect after expiry. [Questrade restricts order execution to partner developers](https://developer.questrade.com/home?language=en). |

Massive is optional chart data. The order service ignores chart prices, forecasts, local portfolios and simulator permissions. The broker connects disarmed. Approve the account limits to enable order review. The broker credentials themselves may carry wider permissions. The GSA arming gate controls only orders submitted through this app.

## Order lifecycle

1. Compare account suffix, route, currency, positions and working orders against the broker. Avoid simultaneous trading elsewhere. Read the full account in the native approval dialog. Any existing working order blocks a new order.
2. Set the maximum order, position value, daily gross turnover and drawdown in whole USD. Enter the allowed symbols separated by commas. Review arming. A native confirmation allows manual order review on that account for at most 15 minutes.
3. Enter a US symbol, buy or sell, whole shares and a USD limit. **Get bid / ask** retrieves a broker quote. Click either price to copy it. Day limits can rest. Immediate-or-cancel attempts immediate execution and cancels the remainder where supported. Broker or venue rejection is possible. No shorting, leverage sizing, unbounded market orders, options or extended hours.
4. **Review** refreshes balances, working orders, fills, permission checks and quotes. Verify the side, shares, limit, duration and account in the Mac dialog. **Submit order** can move real money. Reviews expire after 30 seconds. The service checks again before persisting an intent and transmitting it.
5. Inspect **Orders**, **Positions** and **Audit**. A request alone proves no fill. The audit records average fill and signed execution cost in basis points relative to the submission midpoint, excluding commissions. Refresh manually or allow roughly 15–20 seconds for automatic updates. Asynchronous broker reports may arrive later.
6. **Cancel** requests cancellation of an active GSA order. Fills can occur during cancellation. Once cancellation and holdings reconcile, select that symbol and **Revise** to load the unfilled quantity for a separately reviewed new order. Use the broker directly for external orders, unexpected responses, lost connectivity or unavailable controls.

**Stop trading** persists across restarts and disarms execution. It leaves resting orders at the broker and holdings intact. Review each remaining order for cancellation. Releasing the stop requires confirmation and leaves the account disarmed. The local simulator has a separate halt. Disconnecting, quitting, sleeping or losing network access can interrupt monitoring while broker orders continue to fill.

## Checks and limitations

- Quotes must be at most five seconds old, at least USD 1, with a spread within 50 basis points of bid. The limit must be within 2% of midpoint. A midpoint move over 50 basis points between review and submission invalidates the ticket. Tick access and clocks matter.
- Buy capacity uses account buying power and cash with a reserve of at least USD 5 or 0.5% of estimated value. IBKR requires [settled cash and available funds](https://www.interactivebrokers.com/docs/tws-api/doc/accounts/summary). Alpaca deducts reported current-day gross sale proceeds from cash as a conservative estimate. This cannot independently establish full settlement. Broker data can lag and permissions remain subject to the broker.
- Drawdown is measured from the highest account equity GSA observed that New York day. Deposits, withdrawals and missed observations can affect it. Turnover uses broker-reported executions and estimated order value. Limits are pre-trade checks. They cannot guarantee losses or final valuation. IBKR history depends on TWS settings and session visibility. Truncated Alpaca fills, missing receipts or mismatched positions block new orders.
- A unique reference is stored before submission. Reconnect to reconcile against broker history after an interruption. GSA never automatically resubmits. A missing receipt can keep the account blocked if history is unavailable. Check the broker directly and preserve the ledger for investigation.
- Live trading credentials are held in process memory only. The local SQLite ledger contains order details, hashed account identifiers and audit history. Use an appropriately secured Mac user profile. There is no independent security certification, unattended execution or background broker service after quit.
- Run `npm run check`, `npm test`, `npm run desktop`, `npm run qa:native` and `npm run qa`. The native test runs a temporary copy with an in-memory venue, isolated storage and a test interface. Browser QA uses public market data.
