import { createPublicClient, createWalletClient, formatEther, http, parseEther } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import PhantomRadarAbi from '../abi/PhantomRadar.json';
import { CONFIG, monadTestnet } from '../config.js';
import {
  mockDeployJammerTx,
  mockFundPrizePool,
  mockGetBalance,
  mockSendPingTx,
} from './mockEngine.js';

const PK_STORAGE_KEY = 'phantom_radar_pk';

let _publicClient = null;
let _walletClient = null;
let _cachedPk = null;

function clampCoord(val) {
  return Math.max(0, Math.min(1000, Math.round(Number(val) || 0)));
}

export function getOrCreateBurnerAccount() {
  let pk = localStorage.getItem(PK_STORAGE_KEY);
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) {
    pk = generatePrivateKey();
    localStorage.setItem(PK_STORAGE_KEY, pk);
  }
  return privateKeyToAccount(pk);
}

export function getPublicClient() {
  if (!_publicClient) {
    _publicClient = createPublicClient({
      chain: monadTestnet,
      transport: http(CONFIG.RPC_URL),
      pollingInterval: 200,
    });
  }
  return _publicClient;
}

export function getWalletClient() {
  const account = getOrCreateBurnerAccount();
  const pk = localStorage.getItem(PK_STORAGE_KEY);
  if (!_walletClient || _cachedPk !== pk) {
    _cachedPk = pk;
    _walletClient = createWalletClient({
      account,
      chain: monadTestnet,
      transport: http(CONFIG.RPC_URL),
    });
  }
  return { walletClient: _walletClient, account };
}

export async function fetchMonBalance(address) {
  if (CONFIG.MOCK_MODE) {
    return mockGetBalance(address);
  }
  const client = getPublicClient();
  const wei = await client.getBalance({ address });
  return Number(formatEther(wei));
}

export async function sendPingTx(rawX, rawY) {
  const x = clampCoord(rawX);
  const y = clampCoord(rawY);
  const { walletClient, account } = getWalletClient();

  if (CONFIG.MOCK_MODE) {
    return mockSendPingTx(account.address, x, y);
  }

  const publicClient = getPublicClient();
  const t0 = performance.now();

  const txHash = await walletClient.writeContract({
    account,
    address: CONFIG.CONTRACT_ADDRESS,
    abi: PhantomRadarAbi,
    functionName: 'sendPing',
    args: [x, y],
  });

  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
    pollingInterval: 200,
    timeout: 20_000,
  });

  if (receipt.status === 'reverted') {
    throw new Error('Monad işlemi geri çevrildi (tur aktif olmayabilir).');
  }

  const latencyMs = Math.max(80, Math.round(performance.now() - t0));
  return { txHash, latencyMs, x, y, address: account.address };
}

export async function deployJammerTx(rawX, rawY) {
  const x = clampCoord(rawX);
  const y = clampCoord(rawY);
  const { walletClient, account } = getWalletClient();

  if (CONFIG.MOCK_MODE) {
    return mockDeployJammerTx(account.address, x, y);
  }

  const publicClient = getPublicClient();
  const t0 = performance.now();

  const txHash = await walletClient.writeContract({
    account,
    address: CONFIG.CONTRACT_ADDRESS,
    abi: PhantomRadarAbi,
    functionName: 'deployJammer',
    args: [x, y],
    value: parseEther(CONFIG.JAMMER_FEE_MON),
  });

  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
    pollingInterval: 200,
    timeout: 20_000,
  });

  if (receipt.status === 'reverted') {
    throw new Error('Jammer işlemi geri çevrildi (bakiye veya aktif tur kontrol et).');
  }

  const latencyMs = Math.max(80, Math.round(performance.now() - t0));
  return { txHash, latencyMs, x, y, address: account.address };
}

export async function fundPrizePoolTx(amountMon = '0.05', sponsorLabel = 'B2B Sponsor') {
  const cleanAmt = String(Math.max(0.001, Number(amountMon) || 0.05));

  if (CONFIG.MOCK_MODE) {
    return mockFundPrizePool(cleanAmt, sponsorLabel);
  }

  const { walletClient, account } = getWalletClient();
  const publicClient = getPublicClient();
  const t0 = performance.now();

  const txHash = await walletClient.writeContract({
    account,
    address: CONFIG.CONTRACT_ADDRESS,
    abi: PhantomRadarAbi,
    functionName: 'fundPrizePool',
    args: [],
    value: parseEther(cleanAmt),
  });

  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
    pollingInterval: 200,
    timeout: 20_000,
  });

  if (receipt.status === 'reverted') {
    throw new Error('fundPrizePool işlemi geri çevrildi (bakiye kontrol et).');
  }

  const latencyMs = Math.max(80, Math.round(performance.now() - t0));
  return {
    ok: true,
    txHash,
    latencyMs,
    amountMon: cleanAmt,
    address: account.address,
  };
}
