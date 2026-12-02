# NORTHSTAR — Paper Terminal

A browser-based trading-terminal UI prototype with synthetic candles and simulated orders. It does **not** connect to a broker or place real trades.

## Run locally

Because `app.js` uses an ES module import from jsDelivr, serve the folder over HTTP rather than opening `index.html` directly.

```bash
python -m http.server 8000
```

Then open <http://localhost:8000>.

## Deploy to GitHub Pages

1. Create a GitHub repository and upload `index.html`, `styles.css`, `app.js`, and `README.md`.
2. In repository **Settings → Pages**, choose **Deploy from a branch**.
3. Select the main branch and `/ (root)` folder, then save.
4. Open the Pages URL after GitHub finishes publishing.

## Included interactions

- 1 / 2 / 4 chart layouts; each chart has its own timeframe selector.
- Synthetic candlestick stream for USTEC, US500, XAUUSD, and EURUSD.
- Candles / line / OHLC bars; EMA 20 overlay.
- Drawing tools: cursor, crosshair, trend line, horizontal line, vertical line, ray, measure, text note, erase last drawing.
- Simulated market Buy/Sell and pending Limit orders.
- Open positions, floating P/L, stop loss and take profit.
- Drag SL / TP / pending-order lines vertically on the chart to edit their prices.
- Pending-order fills and SL/TP triggers use the synthetic price stream.

## Notes

- Prices are fabricated locally and are not market quotes.
- P/L uses a simplified multiplier of 1 USD per price point per quantity unit.
- The chart uses TradingView Lightweight Charts v5.3.0 from jsDelivr. Lightweight Charts is open source; see the [official documentation](https://tradingview.github.io/lightweight-charts/docs) and [license](https://github.com/tradingview/lightweight-charts/blob/master/LICENSE).
- Attribution notice: “TradingView Lightweight Charts™ — Copyright (с) 2025 TradingView, Inc. https://www.tradingview.com/”. This notice is also visible in the page footer.
