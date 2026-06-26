import { Router, type IRouter } from "express";
import Groq from "groq-sdk";
import YahooFinance from "yahoo-finance2";
import {
  GetBacktestSummaryResponse,
  GetCumulativeReturnsResponse,
  GetDrawdownResponse,
  GetMonthlyReturnsResponse,
  GetRegimeAnalysisResponse,
  GetTradesResponse,
  GetAiAnalysisResponse,
} from "@workspace/api-zod";

const yahooFinance = new YahooFinance();

const router: IRouter = Router();

/* -------------------------------------------------------
 * Real Nifty 50 (^NSEI) data via Yahoo Finance
 * Period: 2020-01-01 → 2024-12-31
 * Strategy: MA20 crossover, long-only, 1-day signal lag
 * -------------------------------------------------------*/

interface DayRow {
  date: string;
  price: number;
  ma20: number | null;
  ma50: number | null;
  signal: number;       // 1=long, 0=cash (shifted 1 day)
  dailyReturn: number;  // index daily return
  stratReturn: number;  // strategy daily return
}

interface BacktestResult {
  rows: DayRow[];
  summary: ReturnType<typeof GetBacktestSummaryResponse.parse>;
  cumulativeReturns: ReturnType<typeof GetCumulativeReturnsResponse.parse>;
  drawdown: ReturnType<typeof GetDrawdownResponse.parse>;
  monthlyReturns: ReturnType<typeof GetMonthlyReturnsResponse.parse>;
  regimeAnalysis: ReturnType<typeof GetRegimeAnalysisResponse.parse>;
  trades: ReturnType<typeof GetTradesResponse.parse>;
}

let cachedResult: BacktestResult | null = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

async function fetchAndCompute(): Promise<BacktestResult> {
  const now = Date.now();
  if (cachedResult && now - cacheTimestamp < CACHE_TTL_MS) {
    return cachedResult;
  }

  /* ---------- 1. Fetch raw data from Yahoo Finance ---------- */
  const raw = await yahooFinance.historical("^NSEI", {
    period1: "2020-01-01",
    period2: "2024-12-31",
    interval: "1d",
  });

  // Sort ascending, filter rows with valid close
  const sorted = raw
    .filter((r) => r.close != null && r.close > 0)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const closes = sorted.map((r) => r.close as number);
  const dates = sorted.map((r) => r.date.toISOString().split("T")[0]);
  const n = closes.length;

  /* ---------- 2. Compute MAs ---------- */
  function sma(arr: number[], period: number, i: number): number | null {
    if (i < period - 1) return null;
    let sum = 0;
    for (let k = i - period + 1; k <= i; k++) sum += arr[k];
    return sum / period;
  }

  const ma20 = closes.map((_, i) => sma(closes, 20, i));
  const ma50 = closes.map((_, i) => sma(closes, 50, i));

  /* ---------- 3. Raw signal (1 if close > MA20, else 0) ---------- */
  const rawSignal = closes.map((c, i) =>
    ma20[i] !== null ? (c > ma20[i]! ? 1 : 0) : 0
  );

  /* ---------- 4. Shift signal by 1 day (no look-ahead) ---------- */
  const signal = [0, ...rawSignal.slice(0, n - 1)];

  /* ---------- 5. Daily returns ---------- */
  const dailyReturn = closes.map((c, i) =>
    i === 0 ? 0 : (c - closes[i - 1]) / closes[i - 1]
  );
  const stratReturn = dailyReturn.map((r, i) => r * signal[i]);

  /* ---------- 6. Build row array ---------- */
  const rows: DayRow[] = dates.map((date, i) => ({
    date,
    price: closes[i],
    ma20: ma20[i],
    ma50: ma50[i],
    signal: signal[i],
    dailyReturn: dailyReturn[i],
    stratReturn: stratReturn[i],
  }));

  /* ---------- 7. Cumulative returns ---------- */
  const cumulativeReturns: ReturnType<typeof GetCumulativeReturnsResponse.parse> = [];
  let stratCum = 1;
  let bhCum = 1;
  for (const row of rows) {
    stratCum *= 1 + row.stratReturn;
    bhCum *= 1 + row.dailyReturn;
    cumulativeReturns.push({
      date: row.date,
      strategy: parseFloat(((stratCum - 1) * 100).toFixed(4)),
      buyHold: parseFloat(((bhCum - 1) * 100).toFixed(4)),
      price: parseFloat(row.price.toFixed(2)),
    });
  }

  /* ---------- 8. Drawdown ---------- */
  const drawdown: ReturnType<typeof GetDrawdownResponse.parse> = [];
  let stratPeak = 1;
  let bhPeak = 1;
  let stratCum2 = 1;
  let bhCum2 = 1;
  for (const row of rows) {
    stratCum2 *= 1 + row.stratReturn;
    bhCum2 *= 1 + row.dailyReturn;
    stratPeak = Math.max(stratPeak, stratCum2);
    bhPeak = Math.max(bhPeak, bhCum2);
    drawdown.push({
      date: row.date,
      strategyDrawdown: parseFloat((((stratCum2 - stratPeak) / stratPeak) * 100).toFixed(4)),
      buyHoldDrawdown: parseFloat((((bhCum2 - bhPeak) / bhPeak) * 100).toFixed(4)),
    });
  }

  /* ---------- 9. Summary stats ---------- */
  const RISK_FREE = 6.5; // Indian 10yr approx
  const tradingDays = rows.length;
  const years = tradingDays / 252;

  const stratReturns = rows.map((r) => r.stratReturn);
  const bhReturns = rows.map((r) => r.dailyReturn);

  function mean(arr: number[]) {
    return arr.reduce((a, b) => a + b, 0) / arr.length;
  }
  function stddev(arr: number[]) {
    const m = mean(arr);
    return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / arr.length);
  }

  const stratTotalReturn = (stratCum2 - 1) * 100;
  const bhTotalReturn = (bhCum2 - 1) * 100;
  const stratAnn = (Math.pow(stratCum2, 1 / years) - 1) * 100;
  const bhAnn = (Math.pow(bhCum2, 1 / years) - 1) * 100;
  const stratVol = stddev(stratReturns) * Math.sqrt(252) * 100;
  const bhVol = stddev(bhReturns) * Math.sqrt(252) * 100;
  const stratSharpe = (stratAnn - RISK_FREE) / stratVol;
  const bhSharpe = (bhAnn - RISK_FREE) / bhVol;
  const stratMaxDD = Math.min(...drawdown.map((d) => d.strategyDrawdown));
  const bhMaxDD = Math.min(...drawdown.map((d) => d.buyHoldDrawdown));

  const activeDays = rows.filter((r) => r.signal === 1);
  const timeInMarket = (activeDays.length / tradingDays) * 100;
  const winDays = activeDays.filter((r) => r.stratReturn > 0).length;
  const winRate = activeDays.length > 0 ? (winDays / activeDays.length) * 100 : 0;

  /* ---------- 10. Trade list ---------- */
  const trades: ReturnType<typeof GetTradesResponse.parse> = [];
  let entryPrice: number | null = null;
  let entryDate: string | null = null;
  let entryIdx = -1;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const prevSignal = i > 0 ? rows[i - 1].signal : 0;

    if (row.signal === 1 && prevSignal === 0) {
      // BUY
      entryPrice = row.price;
      entryDate = row.date;
      entryIdx = i;
      trades.push({ date: row.date, action: "BUY", price: parseFloat(row.price.toFixed(2)), pnl: null, daysHeld: null });
    } else if (row.signal === 0 && prevSignal === 1 && entryPrice !== null) {
      // SELL
      const pnl = ((row.price - entryPrice) / entryPrice) * 100;
      const daysHeld = i - entryIdx;
      trades.push({ date: row.date, action: "SELL", price: parseFloat(row.price.toFixed(2)), pnl: parseFloat(pnl.toFixed(4)), daysHeld });
      entryPrice = null;
      entryDate = null;
      entryIdx = -1;
    }
  }

  // Close open position at end if still long
  if (entryPrice !== null && entryIdx >= 0) {
    const lastRow = rows[rows.length - 1];
    const pnl = ((lastRow.price - entryPrice) / entryPrice) * 100;
    const daysHeld = rows.length - 1 - entryIdx;
    trades.push({ date: lastRow.date, action: "SELL", price: parseFloat(lastRow.price.toFixed(2)), pnl: parseFloat(pnl.toFixed(4)), daysHeld });
  }

  const numberOfTrades = trades.filter((t) => t.action === "BUY").length;

  const summary = GetBacktestSummaryResponse.parse({
    strategyTotalReturn: parseFloat(stratTotalReturn.toFixed(2)),
    buyHoldTotalReturn: parseFloat(bhTotalReturn.toFixed(2)),
    strategyAnnualizedReturn: parseFloat(stratAnn.toFixed(2)),
    buyHoldAnnualizedReturn: parseFloat(bhAnn.toFixed(2)),
    strategyVolatility: parseFloat(stratVol.toFixed(2)),
    buyHoldVolatility: parseFloat(bhVol.toFixed(2)),
    strategySharpe: parseFloat(stratSharpe.toFixed(2)),
    buyHoldSharpe: parseFloat(bhSharpe.toFixed(2)),
    strategyMaxDrawdown: parseFloat(stratMaxDD.toFixed(2)),
    buyHoldMaxDrawdown: parseFloat(bhMaxDD.toFixed(2)),
    winRate: parseFloat(winRate.toFixed(2)),
    timeInMarket: parseFloat(timeInMarket.toFixed(2)),
    numberOfTrades,
    riskFreeRate: RISK_FREE,
    dataStartDate: dates[0],
    dataEndDate: dates[dates.length - 1],
  });

  /* ---------- 11. Monthly returns ---------- */
  const monthMap: Record<string, { stratProd: number; bhProd: number }> = {};
  for (const row of rows) {
    const month = row.date.slice(0, 7);
    if (!monthMap[month]) monthMap[month] = { stratProd: 1, bhProd: 1 };
    monthMap[month].stratProd *= 1 + row.stratReturn;
    monthMap[month].bhProd *= 1 + row.dailyReturn;
  }
  const monthlyReturns = Object.entries(monthMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, { stratProd, bhProd }]) => ({
      month,
      strategy: parseFloat(((stratProd - 1) * 100).toFixed(2)),
      buyHold: parseFloat(((bhProd - 1) * 100).toFixed(2)),
    }));

  /* ---------- 12. Regime analysis (MA50) ---------- */
  const bullRows = rows.filter((r) => r.ma50 !== null && r.price > r.ma50!);
  const bearRows = rows.filter((r) => r.ma50 !== null && r.price <= r.ma50!);

  function compoundReturn(arr: DayRow[], field: "stratReturn" | "dailyReturn") {
    return (arr.reduce((acc, r) => acc * (1 + r[field]), 1) - 1) * 100;
  }

  const regimeAnalysis = GetRegimeAnalysisResponse.parse({
    bullStrategyReturn: parseFloat(compoundReturn(bullRows, "stratReturn").toFixed(2)),
    bullBuyHoldReturn: parseFloat(compoundReturn(bullRows, "dailyReturn").toFixed(2)),
    bearStrategyReturn: parseFloat(compoundReturn(bearRows, "stratReturn").toFixed(2)),
    bearBuyHoldReturn: parseFloat(compoundReturn(bearRows, "dailyReturn").toFixed(2)),
    bullDays: bullRows.length,
    bearDays: bearRows.length,
  });

  cachedResult = {
    rows,
    summary,
    cumulativeReturns: GetCumulativeReturnsResponse.parse(cumulativeReturns),
    drawdown: GetDrawdownResponse.parse(drawdown),
    monthlyReturns: GetMonthlyReturnsResponse.parse(monthlyReturns),
    regimeAnalysis,
    trades: GetTradesResponse.parse(trades),
  };
  cacheTimestamp = now;
  return cachedResult;
}

/* ---------- Routes ---------- */

router.get("/backtest/summary", async (req, res): Promise<void> => {
  try {
    const data = await fetchAndCompute();
    res.json(data.summary);
  } catch (err) {
    req.log?.error(err, "Failed to fetch backtest summary");
    res.status(500).json({ error: "Failed to fetch Yahoo Finance data" });
  }
});

router.get("/backtest/cumulative-returns", async (req, res): Promise<void> => {
  try {
    const data = await fetchAndCompute();
    res.json(data.cumulativeReturns);
  } catch (err) {
    req.log?.error(err, "Failed to fetch cumulative returns");
    res.status(500).json({ error: "Failed to fetch Yahoo Finance data" });
  }
});

router.get("/backtest/drawdown", async (req, res): Promise<void> => {
  try {
    const data = await fetchAndCompute();
    res.json(data.drawdown);
  } catch (err) {
    req.log?.error(err, "Failed to fetch drawdown");
    res.status(500).json({ error: "Failed to fetch Yahoo Finance data" });
  }
});

router.get("/backtest/monthly-returns", async (req, res): Promise<void> => {
  try {
    const data = await fetchAndCompute();
    res.json(data.monthlyReturns);
  } catch (err) {
    req.log?.error(err, "Failed to fetch monthly returns");
    res.status(500).json({ error: "Failed to fetch Yahoo Finance data" });
  }
});

router.get("/backtest/regime-analysis", async (req, res): Promise<void> => {
  try {
    const data = await fetchAndCompute();
    res.json(data.regimeAnalysis);
  } catch (err) {
    req.log?.error(err, "Failed to fetch regime analysis");
    res.status(500).json({ error: "Failed to fetch Yahoo Finance data" });
  }
});

router.get("/backtest/trades", async (req, res): Promise<void> => {
  try {
    const data = await fetchAndCompute();
    res.json(data.trades);
  } catch (err) {
    req.log?.error(err, "Failed to fetch trades");
    res.status(500).json({ error: "Failed to fetch Yahoo Finance data" });
  }
});

/* ---------- AI Analysis ---------- */

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
let cachedAiAnalysis: ReturnType<typeof GetAiAnalysisResponse.parse> | null = null;

router.get("/backtest/ai-analysis", async (req, res): Promise<void> => {
  if (cachedAiAnalysis) {
    res.json(cachedAiAnalysis);
    return;
  }

  try {
    const { summary: s, trades } = await fetchAndCompute();
    const winningTrades = trades.filter((t) => t.pnl !== null && t.pnl > 0).length;
    const losingTrades = trades.filter((t) => t.pnl !== null && t.pnl < 0).length;

    const prompt = `You are a quantitative finance analyst specializing in Indian equity markets. Analyze the following REAL Nifty 50 MA20 momentum backtest results (actual Yahoo Finance data, ${s.dataStartDate} to ${s.dataEndDate}) and provide a professional, concise assessment.

BACKTEST DATA (REAL ^NSEI PRICES):
- Strategy: 20-day Moving Average crossover (long-only, no shorting, 1-day signal lag)
- Period: ${s.dataStartDate} to ${s.dataEndDate}
- Strategy Total Return: ${s.strategyTotalReturn.toFixed(2)}%
- Buy & Hold Total Return: ${s.buyHoldTotalReturn.toFixed(2)}%
- Strategy Annualized Return: ${s.strategyAnnualizedReturn.toFixed(2)}%
- Buy & Hold Annualized Return: ${s.buyHoldAnnualizedReturn.toFixed(2)}%
- Strategy Sharpe Ratio: ${s.strategySharpe.toFixed(2)} (risk-free: ${s.riskFreeRate}%)
- Buy & Hold Sharpe Ratio: ${s.buyHoldSharpe.toFixed(2)}
- Strategy Max Drawdown: ${s.strategyMaxDrawdown.toFixed(2)}%
- Buy & Hold Max Drawdown: ${s.buyHoldMaxDrawdown.toFixed(2)}%
- Strategy Volatility: ${s.strategyVolatility.toFixed(2)}%
- Buy & Hold Volatility: ${s.buyHoldVolatility.toFixed(2)}%
- Win Rate: ${s.winRate.toFixed(2)}%
- Time in Market: ${s.timeInMarket.toFixed(2)}%
- Number of Trades: ${s.numberOfTrades} (${winningTrades} winning, ${losingTrades} losing)

Respond ONLY with a JSON object (no markdown, no extra text) with exactly these 5 string fields:
{
  "summary": "2-3 sentence executive summary of overall performance",
  "returnAnalysis": "2-3 sentences analyzing return profile vs buy-and-hold, including the alpha/underperformance and why the MA20 strategy behaved this way during 2020-2024",
  "riskAnalysis": "2-3 sentences on risk-adjusted performance: Sharpe ratio interpretation, drawdown comparison, and volatility reduction",
  "tradeQuality": "2-3 sentences on trade execution quality: win rate context, time-in-market efficiency, and trade frequency",
  "verdict": "1 clear sentence verdict — is this strategy worth deploying on Nifty 50 and why"
}`;

    const completion = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.3,
      max_tokens: 800,
    });

    const raw = completion.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw.trim());

    cachedAiAnalysis = GetAiAnalysisResponse.parse({
      summary: parsed.summary ?? "",
      returnAnalysis: parsed.returnAnalysis ?? "",
      riskAnalysis: parsed.riskAnalysis ?? "",
      tradeQuality: parsed.tradeQuality ?? "",
      verdict: parsed.verdict ?? "",
      model: completion.model,
      generatedAt: new Date().toISOString(),
    });

    res.json(cachedAiAnalysis);
  } catch (err) {
    req.log?.error(err, "Groq AI analysis failed");
    res.status(500).json({ error: "AI analysis unavailable" });
  }
});

export default router;
