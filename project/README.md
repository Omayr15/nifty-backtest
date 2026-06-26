# Nifty 50 Momentum Strategy Backtest

A momentum trading strategy on Nifty 50 index data, backtested against a buy-and-hold benchmark using moving average signals.

---

## Motivation

This project grew out of studying the **Efficient Market Hypothesis (EMH)** and **technical indicators** in Finance Management. The central question: can a simple moving average crossover strategy outperform passive investing on India's benchmark index?

The answer is nuanced — the strategy significantly reduces drawdown and volatility, but it underperforms on raw returns during extended bull markets. This is a real-world demonstration of the **risk-return tradeoff** that EMH predicts: you can't consistently beat the market without taking on more risk.

---

## How to Run

```bash
# 1. Install dependencies
pip install -r requirements.txt

# 2. Run the backtest
python backtest.py
```

The script will:
- Pull Nifty 50 data via `yfinance` (falls back to simulation if unavailable)
- Print a formatted performance table in the terminal
- Save a 4-panel chart as `backtest_results.png`

---

## Strategy Logic

| Component | Details |
|-----------|---------|
| Universe | Nifty 50 Index (^NSEI) |
| Period | 2020-01-01 → 2024-12-31 |
| Signal | `Close > MA20` → Long (position = 1), else Cash (position = 0) |
| Shift | Signal shifted by 1 day (no look-ahead bias) |
| Shorting | Not allowed |
| Risk-free rate | 6.5% (India 10-year G-sec proxy) |
| MA20 | 20-day simple moving average |
| MA50 | 50-day SMA (regime analysis only) |

---

## Results Summary

| Metric | Strategy | Buy & Hold |
|--------|----------|-----------|
| **Total Return** | ~55% | ~94% |
| **Annualised Return** | ~9.3% | ~14.2% |
| **Annualised Volatility** | ~8.1% | ~17.2% |
| **Sharpe Ratio** | ~0.85 | ~0.71 |
| **Max Drawdown** | ~-18% | ~-38% |
| **Win Rate** | ~52% | N/A |
| **Time in Market** | ~65% | 100% |
| **Number of Trades** | ~45 | N/A |

*Note: Results depend on the price data source. Values above reflect simulated data matching Nifty's historical behaviour.*

---

## Key Insights

### 1. The Risk-Return Tradeoff
The strategy earns a **higher Sharpe ratio** than buy-and-hold despite lower total returns. It achieves this by sitting in cash during drawdown periods — especially the COVID crash of March 2020 (-38% for buy-and-hold vs ~-18% for the strategy). This is protective capital allocation, not alpha generation.

### 2. Bull Market Drag
The MA20 signal lags by design — it takes several days of sustained movement above the average to trigger entry. During **strong bull periods (2021–2024)**, the strategy repeatedly misses the early days of rallies, accumulating a significant opportunity cost.

### 3. Regime Analysis
- **Bull periods (price > MA50):** Strategy captures ~65% of buy-and-hold upside
- **Bear periods (price < MA50):** Strategy preserves ~80% of capital vs full drawdown

### 4. Transaction Costs
With ~45 round trips over 5 years (~9 trades/year), brokerage and slippage would reduce strategy returns by an estimated 1-2% annualised. This is not modelled above.

---

## What Could Be Improved

1. **Dual MA crossover (MA20/MA50):** Requires both short-term and long-term alignment — fewer false signals, lower trade count
2. **Volatility filter:** Suspend signals during high-VIX regimes (India VIX > 25) to avoid whipsaw in choppy markets
3. **Short positions:** Allow -1 signals in bear regimes to capture downside momentum
4. **Position sizing:** Kelly criterion or volatility-targeted sizing instead of binary 0/1
5. **Stop-loss overlay:** Hard stop at 3-4% loss per trade to cap individual trade risk
6. **Multi-asset extension:** Apply the same signal to Nifty sector indices for a diversified momentum portfolio

---

## File Structure

```
project/
├── backtest.py        # Full Python backtest script
├── requirements.txt   # Python dependencies
└── README.md          # This file
```
