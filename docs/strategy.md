# GSA strategy research

## What is being compared

Every run starts with a hypothetical $100,000 in the selected DEMO mix. All paths use the same USD observations. No broker account or simulator order is involved. The original DEMO buy-and-hold chart remains available. A year in the sample selector means 252 matched US sessions. Annualized growth uses elapsed calendar days divided by 365.2425.

* **Hold** keeps the original fractional units with distributions reinvested. Weights drift.
* **Rebalance** resets holdings to the chosen starting percentages every 21 sessions.
* **Active** uses the same schedule and the same costs, then changes the target weights according to the rule below.
* **75% hold** invests 75% in the selected mix and 25% in additional BIL. This is a simple lower-exposure control. It does not target an exact volatility match.
* **60/40** buys 60% SPY and 40% IEF. SPY, QQQ and BIL are also standalone total-return comparisons. Optional QQQ and sector histories may be unavailable.

## Trading rule

The initial transition is at the starting close. At every rebalance, compare each non-bill instrument’s 126-session adjusted return with BIL and halve its base weight when it trails. Calculate daily returns at fixed base weights over 20 sessions. Multiply the non-bill weights by the smaller of one and 10% divided by the annualized sample standard deviation. Leave the scale at one if volatility is zero. Transfer all remaining capital to BIL. There are no shorts or leverage.

Every signal ends at the previous close and needs 127 prior price observations. Execution uses the next close. Weekends enter bitcoin returns at the next US session. Bitcoin is marked at UTC day end, several hours after US ETF closes. This is a daily pricing approximation. All historical data comes from the existing Yahoo Finance feed. Gaps against SPY invalidate affected periods. Distribution adjustments can be revised by the provider.

All strategies start invested, so common initial purchases and ending liquidation are excluded. Every change in active or rebalanced holdings incurs 1 basis point of commission and 4 basis points of slippage on each side. Bitcoin slippage is 24 basis points. The solver sizes holdings to post-cost capital. These are model assumptions. Taxes, bid depth, partial fills, management fees outside the funds, and actual broker commissions are outside the model. Terminal drag includes foregone compounding. One-way turnover is half of gross buys and sells divided by average NAV and elapsed years.

BENCH delays the first transition by each possible offset from zero through 20 sessions. The portfolios stay in the initial mix while waiting, then rebalance every 21 sessions. The start, end and passive comparison remain unchanged. The 21 tests overlap.

## Interpreting the windows

PERF uses continuous holdings from inception of the selected sample. MTD, QTD and YTD begin at the previous period’s final trading close. Annual returns cover actual displayed dates. A partial first or last year is possible.

PRES compares active and passive returns over the passive portfolio’s deepest drawdown dates. The independent maximum drawdowns in the top bar may occur at different times. Loss avoided is the difference in the negative portions of returns per $100,000 at the start of each window. It can be negative. Dollar differences in rallies measure participation. DD counts sessions from peak to recovery or the final session for an open episode.

Fresh event windows start at the original mix, charge the first transition and start a new schedule. A fresh replay implicitly allows a rebalance at the chosen event boundary. Continuous event windows use a fixed December 3, 2018 inception for both strategies, regardless of the sample selector, to carry existing positions and the normal schedule through the same dates. Returns normalize both NAVs at the window start. Either history may become unavailable as the rolling vendor history advances. Windows overlap and should never be summed. Instantaneous shocks in STRESS are illustrative price assumptions applied to ending weights with no trading responses.

## Attribution and risk

P&L uses average cost in USD. The difference between adjusted total returns and split-adjusted price returns estimates distributions. Reinvestment adds to cost basis. Fund distributions may include gains or return of capital. The bond category combines IEF, HYG and BIL. Currency moves are embedded in USD instrument prices. There is no separate currency exchange. Dollar attribution reconciles realized price changes, unrealized price changes, distributions and trading expenses.

ATTR estimates the SPY sleeve’s sector contributions using a full-sample least-squares fit of daily SPY total returns against eleven sector ETFs. Fitted weights are nonnegative and sum to one. The residual reconciles the estimates to gross SPY gains. The fit is descriptive only. Trading decisions have no access to it.

EFF uses daily excess returns over BIL for the Sharpe and Sortino ratios. Downside deviation uses all observations with positive excess returns clipped to zero. Alpha and beta regress excess returns against excess hold returns. Alpha is the daily intercept times 252. The information ratio uses annualized mean excess performance over hold divided by annualized tracking error. Capture compares summed returns on positive or negative hold days. Calmar divides CAGR by the absolute maximum drawdown.

EXPOSURE uses realized daily portfolio returns with drifting weights. DEMO’s historical volatility assumes fixed starting weights every day, so the estimates can differ. Variance contributions use covariance between daily dollar returns scaled by starting daily NAV and net portfolio returns, divided by portfolio variance. Costs explain any residual. Daily VaR and expected shortfall use historical losses. MC uses simulated annual returns.

## Simulation and limitations

MC uses the same seeded circular blocks of 10 paired sessions as DEMO for 10,000 paths of 252 sessions. Both portfolios receive identical moves. Active starts with the latest historical signal window and recomputes signals on each simulated path. The paired tail statistic measures active minus hold on the 500 lowest hold outcomes. The two standalone worst-5% means select separate sets of outcomes. These are conditional simulated frequencies. WEALTH is a separate constant-rate calculation with end-of-month flows and annual inflation. It tracks failed withdrawals without borrowing.

The asset universe and strategy assumptions were chosen with knowledge of historical market episodes. This is retrospective analysis. It has no independent live or forward validation. An improvement in drawdown by itself cannot demonstrate additional investment skill. Compare net terminal value, passive lower-risk alternatives, schedule sensitivity and costs together.

Run `npm run verify` and `npm run qa:strategy` to regenerate the ignored local report and screenshots. The strategy test uses an isolated local database, checks passive parity against DEMO and checks that no account or event state changed.
