# MEXC Pro Portfolio

A professional portfolio management tool for MEXC cryptocurrency exchange.

## Features

- Real-time portfolio tracking
- Market sell all positions with one click
- Limit sell all positions with custom price offset
- Stop-Loss automation — monitors portfolio value and sells automatically on threshold breach
- Stablecoin-aware — never sells USDT, USDC, BUSD

## Tech Stack

- React 19 + TypeScript
- Vite 6
- Express.js
- Tailwind CSS v4
- MEXC Spot API v3

## Setup

1. Clone the repository
2. Install dependencies:
   ```bash
   npm install
   ```
3. Create `.env` file:
   ```
   MEXC_API_KEY=your_api_key
   MEXC_API_SECRET=your_api_secret
   ```
4. Run:
   ```bash
   npm run dev
   ```

## License

MIT
