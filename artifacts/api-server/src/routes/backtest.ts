import { Router, type IRouter } from "express";
import Groq from "groq-sdk";
import {
  GetBacktestSummaryResponse,
  GetCumulativeReturnsResponse,
  GetDrawdownResponse,
  GetMonthlyReturnsResponse,
  GetRegimeAnalysisResponse,
  GetTradesResponse,
  GetAiAnalysisResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

/* -------------------------------------------------------
 * Simulated Nifty 50 (^NSEI) 2020-01-02 → 2024-12-31
 * Realistic: starts ~12,000, COVID crash Mar 2020 (~7,500),
 * recovery 2020-2024, ends ~24,000. Annualised vol ~17%.
 * -------------------------------------------------------*/

function generateNiftyData() {
  const startDate = new Date("2020-01-02");
  const endDate = new Date("2024-12-31");

  // Key price anchors (approximate historical Nifty levels)
  const anchors: { date: string; price: number }[] = [
    { date: "2020-01-02", price: 12182 },
    { date: "2020-01-31", price: 11963 },
    { date: "2020-02-28", price: 11201 },
    { date: "2020-03-23", price: 7511 }, // COVID low
    { date: "2020-06-30", price: 10302 },
    { date: "2020-09-30", price: 11247 },
    { date: "2020-12-31", price: 13981 },
    { date: "2021-03-31", price: 14690 },
    { date: "2021-06-30", price: 15721 },
    { date: "2021-10-19", price: 18604 }, // ATH at time
    { date: "2021-12-31", price: 17354 },
    { date: "2022-06-17", price: 15183 }, // bear dip
    { date: "2022-12-30", price: 18105 },
    { date: "2023-06-30", price: 19189 },
    { date: "2023-12-29", price: 21731 },
    { date: "2024-06-28", price: 23644 },
    { date: "2024-12-31", price: 23644 },
  ];

  // Interpolate daily prices
  function interpolate(d1: Date, d2: Date, p1: number, p2: number, d: Date): number {
    const total = d2.getTime() - d1.getTime();
    const elapsed = d.getTime() - d1.getTime();
    const t = elapsed / total;
    return p1 * Math.pow(p2 / p1, t);
  }

  function seedRandom(seed: number) {
    let s = seed;
    return () => {
      s = (s * 16807 + 0) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }
  const rand = seedRandom(42);

  const prices: { date: string; price: number }[] = [];
  const current = new Date(startDate);

  while (current <= endDate) {
    const dayOfWeek = current.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      // Find surrounding anchors
      const dateStr = current.toISOString().split("T")[0];
      let prevAnchor = anchors[0];
      let nextAnchor = anchors[anchors.length - 1];
      for (let i = 0; i < anchors.length - 1; i++) {
        if (dateStr >= anchors[i].date && dateStr <= anchors[i + 1].date) {
          prevAnchor = anchors[i];
          nextAnchor = anchors[i + 1];
          break;
        }
      }
      const base = interpolate(
        new Date(prevAnchor.date),
        new Date(nextAnchor.date),
        prevAnchor.price,
        nextAnchor.price,
        current
      );
      // Add noise: ~17% annualised vol → daily vol ~1.07%
      const noise = (rand() - 0.5) * 2 * 0.0107 * base;
      prices.push({ date: dateStr, price: Math.max(base + noise, 100) });
    }
    current.setDate(current.getDate() + 1);
  }

  return prices;
}

function computeBacktest(prices: { date: string; price: number }[]) {
  const n = prices.length;
  const closes = prices.map((p) => p.price);

  // Moving averages
  const ma20: (number | null)[] = new Array(n).fill(null);
  const ma50: (number | null)[] = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (i >= 19) {
      ma20[i] = closes.slice(i - 19, i + 1).reduce((a, b) => a + b, 0) / 20;
    }
    if (i >= 49) {
      ma50[i] = closes.slice(i - 49, i + 1).reduce((a, b) => a + b, 0) / 50;
    }
  }

  // Signal: close > MA20 → 1 (long), else 0 (cash). Shifted by 1 day.
  const signal: number[] = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    if (ma20[i - 1] !== null) {
      signal[i] = closes[i - 1] > (ma20[i - 1] as number) ? 1 : 0;
    }
  }

  // Daily returns
  const dailyReturn: number[] = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    dailyReturn[i] = (closes[i] - closes[i - 1]) / closes[i - 1];
  }

  const stratReturn: number[] = dailyReturn.map((r, i) => r * signal[i]);

  // Cumulative returns
  let cumStrategy = 1;
  let cumBuyHold = 1;
  const cumulativeReturns: { date: string; strategy: number; buyHold: number; price: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      cumStrategy *= 1 + stratReturn[i];
      cumBuyHold *= 1 + dailyReturn[i];
    }
    cumulativeReturns.push({
      date: prices[i].date,
      strategy: parseFloat(((cumStrategy - 1) * 100).toFixed(2)),
      buyHold: parseFloat(((cumBuyHold - 1) * 100).toFixed(2)),
      price: parseFloat(closes[i].toFixed(2)),
    });
  }

  // Drawdown
  let stratPeak = 1;
  let bhPeak = 1;
  let cumStrat2 = 1;
  let cumBH2 = 1;
  const drawdown: { date: string; strategyDrawdown: number; buyHoldDrawdown: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      cumStrat2 *= 1 + stratReturn[i];
      cumBH2 *= 1 + dailyReturn[i];
    }
    if (cumStrat2 > stratPeak) stratPeak = cumStrat2;
    if (cumBH2 > bhPeak) bhPeak = cumBH2;
    drawdown.push({
      date: prices[i].date,
      strategyDrawdown: parseFloat((((cumStrat2 - stratPeak) / stratPeak) * 100).toFixed(2)),
      buyHoldDrawdown: parseFloat((((cumBH2 - bhPeak) / bhPeak) * 100).toFixed(2)),
    });
  }

  // Monthly returns
  const monthlyMap: Record<string, { stratSum: number; bhSum: number; count: number }> = {};
  for (let i = 1; i < n; i++) {
    const m = prices[i].date.substring(0, 7);
    if (!monthlyMap[m]) monthlyMap[m] = { stratSum: 0, bhSum: 0, count: 0 };
    monthlyMap[m].stratSum += stratReturn[i];
    monthlyMap[m].bhSum += dailyReturn[i];
    monthlyMap[m].count++;
  }
  const monthlyReturns = Object.entries(monthlyMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({
      month,
      strategy: parseFloat((v.stratSum * 100).toFixed(2)),
      buyHold: parseFloat((v.bhSum * 100).toFixed(2)),
    }));

  // Summary stats
  const stratReturnsOnly = stratReturn.filter((_, i) => i > 0);
  const bhReturnsOnly = dailyReturn.filter((_, i) => i > 0);

  const tradingDays = n - 1;
  const years = tradingDays / 252;

  const finalStrat = cumulativeReturns[n - 1].strategy;
  const finalBH = cumulativeReturns[n - 1].buyHold;

  const stratAnn = (Math.pow(1 + finalStrat / 100, 1 / years) - 1) * 100;
  const bhAnn = (Math.pow(1 + finalBH / 100, 1 / years) - 1) * 100;

  const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const std = (arr: number[]) => {
    const m = mean(arr);
    return Math.sqrt(arr.reduce((s, x) => s + (x - m) ** 2, 0) / arr.length);
  };

  const stratVol = std(stratReturnsOnly) * Math.sqrt(252) * 100;
  const bhVol = std(bhReturnsOnly) * Math.sqrt(252) * 100;
  const rfDaily = 0.065 / 252;
  const stratExcess = stratReturnsOnly.map((r) => r - rfDaily);
  const bhExcess = bhReturnsOnly.map((r) => r - rfDaily);
  const stratSharpe = (mean(stratExcess) / std(stratExcess)) * Math.sqrt(252);
  const bhSharpe = (mean(bhExcess) / std(bhExcess)) * Math.sqrt(252);

  const maxStratDD = Math.min(...drawdown.map((d) => d.strategyDrawdown));
  const maxBHDD = Math.min(...drawdown.map((d) => d.buyHoldDrawdown));

  const daysInMarket = signal.filter((s) => s === 1).length;
  const timeInMarket = (daysInMarket / n) * 100;

  // Win rate: days with positive strategy return when in market
  const activeDays = stratReturn.filter((_, i) => signal[i] === 1 && i > 0);
  const winRate = (activeDays.filter((r) => r > 0).length / activeDays.length) * 100;

  // Count trades (entries/exits)
  let trades: { date: string; action: string; price: number; pnl: number | null; daysHeld: number | null }[] = [];
  let inTrade = false;
  let entryPrice = 0;
  let entryIdx = 0;
  for (let i = 1; i < n; i++) {
    if (signal[i] === 1 && !inTrade) {
      inTrade = true;
      entryPrice = closes[i];
      entryIdx = i;
      trades.push({ date: prices[i].date, action: "BUY", price: parseFloat(closes[i].toFixed(2)), pnl: null, daysHeld: null });
    } else if (signal[i] === 0 && inTrade) {
      inTrade = false;
      const pnl = ((closes[i] - entryPrice) / entryPrice) * 100;
      trades.push({ date: prices[i].date, action: "SELL", price: parseFloat(closes[i].toFixed(2)), pnl: parseFloat(pnl.toFixed(2)), daysHeld: i - entryIdx });
    }
  }

  // Regime analysis: bull = price > MA50, bear = price < MA50
  let bullStratSum = 0, bullBHSum = 0, bullDays = 0;
  let bearStratSum = 0, bearBHSum = 0, bearDays = 0;
  for (let i = 50; i < n; i++) {
    if (ma50[i] !== null) {
      if (closes[i] > (ma50[i] as number)) {
        bullStratSum += stratReturn[i];
        bullBHSum += dailyReturn[i];
        bullDays++;
      } else {
        bearStratSum += stratReturn[i];
        bearBHSum += dailyReturn[i];
        bearDays++;
      }
    }
  }

  const regimeAnalysis = {
    bullStrategyReturn: parseFloat((bullStratSum * 100).toFixed(2)),
    bullBuyHoldReturn: parseFloat((bullBHSum * 100).toFixed(2)),
    bearStrategyReturn: parseFloat((bearStratSum * 100).toFixed(2)),
    bearBuyHoldReturn: parseFloat((bearBHSum * 100).toFixed(2)),
    bullDays,
    bearDays,
  };

  const summary = {
    strategyTotalReturn: parseFloat(finalStrat.toFixed(2)),
    buyHoldTotalReturn: parseFloat(finalBH.toFixed(2)),
    strategyAnnualizedReturn: parseFloat(stratAnn.toFixed(2)),
    buyHoldAnnualizedReturn: parseFloat(bhAnn.toFixed(2)),
    strategyVolatility: parseFloat(stratVol.toFixed(2)),
    buyHoldVolatility: parseFloat(bhVol.toFixed(2)),
    strategySharpe: parseFloat(stratSharpe.toFixed(3)),
    buyHoldSharpe: parseFloat(bhSharpe.toFixed(3)),
    strategyMaxDrawdown: parseFloat(maxStratDD.toFixed(2)),
    buyHoldMaxDrawdown: parseFloat(maxBHDD.toFixed(2)),
    winRate: parseFloat(winRate.toFixed(2)),
    timeInMarket: parseFloat(timeInMarket.toFixed(2)),
    numberOfTrades: trades.filter((t) => t.action === "BUY").length,
    riskFreeRate: 6.5,
    dataStartDate: "2020-01-02",
    dataEndDate: "2024-12-31",
  };

  return { summary, cumulativeReturns, drawdown, monthlyReturns, regimeAnalysis, trades };
}

// Pre-compute once at module load
const prices = generateNiftyData();
const {
  summary,
  cumulativeReturns,
  drawdown,
  monthlyReturns,
  regimeAnalysis,
  trades,
} = computeBacktest(prices);

router.get("/backtest/summary", (_req, res): void => {
  res.json(GetBacktestSummaryResponse.parse(summary));
});

router.get("/backtest/cumulative-returns", (_req, res): void => {
  res.json(GetCumulativeReturnsResponse.parse(cumulativeReturns));
});

router.get("/backtest/drawdown", (_req, res): void => {
  res.json(GetDrawdownResponse.parse(drawdown));
});

router.get("/backtest/monthly-returns", (_req, res): void => {
  res.json(GetMonthlyReturnsResponse.parse(monthlyReturns));
});

router.get("/backtest/regime-analysis", (_req, res): void => {
  res.json(GetRegimeAnalysisResponse.parse(regimeAnalysis));
});

router.get("/backtest/trades", (_req, res): void => {
  res.json(GetTradesResponse.parse(trades));
});

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

let cachedAiAnalysis: ReturnType<typeof GetAiAnalysisResponse.parse> | null = null;

router.get("/backtest/ai-analysis", async (req, res): Promise<void> => {
  if (cachedAiAnalysis) {
    res.json(cachedAiAnalysis);
    return;
  }

  const s = summary;
  const winningTrades = trades.filter(t => t.pnl !== null && t.pnl > 0).length;
  const losingTrades = trades.filter(t => t.pnl !== null && t.pnl < 0).length;

  const prompt = `You are a quantitative finance analyst specializing in Indian equity markets. Analyze the following Nifty 50 MA20 momentum backtest results from January 2020 to December 2024 and provide a professional, concise assessment.

BACKTEST DATA:
- Strategy: 20-day Moving Average crossover (long-only, no shorting)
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

  try {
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
