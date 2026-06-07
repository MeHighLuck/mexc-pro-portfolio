import React from "react";
import axios from "axios";

type PortfolioCoin = {
  asset: string;
  free: number;
  total: number;
  price: number | null;
  valueUsdt: number;
};

type StopLossState = {
  active: boolean;
  threshold: number;
  armedValue: number | null;
  armedAt: number | null;
};

type PortfolioResponse = {
  intCoins: PortfolioCoin[];
  intTotal: number;
  fullCoins: PortfolioCoin[];
  stopLoss: StopLossState;
};

export function App() {
  const [loading, setLoading] = React.useState(false);
  const [actionLoading, setActionLoading] = React.useState<"sell" | "sl" | null>(null);
  const [limitLoading, setLimitLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [data, setData] = React.useState<PortfolioResponse | null>(null);
  const [thresholdInput, setThresholdInput] = React.useState("");
  const [limitInput, setLimitInput] = React.useState("");
  const [skipConfirm, setSkipConfirm] = React.useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem("mexc_skip_confirm") === "1";
    } catch {
      return false;
    }
  });
  const [lastSyncAt, setLastSyncAt] = React.useState<Date | null>(null);

  const loadPortfolio = React.useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;
      try {
        if (!silent) {
          setLoading(true);
        }
        setError(null);
        const res = await axios.get<PortfolioResponse>("/api/portfolio");
        setData(res.data);
        setLastSyncAt(new Date());
      } catch (e: any) {
        setError(e?.message || "Не удалось загрузить портфель");
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    []
  );

  React.useEffect(() => {
    loadPortfolio();
  }, [loadPortfolio]);

  // Автообновление портфеля каждые 5 секунд
  React.useEffect(() => {
    const id = window.setInterval(() => {
      loadPortfolio({ silent: true });
    }, 5000);
    return () => window.clearInterval(id);
  }, [loadPortfolio]);

  React.useEffect(() => {
    try {
      window.localStorage.setItem("mexc_skip_confirm", skipConfirm ? "1" : "0");
    } catch {
      // ignore
    }
  }, [skipConfirm]);

  const handleSellAll = async () => {
    try {
      setActionLoading("sell");
      setError(null);
      await axios.post("/api/sell-market");
      await loadPortfolio();
    } catch (e: any) {
      setError(e?.message || "Не удалось выполнить продажу");
    } finally {
      setActionLoading(null);
    }
  };

  const runWithConfirm = async (percent: number) => {
    if (!skipConfirm) {
      const ok = window.confirm(
        `Вы уверены, что хотите разместить лимитные ордера на продажу всего портфеля с наценкой ${percent.toFixed(
          2
        )}%?`
      );
      if (!ok) return;
    }
    try {
      setLimitLoading(true);
      setError(null);
      await axios.post("/api/sell-limit", { percent });
      await loadPortfolio();
    } catch (e: any) {
      setError(e?.message || "Не удалось выставить лимитные ордера");
    } finally {
      setLimitLoading(false);
    }
  };

  const handleSetStopLoss = async () => {
    const value = parseFloat(thresholdInput.replace(",", "."));
    if (!isFinite(value) || value <= 0) {
      setError("Введите корректный порог в USDT");
      return;
    }
    try {
      setActionLoading("sl");
      setError(null);
      await axios.post("/api/stop-loss/set", { threshold: value });
      await loadPortfolio();
    } catch (e: any) {
      setError(e?.message || "Не удалось установить Stop-Loss");
    } finally {
      setActionLoading(null);
    }
  };

  const handleCancelStopLoss = async () => {
    try {
      setActionLoading("sl");
      setError(null);
      await axios.post("/api/stop-loss/cancel");
      await loadPortfolio();
    } catch (e: any) {
      setError(e?.message || "Не удалось отменить Stop-Loss");
    } finally {
      setActionLoading(null);
    }
  };

  const slActive = data?.stopLoss.active;

  const spotTotal =
    data?.fullCoins?.reduce((sum, c) => sum + (Number.isFinite(c.valueUsdt) ? c.valueUsdt : 0), 0) ?? 0;

  return (
    <div className="min-h-screen flex flex-col items-center px-4 py-8 gap-6 text-slate-100">
      <header className="w-full max-w-6xl flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">MEXC Pro Terminal</h1>
          <p className="mt-1 text-xs uppercase tracking-[0.18em] text-slate-500">
            Secure local interface · Real-time monitoring
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <span>Last sync</span>
            <span className="rounded-md bg-slate-900/80 px-3 py-1 font-mono text-slate-200">
              {lastSyncAt ? lastSyncAt.toLocaleTimeString() : "--:--:--"}
            </span>
          </div>
          <button
            onClick={loadPortfolio}
            disabled={loading}
            className="rounded-lg bg-slate-900/80 px-3 py-2 text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            ⟳
          </button>
        </div>
      </header>

      {error && (
        <div className="w-full max-w-6xl rounded-md border border-red-500/60 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <main className="w-full max-w-6xl space-y-6">
        {/* Top row: Int. portfolio + hero text */}
        <section className="grid gap-4 lg:grid-cols-[2fr,3fr]">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 px-5 py-5 shadow-[0_0_40px_rgba(15,23,42,0.9)]">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Int. Portfolio</p>
            <div className="mt-4 text-4xl font-semibold">
              {data ? data.intTotal.toFixed(2) : "0.00"}{" "}
              <span className="text-base text-slate-400">USDT</span>
            </div>
            <p className="mt-2 text-xs text-slate-500">Active coins under management</p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 px-5 py-5 flex flex-col justify-center">
            <h2 className="text-lg font-semibold">
              Портфель MEXC — контроль одним нажатием
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Локальный интерфейс. Ключи только у тебя. Данные обновляются каждые 5 секунд.
            </p>
          </div>
        </section>

        {/* Middle row: Status + Actions */}
        <section className="grid gap-4 lg:grid-cols-[2fr,3fr]">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 px-5 py-5 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Статус</p>
            <div className="space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Стоп-лосс</span>
                <span className={slActive ? "text-emerald-300" : "text-slate-400"}>
                  {slActive ? "Активен" : "Не активен"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Уровень</span>
                <span className="text-slate-200">
                  {slActive ? `${data?.stopLoss.threshold.toFixed(2)} USDT` : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Активирован при</span>
                <span className="text-slate-200">
                  {slActive && data?.stopLoss.armedValue != null
                    ? `${data.stopLoss.armedValue.toFixed(2)} USDT`
                    : "—"}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 px-5 py-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                Actions
              </p>
              <label className="flex items-center gap-2 text-[11px] text-slate-400">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-sky-500"
                  checked={skipConfirm}
                  onChange={(e) => setSkipConfirm(e.target.checked)}
                />
                <span>не спрашивать подтверждение</span>
              </label>
            </div>

            <div className="space-y-3">
              <button
                onClick={handleSellAll}
                disabled={actionLoading === "sell" || loading}
                className="w-full rounded-xl bg-rose-600 px-4 py-3 text-sm font-semibold text-white shadow-[0_0_35px_rgba(244,63,94,0.6)] hover:bg-rose-500 disabled:opacity-50"
              >
                {actionLoading === "sell" ? "Продаю всё по рынку..." : "Продать всё по рынку"}
              </button>
              <p className="text-[11px] text-rose-300/80">
                Это продаст все не-стейбл монеты с доступным балансом немедленно.
              </p>
            </div>

            <div className="mt-4 flex flex-wrap gap-2 text-xs">
              <button
                onClick={() => runWithConfirm(0.05)}
                disabled={limitLoading || loading}
                className="rounded-full border border-slate-600 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
              >
                +0.05% лимитом
              </button>
              <button
                onClick={() => runWithConfirm(0.2)}
                disabled={limitLoading || loading}
                className="rounded-full border border-slate-600 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
              >
                +0.20% лимитом
              </button>
              <button
                onClick={() => runWithConfirm(0.5)}
                disabled={limitLoading || loading}
                className="rounded-full border border-slate-600 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
              >
                +0.50% лимитом
              </button>
            </div>

            <div className="mt-3 grid gap-3 md:grid-cols-[2fr,1fr,auto] items-center text-sm">
              <div>
                <label className="block text-slate-300 mb-1">Уровень стоп-лосса (USDT)</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  placeholder="например, 1500"
                  className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-sky-500"
                  value={thresholdInput}
                  onChange={(e) => setThresholdInput(e.target.value)}
                />
              </div>
              <div className="text-xs text-slate-500">USDT</div>
              <div className="flex flex-col gap-2">
                <button
                  onClick={handleSetStopLoss}
                  disabled={actionLoading === "sl" || loading}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white shadow-[0_0_30px_rgba(56,189,248,0.7)] hover:bg-sky-500 disabled:opacity-50"
                >
                  {slActive ? "Обновить стоп-лосс" : "Включить стоп-лосс"}
                </button>
                {slActive && (
                  <button
                    onClick={handleCancelStopLoss}
                    disabled={actionLoading === "sl" || loading}
                    className="rounded-lg border border-slate-600 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                  >
                    Отключить
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-[2fr,auto] items-center text-sm">
              <div>
                <label className="block text-slate-300 mb-1">Лимитная наценка (%, для продажи)</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  placeholder="напр. 1.5"
                  className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-sky-500"
                  value={limitInput}
                  onChange={(e) => setLimitInput(e.target.value)}
                />
              </div>
              <button
                onClick={() => {
                  const v = parseFloat(limitInput.replace(",", "."));
                  if (!isFinite(v) || v <= 0) {
                    setError("Введите корректную наценку для лимитной продажи (%)");
                    return;
                  }
                  runWithConfirm(v);
                }}
                disabled={limitLoading || loading}
                className="h-10 rounded-lg bg-slate-800 px-6 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
              >
                {limitLoading ? "Выставление..." : "Продать лимитом"}
              </button>
            </div>
          </div>
        </section>

        {/* Bottom row: tables */}
        <section className="grid gap-4 lg:grid-cols-[2fr,2fr]">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
              <p className="text-sm font-medium">Интеллектуальный портфель</p>
              <span className="text-xs text-slate-500">Монеты под контролем бота</span>
            </div>
            <div className="min-w-full overflow-x-auto">
              {data && data.intCoins.length > 0 ? (
                <table className="min-w-full text-xs">
                  <thead className="bg-slate-900/80 text-slate-400">
                    <tr>
                      <th className="px-4 py-2 text-left font-medium">Монета</th>
                      <th className="px-4 py-2 text-left font-medium">Кол-во</th>
                      <th className="px-4 py-2 text-left font-medium">Цена</th>
                      <th className="px-4 py-2 text-right font-medium">≈ USDT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {data.intCoins.map((coin) => (
                      <tr key={coin.asset} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2 font-medium text-slate-100">{coin.asset}</td>
                        <td className="px-4 py-2 text-slate-300">
                          {coin.free.toFixed(6)}{" "}
                          <span className="text-[10px] text-slate-500">
                            ({(coin.total ?? coin.free).toFixed(6)} total)
                          </span>
                        </td>
                        <td className="px-4 py-2 text-slate-300">
                          {coin.price !== null ? `${coin.price.toFixed(4)} USDT` : "—"}
                        </td>
                        <td className="px-4 py-2 text-right text-slate-100">
                          {coin.valueUsdt.toFixed(2)}{" "}
                          <span className="text-[10px] text-slate-500">USDT</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="px-5 py-4 text-xs text-slate-400">
                  {loading ? "Загрузка..." : "Нет монет в интеллектуальном портфеле."}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
              <p className="text-sm font-medium">Реальный спотовый портфель</p>
              <span className="text-xs font-semibold text-emerald-300">
                {spotTotal.toFixed(2)} USDT
              </span>
            </div>
            <div className="min-w-full overflow-x-auto">
              {data && data.fullCoins.length > 0 ? (
                <table className="min-w-full text-xs">
                  <thead className="bg-slate-900/80 text-slate-400">
                    <tr>
                      <th className="px-4 py-2 text-left font-medium">Монета</th>
                      <th className="px-4 py-2 text-left font-medium">Свободно</th>
                      <th className="px-4 py-2 text-left font-medium">Цена</th>
                      <th className="px-4 py-2 text-right font-medium">≈ USDT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {data.fullCoins.map((coin) => (
                      <tr key={coin.asset} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2 font-medium text-slate-100">{coin.asset}</td>
                        <td className="px-4 py-2 text-slate-300">
                          {coin.total.toFixed(6)}
                        </td>
                        <td className="px-4 py-2 text-slate-300">
                          {coin.price !== null ? `${coin.price.toFixed(4)} USDT` : "—"}
                        </td>
                        <td className="px-4 py-2 text-right text-slate-100">
                          {coin.valueUsdt.toFixed(2)}{" "}
                          <span className="text-[10px] text-slate-500">USDT</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="px-5 py-4 text-xs text-slate-400">
                  {loading ? "Загрузка..." : "Нет активов для отображения."}
                </div>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

