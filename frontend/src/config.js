import { defineChain } from 'viem';

const trimSlash = (url) => (url || '').replace(/\/+$/, '');

const rawApiUrl = trimSlash(
  import.meta.env.VITE_API_URL || 'https://monad-2p4x.onrender.com'
);

function deriveWsBase(httpUrl) {
  if (httpUrl.startsWith('https://')) {
    return 'wss://' + httpUrl.slice('https://'.length);
  }
  if (httpUrl.startsWith('http://')) {
    return 'ws://' + httpUrl.slice('http://'.length);
  }
  return httpUrl;
}

const wsBase = deriveWsBase(rawApiUrl);

export const CONFIG = {
  MOCK_MODE: String(import.meta.env.VITE_MOCK_MODE ?? 'false').toLowerCase() === 'true',
  API_URL: rawApiUrl,
  WS_STAGE_URL: `${wsBase}/ws/stage`,
  WS_PLAY_URL: `${wsBase}/ws/play`,
  CONTRACT_ADDRESS:
    import.meta.env.VITE_CONTRACT_ADDRESS || '0x5F4c37C2936019A74186bcc699Be3642AeFBc210',
  RPC_URL: import.meta.env.VITE_RPC_URL || 'https://testnet-rpc.monad.xyz',
  EXPLORER_URL: trimSlash(
    import.meta.env.VITE_EXPLORER_URL || 'https://testnet.monadexplorer.com'
  ),
  CHAIN_ID: 10143,
  JAMMER_FEE_MON: '0.005',
  MIN_BALANCE_FOR_JAMMER: 0.006,
  SPONSOR_FUND_MON: 0.03,
  CAPTURE_RADIUS: 40,
  WS_RECONNECT_MS: 1500,
};

export const monadTestnet = defineChain({
  id: CONFIG.CHAIN_ID,
  name: 'Monad Testnet',
  nativeCurrency: {
    name: 'MON',
    symbol: 'MON',
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: [CONFIG.RPC_URL],
    },
  },
  blockExplorers: {
    default: {
      name: 'Monad Explorer',
      url: CONFIG.EXPLORER_URL,
    },
  },
  testnet: true,
});

export function txExplorerUrl(txHash) {
  if (!txHash) return CONFIG.EXPLORER_URL;
  return `${CONFIG.EXPLORER_URL}/tx/${txHash}`;
}

export function addrExplorerUrl(address) {
  if (!address) return CONFIG.EXPLORER_URL;
  return `${CONFIG.EXPLORER_URL}/address/${address}`;
}

export function shortHex(value, head = 6, tail = 4) {
  if (!value || value.length <= head + tail + 2) return value || '';
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}
