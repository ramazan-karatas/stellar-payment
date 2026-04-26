import React, { useEffect, useState } from 'react';
const HORIZON_URL = 'https://horizon-testnet.stellar.org';
const NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015';

const initialTxState = {
  type: '',
  message: '',
  hash: '',
};

function formatResultCode(code) {
  if (!code || typeof code !== 'string') {
    return '';
  }

  return code.replaceAll('_', ' ');
}

function getHorizonErrorMessage(error) {
  const response = error?.response;
  const resultCodes = response?.data?.extras?.result_codes;
  const operationCode = resultCodes?.operations?.[0];
  const transactionCode = resultCodes?.transaction;

  if (operationCode === 'op_no_destination') {
    return 'Recipient account does not exist on Stellar Testnet. Fund it first with Friendbot.';
  }

  if (operationCode === 'op_underfunded') {
    return 'The connected wallet does not have enough XLM to send this payment and cover the network fee.';
  }

  if (operationCode === 'op_low_reserve') {
    return 'This payment would leave the sender below Stellar minimum reserve requirements.';
  }

  if (operationCode === 'op_cross_self') {
    return 'The recipient address is invalid for this payment.';
  }

  if (transactionCode === 'tx_bad_auth') {
    return 'Transaction authorization failed. Reconnect Freighter and try signing again.';
  }

  if (transactionCode === 'tx_insufficient_balance') {
    return 'The wallet balance is too low to cover the transaction.';
  }

  if (transactionCode || operationCode) {
    const details = [transactionCode, operationCode]
      .filter(Boolean)
      .map(formatResultCode)
      .join(' / ');

    return `Transaction failed: ${details}.`;
  }

  if (response?.data?.detail) {
    return response.data.detail;
  }

  return '';
}

function getErrorMessage(error, fallback) {
  if (!error) {
    return fallback;
  }

  const horizonErrorMessage = getHorizonErrorMessage(error);
  if (horizonErrorMessage) {
    return horizonErrorMessage;
  }

  if (typeof error === 'string') {
    return error;
  }

  if (typeof error.message === 'string' && error.message.trim()) {
    return error.message;
  }

  if (typeof error.type === 'string' && error.type.trim()) {
    return error.type;
  }

  return fallback;
}

async function loadFreighterApi() {
  const module = await import('@stellar/freighter-api');
  return module.default ?? module;
}

async function loadStellarSdk() {
  return import('@stellar/stellar-sdk');
}

async function createServer() {
  const { Horizon } = await loadStellarSdk();
  return new Horizon.Server(HORIZON_URL);
}

function App() {
  const [walletAddress, setWalletAddress] = useState('');
  const [balance, setBalance] = useState('');
  const [isWalletReady, setIsWalletReady] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isRefreshingBalance, setIsRefreshingBalance] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [walletError, setWalletError] = useState('');
  const [balanceError, setBalanceError] = useState('');
  const [txState, setTxState] = useState(initialTxState);
  const [formValues, setFormValues] = useState({
    recipient: '',
    amount: '',
  });

  useEffect(() => {
    checkWalletAvailability();
  }, []);

  useEffect(() => {
    if (!walletAddress) {
      setBalance('');
      return;
    }

    fetchBalance(walletAddress);
  }, [walletAddress]);

  async function checkWalletAvailability() {
    try {
      const { isConnected } = await loadFreighterApi();
      const response = await isConnected();
      setIsWalletReady(Boolean(response?.isConnected));
      setWalletError(getErrorMessage(response?.error, ''));
    } catch (error) {
      setIsWalletReady(false);
      setWalletError('Unable to detect Freighter wallet.');
    }
  }

  async function connectWallet() {
    setIsConnecting(true);
    setWalletError('');
    setBalanceError('');
    setTxState(initialTxState);

    try {
      const { getAddress, getNetworkDetails, requestAccess } = await loadFreighterApi();
      const accessResponse = await requestAccess();

      if (accessResponse?.error || !accessResponse?.address) {
        throw new Error(getErrorMessage(accessResponse?.error, 'Wallet connection failed.'));
      }

      const networkResponse = await getNetworkDetails();

      if (
        networkResponse?.error ||
        networkResponse?.networkPassphrase !== NETWORK_PASSPHRASE
      ) {
        throw new Error('Freighter must be switched to Stellar Testnet.');
      }

      const addressResponse = await getAddress();

      if (addressResponse?.error || !addressResponse?.address) {
        throw new Error(
          getErrorMessage(addressResponse?.error, 'Unable to read wallet address.'),
        );
      }

      setWalletAddress(addressResponse.address);
    } catch (error) {
      setWalletAddress('');
      setWalletError(getErrorMessage(error, 'Wallet connection failed.'));
    } finally {
      setIsConnecting(false);
    }
  }

  function disconnectWallet() {
    setWalletAddress('');
    setBalance('');
    setBalanceError('');
    setTxState(initialTxState);
    setFormValues({
      recipient: '',
      amount: '',
    });
  }

  async function fetchBalance(address = walletAddress) {
    if (!address) {
      return;
    }

    setIsRefreshingBalance(true);
    setBalanceError('');

    try {
      const server = await createServer();
      const account = await server.loadAccount(address);
      const nativeBalance = account.balances.find(
        (item) => item.asset_type === 'native',
      );

      setBalance(nativeBalance?.balance || '0');
    } catch (error) {
      setBalance('');
      if (error?.response?.status === 404) {
        setBalanceError('Account not funded yet. Use Friendbot to receive testnet XLM.');
      } else {
        setBalanceError('Unable to fetch XLM balance from Stellar Testnet.');
      }
    } finally {
      setIsRefreshingBalance(false);
    }
  }

  function handleInputChange(event) {
    const { name, value } = event.target;
    setFormValues((current) => ({
      ...current,
      [name]: value,
    }));
  }

  async function handleSendPayment(event) {
    event.preventDefault();

    if (!walletAddress) {
      setTxState({
        type: 'error',
        message: 'Connect your Freighter wallet before sending a payment.',
        hash: '',
      });
      return;
    }

    setIsSending(true);
    setTxState(initialTxState);

    try {
      const { Account, Asset, BASE_FEE, Operation, Transaction, TransactionBuilder } =
        await loadStellarSdk();
      const { signTransaction } = await loadFreighterApi();
      const server = await createServer();
      const sourceAccount = await server.loadAccount(walletAddress);

      // The SDK expects an Account object to build and sequence the payment.
      const account = new Account(sourceAccount.accountId(), sourceAccount.sequence);

      const transaction = new TransactionBuilder(account, {
        fee: BASE_FEE,
        networkPassphrase: NETWORK_PASSPHRASE,
      })
        .addOperation(
          Operation.payment({
            destination: formValues.recipient.trim(),
            asset: Asset.native(),
            amount: formValues.amount.trim(),
          }),
        )
        .setTimeout(180)
        .build();

      const signedResponse = await signTransaction(transaction.toXDR(), {
        address: walletAddress,
        networkPassphrase: NETWORK_PASSPHRASE,
      });

      if (signedResponse?.error || !signedResponse?.signedTxXdr) {
        throw new Error(
          getErrorMessage(signedResponse?.error, 'Transaction signing failed.'),
        );
      }

      const signedTransaction = new Transaction(
        signedResponse.signedTxXdr,
        NETWORK_PASSPHRASE,
      );
      const submission = await server.submitTransaction(signedTransaction);

      setTxState({
        type: 'success',
        message: 'Transaction successful',
        hash: submission.hash,
      });

      setFormValues({
        recipient: '',
        amount: '',
      });

      await fetchBalance(walletAddress);
    } catch (error) {
      setTxState({
        type: 'error',
        message: getErrorMessage(error, 'Transaction failed'),
        hash: '',
      });
    } finally {
      setIsSending(false);
    }
  }

  return (
    <main className="app-shell">
      <section className="app-card">
        <p className="eyebrow">Level 1 Stellar Testnet dApp</p>
        <h1>Stellar Testnet Payment dApp</h1>
        <p className="description">
          Connect your Freighter wallet, check your XLM balance, and send testnet XLM.
        </p>

        <div className="wallet-actions">
          <button
            className="primary-button"
            onClick={connectWallet}
            disabled={isConnecting || !isWalletReady || Boolean(walletAddress)}
            type="button"
          >
            {isConnecting ? 'Connecting...' : 'Connect Freighter Wallet'}
          </button>

          <button
            className="secondary-button"
            onClick={disconnectWallet}
            disabled={!walletAddress}
            type="button"
          >
            Disconnect Wallet
          </button>
        </div>

        {!isWalletReady && (
          <p className="status error">
            Freighter wallet was not detected. Install Freighter and reload the page.
          </p>
        )}

        {walletError && <p className="status error">{walletError}</p>}

        <div className="info-grid">
          <article className="info-card">
            <p className="card-label">Connected Wallet</p>
            <p className="mono-text">{walletAddress || 'Not connected yet'}</p>
          </article>

          <article className="info-card">
            <div className="card-header">
              <p className="card-label">XLM Balance</p>
              <button
                className="text-button"
                onClick={() => fetchBalance()}
                disabled={!walletAddress || isRefreshingBalance}
                type="button"
              >
                {isRefreshingBalance ? 'Refreshing...' : 'Refresh balance'}
              </button>
            </div>
            <p className="balance-value">{balance ? `${balance} XLM` : '--'}</p>
            {balanceError && <p className="status error">{balanceError}</p>}
          </article>
        </div>

        <form className="payment-form" onSubmit={handleSendPayment}>
          <h2>Send Testnet XLM</h2>

          <label htmlFor="recipient">Recipient Address</label>
          <input
            id="recipient"
            name="recipient"
            onChange={handleInputChange}
            placeholder="G..."
            required
            type="text"
            value={formValues.recipient}
          />

          <label htmlFor="amount">Amount</label>
          <input
            id="amount"
            min="0.0000001"
            name="amount"
            onChange={handleInputChange}
            placeholder="10"
            required
            step="0.0000001"
            type="number"
            value={formValues.amount}
          />

          <button
            className="primary-button"
            disabled={isSending || !walletAddress}
            type="submit"
          >
            {isSending ? 'Sending...' : 'Send XLM'}
          </button>
        </form>

        <section className="result-card">
          <h2>Transaction Result</h2>
          {!txState.message && <p>No transaction submitted yet.</p>}
          {txState.message && (
            <>
              <p className={`status ${txState.type === 'success' ? 'success' : 'error'}`}>
                {txState.message}
              </p>
              {txState.hash && (
                <p className="mono-text break-text">Transaction Hash: {txState.hash}</p>
              )}
            </>
          )}
        </section>
      </section>
    </main>
  );
}

export default App;
