import { useMemo, useState } from "react";
import {
  useGetBacktestSummary,
  useGetCumulativeReturns,
  useGetDrawdown,
  useGetMonthlyReturns,
  useGetRegimeAnalysis,
  useGetTrades,
  useGetAiAnalysis,
  getGetBacktestSummaryQueryKey,
  getGetCumulativeReturnsQueryKey,
  getGetDrawdownQueryKey,
  getGetMonthlyReturnsQueryKey,
  getGetRegimeAnalysisQueryKey,
  getGetTradesQueryKey,
  getGetAiAnalysisQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Moon, Sun, Printer, Download, ArrowUpIcon, ArrowDownIcon, RefreshCw, BarChart3Icon, BrainCircuit, Sparkles } from "lucide-react";
import { CSVLink } from "react-csv";
import {
  AreaChart,
  Area,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
  ReferenceDot,
  ReferenceLine,
  Cell
} from "recharts";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  flexRender,
  ColumnDef,
  SortingState
} from "@tanstack/react-table";

import { useTheme } from "@/components/ThemeProvider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const CHART_COLORS = {
  blue: "#0079F2",
  purple: "#795EFF",
  green: "#009118",
  red: "#A60808",
  pink: "#ec4899",
  orange: "#f97316",
  cyan: "#06b6d4"
};

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
}

function formatPercent(value: number, decimals = 2): string {
  return `${value.toFixed(decimals)}%`;
}

function formatNumber(value: number, decimals = 2): string {
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
}

function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d || 1);
}

function formatDateStr(dateStr: string, fmt = "MMM d, yyyy"): string {
  if (!dateStr) return "";
  try {
    return format(parseLocalDate(dateStr), fmt);
  } catch (e) {
    return dateStr;
  }
}

function CustomTooltip({ active, payload, label }: any) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="bg-popover border border-border shadow-md rounded-md p-3 text-sm text-popover-foreground z-50">
      <div className="font-semibold mb-2">{label && formatDateStr(label as string, "MMM d, yyyy")}</div>
      {payload.map((entry: any, index: number) => (
        <div key={index} className="flex items-center gap-2 mt-1">
          <div className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: entry.color }} />
          <span className="text-muted-foreground">{entry.name}</span>
          <span className="ml-auto font-medium">
            {entry.name.toLowerCase().includes("drawdown") || entry.name.toLowerCase().includes("return") || entry.name.toLowerCase().includes("pnl") || entry.name.toLowerCase().includes("strategy") || entry.name.toLowerCase().includes("buy")
              ? formatPercent(typeof entry.value === 'number' ? entry.value : 0)
              : formatNumber(entry.value)}
          </span>
        </div>
      ))}
    </div>
  );
}

function CustomLegend({ payload }: any) {
  if (!payload || payload.length === 0) return null;
  return (
    <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm mt-2">
      {payload.map((entry: any, index: number) => (
        <div key={index} className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: entry.color }} />
          <span className="text-muted-foreground">{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

function MonthTooltip({ active, payload, label }: any) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="bg-popover border border-border shadow-md rounded-md p-3 text-sm text-popover-foreground z-50">
      <div className="font-semibold mb-2">{label}</div>
      {payload.map((entry: any, index: number) => (
        <div key={index} className="flex items-center gap-2 mt-1">
          <div className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: entry.color }} />
          <span className="text-muted-foreground">{entry.name}</span>
          <span className="ml-auto font-medium">
            {formatPercent(entry.value)}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const { theme, setTheme } = useTheme();
  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([{ id: "date", desc: true }]);

  const summaryQuery = useGetBacktestSummary({ query: { queryKey: getGetBacktestSummaryQueryKey() } });
  const cumulativeQuery = useGetCumulativeReturns({ query: { queryKey: getGetCumulativeReturnsQueryKey() } });
  const drawdownQuery = useGetDrawdown({ query: { queryKey: getGetDrawdownQueryKey() } });
  const monthlyQuery = useGetMonthlyReturns({ query: { queryKey: getGetMonthlyReturnsQueryKey() } });
  const regimeQuery = useGetRegimeAnalysis({ query: { queryKey: getGetRegimeAnalysisQueryKey() } });
  const tradesQuery = useGetTrades({ query: { queryKey: getGetTradesQueryKey() } });
  const aiQuery = useGetAiAnalysis({ query: { queryKey: getGetAiAnalysisQueryKey(), staleTime: Infinity } });

  const isLoading = summaryQuery.isLoading || cumulativeQuery.isLoading || drawdownQuery.isLoading || monthlyQuery.isLoading || regimeQuery.isLoading || tradesQuery.isLoading;
  const isFetching = summaryQuery.isFetching || cumulativeQuery.isFetching || drawdownQuery.isFetching || monthlyQuery.isFetching || regimeQuery.isFetching || tradesQuery.isFetching;
  const showLoading = isLoading || isFetching;

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getGetBacktestSummaryQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getGetCumulativeReturnsQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getGetDrawdownQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getGetMonthlyReturnsQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getGetRegimeAnalysisQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getGetTradesQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getGetAiAnalysisQueryKey() }),
    ]);
    setIsRefreshing(false);
  };

  const handlePrint = () => {
    window.print();
  };

  const isDark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const gridColor = isDark ? "rgba(255,255,255,0.08)" : "#e5e5e5";
  const tickColor = isDark ? "#98999C" : "#71717a";

  const signalLogicData = [
    { condition: "Close > MA20", signal: "LONG", action: "Enter position next day", rationale: "Short-term uptrend confirmed" },
    { condition: "Close ≤ MA20", signal: "CASH", action: "Exit position next day", rationale: "Momentum signal lost" },
    { condition: "Signal shifted 1 day", signal: "N/A", action: "Trade on open next day", rationale: "Eliminates look-ahead bias" },
    { condition: "No shorting", signal: "0 or 1 only", action: "Cash when not long", rationale: "Reduces drawdown, simpler execution" },
    { condition: "MA50 regime filter", signal: "Informational", action: "Monitor only", rationale: "Identifies bull vs bear regime" },
  ];

  const regimeChartData = useMemo(() => {
    if (!regimeQuery.data) return [];
    return [
      { name: "Bull Market (Close > MA50)", strategy: regimeQuery.data.bullStrategyReturn, buyHold: regimeQuery.data.bullBuyHoldReturn, days: regimeQuery.data.bullDays },
      { name: "Bear Market (Close < MA50)", strategy: regimeQuery.data.bearStrategyReturn, buyHold: regimeQuery.data.bearBuyHoldReturn, days: regimeQuery.data.bearDays },
    ];
  }, [regimeQuery.data]);

  const tradeColumns: ColumnDef<any>[] = useMemo(() => [
    {
      accessorKey: "date",
      header: "Date",
      cell: ({ row }) => <span className="font-mono">{formatDateStr(row.original.date)}</span>,
    },
    {
      accessorKey: "action",
      header: "Action",
      cell: ({ row }) => {
        const action = row.original.action;
        return (
          <Badge variant={action === "BUY" ? "default" : "destructive"} className="font-mono text-xs">
            {action}
          </Badge>
        );
      },
    },
    {
      accessorKey: "price",
      header: "Price",
      cell: ({ row }) => <span className="font-mono">{formatNumber(row.original.price)}</span>,
    },
    {
      accessorKey: "pnl",
      header: "P&L (%)",
      cell: ({ row }) => {
        const pnl = row.original.pnl;
        if (pnl === null || pnl === undefined) return <span className="text-muted-foreground">-</span>;
        return (
          <span className={`font-mono font-medium ${pnl > 0 ? "text-green-500" : pnl < 0 ? "text-red-500" : ""}`}>
            {pnl > 0 ? "+" : ""}{formatPercent(pnl)}
          </span>
        );
      },
    },
    {
      accessorKey: "daysHeld",
      header: "Days Held",
      cell: ({ row }) => {
        const days = row.original.daysHeld;
        if (days === null || days === undefined) return <span className="text-muted-foreground">-</span>;
        return <span className="font-mono">{days}</span>;
      },
    },
  ], []);

  const tradesTable = useReactTable({
    data: tradesQuery.data || [],
    columns: tradeColumns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="min-h-screen bg-background pb-12 font-sans selection:bg-primary/30">
      <div className="max-w-[1600px] mx-auto px-6 pt-8 space-y-8">
        
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-border pb-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-bold tracking-tight text-foreground">Nifty 50 Momentum Strategy Backtest</h1>
              <Badge variant="outline" className="bg-muted text-muted-foreground border-border px-2 py-0.5 text-xs font-medium">
                Jan 2020 – Dec 2024
              </Badge>
            </div>
            <p className="text-muted-foreground text-sm max-w-2xl">
              Performance analysis of a 20-day moving average crossover momentum strategy vs Buy & Hold on India's Nifty 50 index.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Badge variant="secondary" className="text-[10px] uppercase tracking-wider">Python</Badge>
              <Badge variant="secondary" className="text-[10px] uppercase tracking-wider">Pandas</Badge>
              <Badge variant="secondary" className="text-[10px] uppercase tracking-wider">MA20</Badge>
              <Badge variant="secondary" className="text-[10px] uppercase tracking-wider">Long-only</Badge>
              <Badge variant="secondary" className="text-[10px] uppercase tracking-wider">Risk-free: 6.5%</Badge>
            </div>
          </div>

          <div className="flex items-center gap-2 print:hidden shrink-0">
            <Button variant="outline" size="sm" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button variant="outline" size="sm" onClick={handlePrint}>
              <Printer className="h-4 w-4 mr-2" />
              Export PDF
            </Button>
            <Button variant="default" size="sm" onClick={handleRefresh} disabled={isRefreshing} className="bg-primary text-primary-foreground hover:bg-primary/90">
              <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </div>

        {/* KPI Row */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          {showLoading ? (
            Array.from({ length: 6 }).map((_, i) => (
              <Card key={i} className="bg-card">
                <CardContent className="p-5 flex flex-col justify-center h-full">
                  <Skeleton className="h-4 w-24 mb-3" />
                  <Skeleton className="h-8 w-20 mb-2" />
                  <Skeleton className="h-3 w-32" />
                </CardContent>
              </Card>
            ))
          ) : summaryQuery.data ? (
            <>
              <Card className="bg-card shadow-sm border-border">
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1">Strategy Return</p>
                  <p className="text-2xl font-bold text-foreground mb-1">
                    {formatPercent(summaryQuery.data.strategyTotalReturn)}
                  </p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1">
                    vs {formatPercent(summaryQuery.data.buyHoldTotalReturn)} B&H
                  </p>
                </CardContent>
              </Card>
              
              <Card className="bg-card shadow-sm border-border">
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1">Buy & Hold Return</p>
                  <p className="text-2xl font-bold text-foreground mb-1">
                    {formatPercent(summaryQuery.data.buyHoldTotalReturn)}
                  </p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1">
                    Baseline index perf.
                  </p>
                </CardContent>
              </Card>

              <Card className="bg-card shadow-sm border-border">
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1">Sharpe Ratio</p>
                  <p className={`text-2xl font-bold mb-1 ${summaryQuery.data.strategySharpe >= 0 ? "text-green-500" : "text-red-500"}`}>
                    {formatNumber(summaryQuery.data.strategySharpe)}
                  </p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1">
                    vs {formatNumber(summaryQuery.data.buyHoldSharpe)} B&H
                  </p>
                </CardContent>
              </Card>

              <Card className="bg-card shadow-sm border-border border-l-4 border-l-primary">
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1">Max Drawdown</p>
                  <p className="text-2xl font-bold text-foreground mb-1">
                    {formatPercent(summaryQuery.data.strategyMaxDrawdown)}
                  </p>
                  <p className="text-xs font-medium text-green-500 flex items-center gap-1">
                    <ArrowUpIcon className="w-3 h-3" /> Better than {formatPercent(summaryQuery.data.buyHoldMaxDrawdown)} B&H
                  </p>
                </CardContent>
              </Card>

              <Card className="bg-card shadow-sm border-border">
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1">Win Rate</p>
                  <p className="text-2xl font-bold text-foreground mb-1">
                    {formatPercent(summaryQuery.data.winRate)}
                  </p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1">
                    Of active days
                  </p>
                </CardContent>
              </Card>

              <Card className="bg-card shadow-sm border-border">
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1">Time In Market</p>
                  <p className="text-2xl font-bold text-foreground mb-1">
                    {formatPercent(summaryQuery.data.timeInMarket)}
                  </p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1">
                    Capital deployed
                  </p>
                </CardContent>
              </Card>
            </>
          ) : null}
        </div>

        {/* Cumulative Returns Chart */}
        <Card className="bg-card shadow-sm border-border">
          <CardHeader className="flex flex-row items-center justify-between pb-2 border-b border-border mb-4">
            <div>
              <CardTitle className="text-base font-semibold">Cumulative Returns</CardTitle>
              <p className="text-xs text-muted-foreground mt-1">Growth of $1 over time</p>
            </div>
            {cumulativeQuery.data && cumulativeQuery.data.length > 0 && (
              <CSVLink data={cumulativeQuery.data} filename="cumulative_returns.csv" className="print:hidden">
                <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-muted" title="Download CSV">
                  <Download className="h-4 w-4 text-muted-foreground" />
                </Button>
              </CSVLink>
            )}
          </CardHeader>
          <CardContent>
            {showLoading ? (
              <Skeleton className="w-full h-[400px]" />
            ) : cumulativeQuery.data ? (
              <div className="relative">
                <ResponsiveContainer width="100%" height={400} debounce={0}>
                  <AreaChart data={cumulativeQuery.data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorStrategy" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={CHART_COLORS.blue} stopOpacity={0.3}/>
                        <stop offset="95%" stopColor={CHART_COLORS.blue} stopOpacity={0}/>
                      </linearGradient>
                      <linearGradient id="colorBuyHold" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={CHART_COLORS.purple} stopOpacity={0.1}/>
                        <stop offset="95%" stopColor={CHART_COLORS.purple} stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis 
                      dataKey="date" 
                      tickFormatter={(d) => formatDateStr(d, "MMM yy")} 
                      minTickGap={50}
                      tick={{ fontSize: 12, fill: tickColor }} 
                      stroke={tickColor} 
                      tickMargin={10}
                    />
                    <YAxis 
                      tickFormatter={(v) => formatPercent(v, 0)} 
                      tick={{ fontSize: 12, fill: tickColor }} 
                      stroke={tickColor}
                      width={60}
                      domain={['auto', 'auto']}
                    />
                    <RechartsTooltip content={<CustomTooltip />} isAnimationActive={false} cursor={{ stroke: tickColor, strokeDasharray: '3 3' }} />
                    <Legend content={<CustomLegend />} verticalAlign="top" height={36} />
                    
                    {/* Note about COVID crash - we can use a reference line or dot if we know the date, e.g. "2020-03-23" */}
                    <ReferenceLine x="2020-03-23" stroke={CHART_COLORS.red} strokeDasharray="3 3" label={{ position: 'top', value: 'COVID Crash', fill: CHART_COLORS.red, fontSize: 11 }} />
                    
                    <Area 
                      type="monotone" 
                      dataKey="buyHold" 
                      name="Buy & Hold"
                      stroke={CHART_COLORS.purple} 
                      fillOpacity={1} 
                      fill="url(#colorBuyHold)" 
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                    <Area 
                      type="monotone" 
                      dataKey="strategy" 
                      name="MA20 Strategy"
                      stroke={CHART_COLORS.blue} 
                      fillOpacity={1} 
                      fill="url(#colorStrategy)" 
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="w-full h-[400px] flex items-center justify-center text-muted-foreground">No data available</div>
            )}
          </CardContent>
        </Card>

        {/* Two side-by-side charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="bg-card shadow-sm border-border">
            <CardHeader className="flex flex-row items-center justify-between pb-2 border-b border-border mb-4">
              <div>
                <CardTitle className="text-base font-semibold">Drawdown Profile</CardTitle>
              </div>
              {drawdownQuery.data && drawdownQuery.data.length > 0 && (
                <CSVLink data={drawdownQuery.data} filename="drawdown.csv" className="print:hidden">
                  <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-muted" title="Download CSV">
                    <Download className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </CSVLink>
              )}
            </CardHeader>
            <CardContent>
              {showLoading ? (
                <Skeleton className="w-full h-[300px]" />
              ) : drawdownQuery.data ? (
                <ResponsiveContainer width="100%" height={300} debounce={0}>
                  <AreaChart data={drawdownQuery.data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorStrategyDD" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={CHART_COLORS.blue} stopOpacity={0.8}/>
                        <stop offset="95%" stopColor={CHART_COLORS.blue} stopOpacity={0.2}/>
                      </linearGradient>
                      <linearGradient id="colorBuyHoldDD" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={CHART_COLORS.red} stopOpacity={0.6}/>
                        <stop offset="95%" stopColor={CHART_COLORS.red} stopOpacity={0.1}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis 
                      dataKey="date" 
                      tickFormatter={(d) => formatDateStr(d, "MMM yy")} 
                      minTickGap={50}
                      tick={{ fontSize: 12, fill: tickColor }} 
                      stroke={tickColor} 
                      tickMargin={10}
                    />
                    <YAxis 
                      tickFormatter={(v) => formatPercent(v, 0)} 
                      tick={{ fontSize: 12, fill: tickColor }} 
                      stroke={tickColor}
                      width={60}
                      domain={['auto', 0]}
                    />
                    <RechartsTooltip content={<CustomTooltip />} isAnimationActive={false} cursor={{ stroke: tickColor, strokeDasharray: '3 3' }} />
                    <Legend content={<CustomLegend />} verticalAlign="top" height={36} />
                    <Area 
                      type="monotone" 
                      dataKey="buyHoldDrawdown" 
                      name="B&H Drawdown"
                      stroke={CHART_COLORS.red} 
                      fillOpacity={1} 
                      fill="url(#colorBuyHoldDD)" 
                      strokeWidth={1}
                      isAnimationActive={false}
                    />
                    <Area 
                      type="step" 
                      dataKey="strategyDrawdown" 
                      name="Strategy Drawdown"
                      stroke={CHART_COLORS.blue} 
                      fillOpacity={1} 
                      fill="url(#colorStrategyDD)" 
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="w-full h-[300px] flex items-center justify-center text-muted-foreground">No data available</div>
              )}
            </CardContent>
          </Card>

          <Card className="bg-card shadow-sm border-border">
            <CardHeader className="flex flex-row items-center justify-between pb-2 border-b border-border mb-4">
              <div>
                <CardTitle className="text-base font-semibold">Monthly Returns</CardTitle>
              </div>
              {monthlyQuery.data && monthlyQuery.data.length > 0 && (
                <CSVLink data={monthlyQuery.data} filename="monthly_returns.csv" className="print:hidden">
                  <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-muted" title="Download CSV">
                    <Download className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </CSVLink>
              )}
            </CardHeader>
            <CardContent>
              {showLoading ? (
                <Skeleton className="w-full h-[300px]" />
              ) : monthlyQuery.data ? (
                <ResponsiveContainer width="100%" height={300} debounce={0}>
                  <BarChart data={monthlyQuery.data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis 
                      dataKey="month" 
                      tick={{ fontSize: 12, fill: tickColor }} 
                      stroke={tickColor} 
                      tickMargin={10}
                      minTickGap={30}
                    />
                    <YAxis 
                      tickFormatter={(v) => formatPercent(v, 0)} 
                      tick={{ fontSize: 12, fill: tickColor }} 
                      stroke={tickColor}
                      width={60}
                    />
                    <RechartsTooltip content={<MonthTooltip />} cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' }} isAnimationActive={false} />
                    <ReferenceLine y={0} stroke={gridColor} />
                    <Bar dataKey="strategy" name="Strategy Return" isAnimationActive={false} radius={[2, 2, 0, 0]}>
                      {monthlyQuery.data.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.strategy >= 0 ? CHART_COLORS.green : CHART_COLORS.red} fillOpacity={0.8} />
                      ))}
                    </Bar>
                    {/* Hidden bar just for tooltip data */}
                    <Bar dataKey="buyHold" name="B&H Return" fill="transparent" isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="w-full h-[300px] flex items-center justify-center text-muted-foreground">No data available</div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Signals and Regime Analysis row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="bg-card shadow-sm border-border">
            <CardHeader className="pb-4">
              <CardTitle className="text-base font-semibold">Signal Logic Rules</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="rounded-md border border-border overflow-hidden">
                <Table>
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead className="w-[140px] text-xs font-semibold">Condition</TableHead>
                      <TableHead className="text-xs font-semibold">Signal</TableHead>
                      <TableHead className="text-xs font-semibold">Action</TableHead>
                      <TableHead className="text-xs font-semibold">Rationale</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {signalLogicData.map((row, i) => (
                      <TableRow key={i}>
                        <TableCell className="font-mono text-xs py-3">{row.condition}</TableCell>
                        <TableCell className="py-3">
                          <Badge 
                            variant={row.signal === "LONG" ? "default" : "secondary"} 
                            className={`font-mono text-[10px] ${row.signal === "LONG" ? "bg-green-600 hover:bg-green-600 text-white" : ""}`}
                          >
                            {row.signal}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm py-3 text-muted-foreground">{row.action}</TableCell>
                        <TableCell className="text-sm py-3 text-muted-foreground">{row.rationale}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-card shadow-sm border-border">
            <CardHeader className="flex flex-row items-center justify-between pb-2 border-b border-border mb-4">
              <div>
                <CardTitle className="text-base font-semibold">Regime Analysis</CardTitle>
                <p className="text-xs text-muted-foreground mt-1">Performance sorted by market regime (MA50)</p>
              </div>
            </CardHeader>
            <CardContent>
              {showLoading ? (
                <Skeleton className="w-full h-[250px]" />
              ) : regimeChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height={250} debounce={0}>
                  <BarChart data={regimeChartData} layout="vertical" margin={{ top: 10, right: 30, left: 10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={true} vertical={false} />
                    <XAxis 
                      type="number" 
                      tickFormatter={(v) => formatPercent(v, 0)} 
                      tick={{ fontSize: 12, fill: tickColor }} 
                      stroke={tickColor}
                    />
                    <YAxis 
                      dataKey="name" 
                      type="category" 
                      tick={{ fontSize: 12, fill: tickColor, fontWeight: 500 }} 
                      width={160} 
                      stroke={tickColor}
                    />
                    <RechartsTooltip content={<CustomTooltip />} isAnimationActive={false} cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' }} />
                    <Legend content={<CustomLegend />} />
                    <Bar dataKey="buyHold" name="Buy & Hold" fill={CHART_COLORS.purple} fillOpacity={0.7} isAnimationActive={false} radius={[0, 4, 4, 0]} barSize={32} />
                    <Bar dataKey="strategy" name="MA20 Strategy" fill={CHART_COLORS.blue} fillOpacity={0.9} isAnimationActive={false} radius={[0, 4, 4, 0]} barSize={32} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="w-full h-[250px] flex items-center justify-center text-muted-foreground">No data available</div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Trades Table */}
        <Card className="bg-card shadow-sm border-border">
          <CardHeader className="flex flex-row items-center justify-between pb-4 border-b border-border">
            <div>
              <CardTitle className="text-base font-semibold">Trade Log</CardTitle>
              <p className="text-xs text-muted-foreground mt-1">All executions over the backtest period</p>
            </div>
            {tradesQuery.data && tradesQuery.data.length > 0 && (
              <CSVLink data={tradesQuery.data} filename="trade_log.csv" className="print:hidden">
                <Button variant="ghost" size="sm" className="h-8 hover:bg-muted" title="Download CSV">
                  <Download className="h-4 w-4 mr-2 text-muted-foreground" />
                  <span className="text-muted-foreground text-sm">Export</span>
                </Button>
              </CSVLink>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {showLoading ? (
              <div className="p-4 space-y-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : tradesQuery.data && tradesQuery.data.length > 0 ? (
              <div className="max-h-[400px] overflow-y-auto">
                <Table>
                  <TableHeader className="bg-muted/50 sticky top-0 z-10">
                    {tradesTable.getHeaderGroups().map((headerGroup) => (
                      <TableRow key={headerGroup.id}>
                        {headerGroup.headers.map((header) => (
                          <TableHead key={header.id} className="text-xs font-semibold uppercase tracking-wider py-3">
                            <div 
                              className={`flex items-center gap-1.5 ${header.column.getCanSort() ? 'cursor-pointer select-none hover:text-foreground transition-colors' : ''}`}
                              onClick={header.column.getToggleSortingHandler()}
                            >
                              {flexRender(header.column.columnDef.header, header.getContext())}
                              {{ asc: " ↑", desc: " ↓" }[header.column.getIsSorted() as string] ?? null}
                            </div>
                          </TableHead>
                        ))}
                      </TableRow>
                    ))}
                  </TableHeader>
                  <TableBody>
                    {tradesTable.getRowModel().rows.map((row) => (
                      <TableRow key={row.id} className="hover:bg-muted/30">
                        {row.getVisibleCells().map((cell) => (
                          <TableCell key={cell.id} className="py-2 text-sm">
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <div className="h-[200px] flex items-center justify-center text-muted-foreground text-sm">No trades found</div>
            )}
          </CardContent>
        </Card>

        {/* AI Analysis Panel */}
        <Card className="bg-card border-border shadow-sm overflow-hidden">
          <CardHeader className="border-b border-border pb-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-primary/10">
                  <BrainCircuit className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    AI Strategy Analyst
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                      <Sparkles className="w-2.5 h-2.5" /> Groq · Llama 3.3 70B
                    </span>
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">Live analysis of your backtest by a quantitative finance LLM</p>
                </div>
              </div>
              {aiQuery.data && (
                <span className="text-[10px] text-muted-foreground font-mono hidden sm:block">
                  Generated {new Date(aiQuery.data.generatedAt).toLocaleTimeString()}
                </span>
              )}
            </div>
          </CardHeader>
          <CardContent className="pt-5">
            {aiQuery.isLoading ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground mb-4">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  Asking Groq to analyse your backtest…
                </div>
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="space-y-1.5">
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-5/6" />
                  </div>
                ))}
              </div>
            ) : aiQuery.error ? (
              <div className="text-sm text-red-500 flex items-center gap-2 py-4">
                <span>⚠</span> AI analysis unavailable — check your GROQ_API_KEY secret.
              </div>
            ) : aiQuery.data ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Summary spans full width */}
                <div className="md:col-span-2 p-4 rounded-lg bg-primary/5 border border-primary/15">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-primary mb-2">Executive Summary</p>
                  <p className="text-sm text-foreground leading-relaxed">{aiQuery.data.summary}</p>
                </div>

                <div className="p-4 rounded-lg bg-muted/30 border border-border">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
                    <BarChart3Icon className="w-3 h-3" /> Return Analysis
                  </p>
                  <p className="text-sm text-foreground leading-relaxed">{aiQuery.data.returnAnalysis}</p>
                </div>

                <div className="p-4 rounded-lg bg-muted/30 border border-border">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
                    <ArrowDownIcon className="w-3 h-3" /> Risk Analysis
                  </p>
                  <p className="text-sm text-foreground leading-relaxed">{aiQuery.data.riskAnalysis}</p>
                </div>

                <div className="p-4 rounded-lg bg-muted/30 border border-border">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
                    <ArrowUpIcon className="w-3 h-3" /> Trade Quality
                  </p>
                  <p className="text-sm text-foreground leading-relaxed">{aiQuery.data.tradeQuality}</p>
                </div>

                {/* Verdict */}
                <div className="p-4 rounded-lg bg-green-500/5 border border-green-500/20">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-green-500 mb-2 flex items-center gap-1.5">
                    <Sparkles className="w-3 h-3" /> Verdict
                  </p>
                  <p className="text-sm font-medium text-foreground leading-relaxed">{aiQuery.data.verdict}</p>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
