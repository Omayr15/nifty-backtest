"""
Nifty 50 Momentum Strategy Backtest
=====================================
Uses a 20-day moving average signal to decide when to be long or in cash.
Benchmarked against a simple buy-and-hold strategy.

How to run:
    pip install -r requirements.txt
    python backtest.py
"""

import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import matplotlib.dates as mdates
from datetime import datetime
import warnings
warnings.filterwarnings("ignore")

# ─────────────────────────────────────────────
# 1. DATA LOADING
# ─────────────────────────────────────────────

def load_nifty_data(start="2020-01-01", end="2024-12-31"):
    """
    Attempt to load Nifty 50 data via yfinance.
    Falls back to a realistic simulation if yfinance is unavailable.
    """
    try:
        import yfinance as yf
        ticker = yf.Ticker("^NSEI")
        df = ticker.history(start=start, end=end)
        if df.empty:
            raise ValueError("No data returned from yfinance")
        df = df[["Close"]].copy()
        df.index = pd.to_datetime(df.index).tz_localize(None)
        print("✓ Loaded Nifty 50 data from yfinance")
        return df
    except Exception as e:
        print(f"⚠  yfinance unavailable ({e}). Using simulated data.")
        return simulate_nifty_data(start, end)


def simulate_nifty_data(start="2020-01-01", end="2024-12-31"):
    """
    Simulates realistic Nifty 50 price data (2020-2024):
    - Starts ~12,000, ends ~24,000
    - Includes COVID crash in March 2020
    - ~17% annualised volatility
    """
    np.random.seed(42)
    dates = pd.bdate_range(start=start, end=end)

    # Key price anchors (approximate historical Nifty 50 levels)
    anchors = {
        "2020-01-02": 12182,
        "2020-03-23": 7511,   # COVID crash low
        "2020-12-31": 13981,
        "2021-12-31": 17354,
        "2022-06-17": 15183,  # bear dip
        "2022-12-30": 18105,
        "2023-12-29": 21731,
        "2024-12-31": 23644,
    }

    anchor_dates = pd.to_datetime(list(anchors.keys()))
    anchor_prices = np.array(list(anchors.values()), dtype=float)

    # Cubic-spline interpolation between anchors
    from scipy import interpolate as sci_interp
    date_nums = (anchor_dates - pd.Timestamp("2020-01-01")).days.values.astype(float)
    all_nums = (dates - pd.Timestamp("2020-01-01")).days.values.astype(float)
    cs = sci_interp.CubicSpline(date_nums, np.log(anchor_prices))
    trend = np.exp(cs(all_nums))

    # Add realistic noise (~17% annualised vol = ~1.07% daily)
    daily_vol = 0.17 / np.sqrt(252)
    noise_returns = np.random.normal(0, daily_vol, len(dates))
    noise_factor = np.cumprod(1 + noise_returns)
    # Anchor the noise to start at 1
    noise_factor /= noise_factor[0]

    prices = trend * (noise_factor / noise_factor[0])

    df = pd.DataFrame({"Close": prices}, index=dates)
    print("✓ Generated simulated Nifty 50 data (2020-2024)")
    return df


# ─────────────────────────────────────────────
# 2. STRATEGY LOGIC
# ─────────────────────────────────────────────

def compute_strategy(df: pd.DataFrame, ma_short=20, ma_long=50):
    """
    Momentum strategy:
    - MA20: 20-day simple moving average
    - MA50: 50-day simple moving average (used for regime analysis only)
    - Signal: close > MA20 → 1 (long), else 0 (cash)
    - Signal shifted by 1 day to avoid look-ahead bias
    - No shorting
    """
    df = df.copy()

    # Moving averages
    df["MA20"] = df["Close"].rolling(window=ma_short).mean()
    df["MA50"] = df["Close"].rolling(window=ma_long).mean()

    # Raw signal (without shift to avoid look-ahead)
    df["Raw_Signal"] = (df["Close"] > df["MA20"]).astype(int)

    # Shift by 1 day — trade based on yesterday's signal
    df["Signal"] = df["Raw_Signal"].shift(1).fillna(0).astype(int)

    # Daily returns of the index
    df["BH_Return"] = df["Close"].pct_change()

    # Strategy return = signal × index return
    df["Strat_Return"] = df["Signal"] * df["BH_Return"]

    # Drop rows where we can't compute MA20
    df.dropna(subset=["MA20"], inplace=True)

    # Cumulative portfolio value (starting at 1)
    df["BH_Cumulative"] = (1 + df["BH_Return"]).cumprod()
    df["Strat_Cumulative"] = (1 + df["Strat_Return"]).cumprod()

    # Drawdown calculation
    df["BH_Peak"] = df["BH_Cumulative"].cummax()
    df["Strat_Peak"] = df["Strat_Cumulative"].cummax()
    df["BH_Drawdown"] = (df["BH_Cumulative"] - df["BH_Peak"]) / df["BH_Peak"]
    df["Strat_Drawdown"] = (df["Strat_Cumulative"] - df["Strat_Peak"]) / df["Strat_Peak"]

    # Trade signals (entries/exits)
    df["Trade"] = df["Signal"].diff()

    return df


# ─────────────────────────────────────────────
# 3. PERFORMANCE METRICS
# ─────────────────────────────────────────────

RISK_FREE_RATE = 0.065  # India 10-year G-sec proxy (~6.5%)
TRADING_DAYS = 252


def annualised_return(cumulative_series: pd.Series) -> float:
    """Geometric annualised return from cumulative series."""
    total = cumulative_series.iloc[-1] - 1
    years = len(cumulative_series) / TRADING_DAYS
    return (1 + total) ** (1 / years) - 1


def annualised_volatility(return_series: pd.Series) -> float:
    """Annualised standard deviation of daily returns."""
    return return_series.std() * np.sqrt(TRADING_DAYS)


def sharpe_ratio(return_series: pd.Series, rf=RISK_FREE_RATE) -> float:
    """Annualised Sharpe ratio using daily risk-free rate."""
    rf_daily = rf / TRADING_DAYS
    excess = return_series - rf_daily
    if excess.std() == 0:
        return 0.0
    return (excess.mean() / excess.std()) * np.sqrt(TRADING_DAYS)


def max_drawdown(drawdown_series: pd.Series) -> float:
    """Maximum drawdown (most negative value in drawdown series)."""
    return drawdown_series.min()


def win_rate(strat_returns: pd.Series, signal: pd.Series) -> float:
    """Fraction of active (in-market) days with positive returns."""
    active = strat_returns[signal == 1]
    if len(active) == 0:
        return 0.0
    return (active > 0).sum() / len(active)


def count_trades(df: pd.DataFrame) -> int:
    """Number of completed buy→sell round trips."""
    entries = (df["Trade"] == 1).sum()
    return int(entries)


def time_in_market(signal: pd.Series) -> float:
    """Fraction of days the strategy was long."""
    return signal.mean()


def monthly_returns(strat_returns: pd.Series, bh_returns: pd.Series) -> pd.DataFrame:
    """Compound returns by calendar month."""
    strat_monthly = strat_returns.resample("ME").apply(lambda x: (1 + x).prod() - 1)
    bh_monthly = bh_returns.resample("ME").apply(lambda x: (1 + x).prod() - 1)
    return pd.DataFrame({"Strategy": strat_monthly, "Buy & Hold": bh_monthly})


def regime_analysis(df: pd.DataFrame) -> pd.DataFrame:
    """
    Compare strategy vs buy-and-hold returns in:
    - Bull periods: price > MA50
    - Bear periods: price < MA50
    """
    bull = df[df["Close"] > df["MA50"]]
    bear = df[df["Close"] <= df["MA50"]]

    results = {
        "Regime": ["Bull (Price > MA50)", "Bear (Price < MA50)"],
        "Strategy Return": [
            bull["Strat_Return"].sum() * 100,
            bear["Strat_Return"].sum() * 100,
        ],
        "Buy & Hold Return": [
            bull["BH_Return"].sum() * 100,
            bear["BH_Return"].sum() * 100,
        ],
        "Days": [len(bull), len(bear)],
    }
    return pd.DataFrame(results)


# ─────────────────────────────────────────────
# 4. REPORTING
# ─────────────────────────────────────────────

def print_results(df: pd.DataFrame) -> None:
    """Print a formatted performance summary table to terminal."""
    strat_r = df["Strat_Return"]
    bh_r = df["BH_Return"]

    metrics = {
        "Total Return": (
            f"{(df['Strat_Cumulative'].iloc[-1] - 1) * 100:.2f}%",
            f"{(df['BH_Cumulative'].iloc[-1] - 1) * 100:.2f}%",
        ),
        "Annualised Return": (
            f"{annualised_return(df['Strat_Cumulative']) * 100:.2f}%",
            f"{annualised_return(df['BH_Cumulative']) * 100:.2f}%",
        ),
        "Annualised Volatility": (
            f"{annualised_volatility(strat_r) * 100:.2f}%",
            f"{annualised_volatility(bh_r) * 100:.2f}%",
        ),
        "Sharpe Ratio": (
            f"{sharpe_ratio(strat_r):.3f}",
            f"{sharpe_ratio(bh_r):.3f}",
        ),
        "Max Drawdown": (
            f"{max_drawdown(df['Strat_Drawdown']) * 100:.2f}%",
            f"{max_drawdown(df['BH_Drawdown']) * 100:.2f}%",
        ),
        "Win Rate": (
            f"{win_rate(strat_r, df['Signal']) * 100:.2f}%",
            "N/A",
        ),
        "Time in Market": (
            f"{time_in_market(df['Signal']) * 100:.2f}%",
            "100.00%",
        ),
        "Number of Trades": (
            f"{count_trades(df)}",
            "N/A",
        ),
    }

    col_w = 26
    print("\n" + "=" * (col_w * 3 + 4))
    print(f"  {'METRIC':<{col_w}} {'STRATEGY':>{col_w}} {'BUY & HOLD':>{col_w}}")
    print("=" * (col_w * 3 + 4))
    for metric, (strat_val, bh_val) in metrics.items():
        print(f"  {metric:<{col_w}} {strat_val:>{col_w}} {bh_val:>{col_w}}")
    print("=" * (col_w * 3 + 4))

    print("\n── REGIME ANALYSIS ──────────────────────────────────")
    regime = regime_analysis(df)
    print(regime.to_string(index=False))

    print("\n── MONTHLY RETURNS (last 12 months) ─────────────────")
    monthly = monthly_returns(strat_r, bh_r)
    print((monthly.tail(12) * 100).round(2).to_string())
    print()


# ─────────────────────────────────────────────
# 5. CHARTS
# ─────────────────────────────────────────────

def plot_results(df: pd.DataFrame) -> None:
    """Generate a 4-panel chart and save to backtest_results.png."""
    fig, axes = plt.subplots(2, 2, figsize=(16, 10))
    fig.suptitle(
        "Nifty 50 Momentum Strategy Backtest (2020–2024)",
        fontsize=16,
        fontweight="bold",
    )

    # 1. Cumulative returns
    ax1 = axes[0, 0]
    ax1.plot(df.index, (df["Strat_Cumulative"] - 1) * 100, label="Strategy (MA20)", color="#2563EB", lw=2)
    ax1.plot(df.index, (df["BH_Cumulative"] - 1) * 100, label="Buy & Hold", color="#16A34A", lw=2, ls="--")
    ax1.set_title("Cumulative Returns (%)")
    ax1.legend()
    ax1.grid(True, alpha=0.3)
    ax1.xaxis.set_major_formatter(mdates.DateFormatter("%Y"))

    # 2. Drawdown
    ax2 = axes[0, 1]
    ax2.fill_between(df.index, df["Strat_Drawdown"] * 100, 0, label="Strategy", alpha=0.7, color="#EF4444")
    ax2.fill_between(df.index, df["BH_Drawdown"] * 100, 0, label="Buy & Hold", alpha=0.4, color="#F97316")
    ax2.set_title("Drawdown (%)")
    ax2.legend()
    ax2.grid(True, alpha=0.3)
    ax2.xaxis.set_major_formatter(mdates.DateFormatter("%Y"))

    # 3. Monthly returns (strategy)
    monthly = monthly_returns(df["Strat_Return"], df["BH_Return"])
    ax3 = axes[1, 0]
    colors = ["#16A34A" if v >= 0 else "#EF4444" for v in monthly["Strategy"]]
    ax3.bar(range(len(monthly)), monthly["Strategy"] * 100, color=colors)
    ax3.set_title("Strategy Monthly Returns (%)")
    ax3.set_xticks(range(0, len(monthly), 6))
    ax3.set_xticklabels(
        [str(d.year) for d in monthly.index[::6]], rotation=45
    )
    ax3.axhline(0, color="black", lw=0.8)
    ax3.grid(True, alpha=0.3, axis="y")

    # 4. Price + MA signals
    ax4 = axes[1, 1]
    ax4.plot(df.index, df["Close"], label="Nifty 50", color="#1E293B", lw=1.2, alpha=0.8)
    ax4.plot(df.index, df["MA20"], label="MA20", color="#2563EB", lw=1.2, ls="--")
    ax4.plot(df.index, df["MA50"], label="MA50", color="#DC2626", lw=1.2, ls=":")
    # Shade periods when strategy is long
    in_market = df["Signal"] == 1
    ax4.fill_between(df.index, df["Close"].min(), df["Close"].max(),
                     where=in_market, alpha=0.1, color="#16A34A", label="In Market")
    ax4.set_title("Price + Moving Averages")
    ax4.legend(fontsize=8)
    ax4.grid(True, alpha=0.3)
    ax4.xaxis.set_major_formatter(mdates.DateFormatter("%Y"))

    plt.tight_layout()
    plt.savefig("backtest_results.png", dpi=150, bbox_inches="tight")
    print("✓ Chart saved to backtest_results.png")
    plt.show()


# ─────────────────────────────────────────────
# 6. MAIN
# ─────────────────────────────────────────────

if __name__ == "__main__":
    print("=" * 60)
    print("  Nifty 50 Momentum Strategy Backtest")
    print("  Period: 2020-01-01 → 2024-12-31")
    print("  Signal: Close > MA20 (shifted 1 day, no shorting)")
    print("  Risk-free rate: 6.5% (India G-sec)")
    print("=" * 60)

    # Load data
    df_raw = load_nifty_data(start="2020-01-01", end="2024-12-31")

    # Compute strategy
    df = compute_strategy(df_raw)

    # Print results table
    print_results(df)

    # Plot charts
    try:
        plot_results(df)
    except Exception as e:
        print(f"⚠  Could not display charts: {e}")
