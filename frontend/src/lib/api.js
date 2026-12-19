import { CONFIG } from '../config.js';
import {
  mockAdminCancelRound,
  mockAdminRunSwarm,
  mockAdminStartRound,
  mockGetRoundStatus,
  mockJoinGame,
  mockSubscribePlay,
  mockSubscribeStage,
  mockVerifyJammer,
  mockVerifyPing,
} from './mockEngine.js';

async function apiFetch(path, options = {}) {
  const url = `${CONFIG.API_URL}${path}`;
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const msg =
      (data && (data.detail || data.message || data.error)) ||
      `Sunucu hatası (${res.status})`;
    const err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    err.status = res.status;
    throw err;
  }

  return data;
}

export async function joinGame(address, nickname) {
  if (CONFIG.MOCK_MODE) {
    return mockJoinGame(address, nickname);
  }
  return apiFetch('/api/join', {
    method: 'POST',
    body: JSON.stringify({ address, nickname }),
  });
}

export async function verifyPing({ txHash, address, nickname, x, y, latencyMs }) {
  if (CONFIG.MOCK_MODE) {
    return mockVerifyPing({ txHash, address, nickname, x, y, latencyMs });
  }
  return apiFetch('/api/verify-ping', {
    method: 'POST',
    body: JSON.stringify({ txHash, address, nickname, x, y, latencyMs }),
  });
}

export async function verifyJammer({ txHash, address, nickname, x, y, latencyMs }) {
  if (CONFIG.MOCK_MODE) {
    return mockVerifyJammer({ txHash, address, nickname, x, y, latencyMs });
  }
  return apiFetch('/api/verify-jammer', {
    method: 'POST',
    body: JSON.stringify({ txHash, address, nickname, x, y, latencyMs }),
  });
}

export async function getRoundStatus() {
  if (CONFIG.MOCK_MODE) {
    return mockGetRoundStatus();
  }
  return apiFetch('/api/round-status', { method: 'GET' });
}

export async function adminStartRound(secret) {
  if (CONFIG.MOCK_MODE) {
    return mockAdminStartRound(secret);
  }
  return apiFetch('/api/admin/start-round', {
    method: 'POST',
    body: JSON.stringify({ secret }),
  });
}

export async function adminCancelRound(secret) {
  if (CONFIG.MOCK_MODE) {
    return mockAdminCancelRound(secret);
  }
  return apiFetch('/api/admin/cancel-round', {
    method: 'POST',
    body: JSON.stringify({ secret }),
  });
}

export async function adminRunSwarm(secret) {
  if (CONFIG.MOCK_MODE) {
    return mockAdminRunSwarm(secret);
  }
  return apiFetch('/api/admin/run-swarm', {
    method: 'POST',
    body: JSON.stringify({ secret }),
  });
}

function connectReconnectingWS(url, { onData, onStatus }) {
  let ws = null;
  let closedByUser = false;
  let reconnectTimer = null;

  const connect = () => {
    if (closedByUser) return;
    onStatus?.('connecting');

    try {
      ws = new WebSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      if (closedByUser) {
        ws.close();
        return;
      }
      onStatus?.('connected');
    };

    ws.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data);
        onData?.(parsed);
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onerror = () => {
      // onclose will trigger reconnect
    };

    ws.onclose = () => {
      if (closedByUser) return;
      onStatus?.('reconnecting');
      scheduleReconnect();
    };
  };

  const scheduleReconnect = () => {
    if (closedByUser || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, CONFIG.WS_RECONNECT_MS);
  };

  connect();

  return () => {
    closedByUser = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
  };
}

export function subscribeStageWS({ onData, onStatus }) {
  if (CONFIG.MOCK_MODE) {
    return mockSubscribeStage({ onData, onStatus });
  }
  return connectReconnectingWS(CONFIG.WS_STAGE_URL, { onData, onStatus });
}

export function subscribePlayWS({ onData, onStatus }) {
  if (CONFIG.MOCK_MODE) {
    return mockSubscribePlay({ onData, onStatus });
  }
  return connectReconnectingWS(CONFIG.WS_PLAY_URL, { onData, onStatus });
}
