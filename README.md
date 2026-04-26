# Stellar Simple Payment dApp

Beginner-friendly React dApp for Stellar Testnet. It connects to Freighter, shows the connected wallet address, fetches the XLM balance, and sends testnet XLM payments.

## Requirements

- Node.js 20+ recommended
- Freighter wallet browser extension
- Stellar Testnet account funded with testnet XLM

## Install dependencies

```bash
npm install
```

## Run locally

```bash
npm run dev
```

Then open the local URL shown by Vite in your terminal.

## Build for production

```bash
npm run build
```

## Freighter setup

1. Install Freighter from the official wallet site or browser extension marketplace.
2. Create or import a wallet.
3. Switch the wallet network to `Stellar Testnet`.
4. Approve connection requests from this dApp.

## Get testnet XLM

Use Stellar Friendbot to fund a testnet account:

https://laboratory.stellar.org/#account-creator?network=test

If your connected wallet has not been funded yet, the app will show an account-not-funded message when it tries to load the balance.

## Test a payment

1. Connect Freighter.
2. Confirm the connected wallet address is shown.
3. Verify the XLM balance appears.
4. Enter a Stellar testnet public key as the recipient.
5. Enter an amount of XLM.
6. Submit the payment and approve the signature in Freighter.
7. Check the success or failure message and the returned transaction hash.

## Testnet only

This project is intentionally limited to Stellar Testnet. Do not use it for mainnet transactions.
