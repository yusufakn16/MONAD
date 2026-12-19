// Local v2.2 Mock Engine with 500-particle Trilateration Filter,
// 12-wallet Parallel Swarm simulation, and cross-tab BroadcastChannel sync.

const CHANNEL_NAME = 'phantom_radar_v22_mock';
const NUM_PARTICLES = 500;
const CAPTURE_RADIUS_SQ = 1600; // 40^2
const JAMMER_RADIUS = 150;
const JAMMER_DURATION_MS = 20_000;

const stageListeners = new Set();
const playListeners = new Set();

let channel = null;
try {
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(CHANNEL_NAME);
  }
} catch {
  channel = null;
}

function randomHex(bytes = 32) {
  const arr = new Uint8Array(bytes);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return (
    '0x' +
    Array.from(arr)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  );
}

function randn() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

function createUniformParticles() {
  // Match backend circular Erciyes radar disk sampling (radius <= 475 around 500,500)
  const pts = [];
  for (let i = 0; i < NUM_PARTICLES; i++) {
    const r = 475 * Math.sqrt(Math.random());
    const ang = Math.random() * Math.PI * 2;
    const x = Math.max(0, Math.min(1000, Math.round(500 + r * Math.cos(ang))));
    const y = Math.max(0, Math.min(1000, Math.round(500 + r * Math.sin(ang))));
    pts.push([x, y]);
  }
  return pts;
}

function computeStd(particles) {
  if (!particles.length) return 288;
  let mx = 0;
  let my = 0;
  for (const [x, y] of particles) {
    mx += x;
    my += y;
  }
  mx /= particles.length;
  my /= particles.length;
  let vx = 0;
  let vy = 0;
  for (const [x, y] of particles) {
    vx += (x - mx) ** 2;
    vy += (y - my) ** 2;
  }
  const sx = Math.sqrt(vx / particles.length);
  const sy = Math.sqrt(vy / particles.length);
  return (sx + sy) / 2;
}

function createFreshRound(roundId, carryPool = 0) {
  // Target inside circular Erciyes radar scope (r in 80..360)
  const r = 80 + Math.random() * 280;
  const ang = Math.random() * Math.PI * 2;
  const targetX = Math.round(500 + r * Math.cos(ang));
  const targetY = Math.round(500 + r * Math.sin(ang));
  const particles = createUniformParticles();
  const basePool = Number((0.1 + carryPool).toFixed(4));
  const p0True = Number((-43 + Math.random() * 6).toFixed(2));
  const nTrue = Number((2.5 + Math.random() * 0.6).toFixed(2));
  return {
    roundId,
    roundActive: true,
    commitHash: randomHex(32),
    targetX,
    targetY,
    p0True,
    nTrue,
    estP0: -40.0,
    estN: 2.8,
    neff: NUM_PARTICLES,
    prizePool: basePool,
    particles,
    initialStd: computeStd(particles),
    uncertaintyPercent: 100,
    pings: [],
    jammers: [], // { x, y, radius, expiresAt }
    players: {}, // address -> { nickname, address, infoGain, pings }
    txFeed: [],
    result: null,
    blockCounter: 4820100 + roundId * 10,
  };
}

const balances = new Map(); // address.toLowerCase() -> number MON
let state = createFreshRound(1, 0);

function getActiveJammers(now = Date.now()) {
  state.jammers = state.jammers.filter((j) => j.expiresAt > now);
  return state.jammers.map((j) => ({
    x: j.x,
    y: j.y,
    radius: j.radius,
    remainingSec: Math.max(1, Math.ceil((j.expiresAt - now) / 1000)),
  }));
}

function buildStagePayload() {
  const leaderboard = Object.values(state.players)
    .sort((a, b) => b.infoGain - a.infoGain)
    .slice(0, 6)
    .map((p) => ({
      nickname: p.nickname,
      address: p.address,
      infoGain: Number(p.infoGain.toFixed(1)),
      pings: p.pings,
    }));

  return {
    roundId: state.roundId,
    roundActive: state.roundActive,
    commitHash: state.commitHash,
    prizePoolMon: state.prizePool.toFixed(3),
    particles: state.particles,
    uncertaintyPercent: Number(state.uncertaintyPercent.toFixed(1)),
    rfTelemetry: {
      neff: Number((state.neff ?? NUM_PARTICLES).toFixed(1)),
      estimatedP0: Number((state.estP0 ?? -40.0).toFixed(2)),
      estimatedN: Number((state.estN ?? 2.8).toFixed(2)),
    },
    pings: state.pings.slice(-24),
    jammers: getActiveJammers(),
    leaderboard,
    txFeed: state.txFeed.slice(0, 28),
    result: state.result,
  };
}

function buildPlayPayload() {
  return {
    roundId: state.roundId,
    roundActive: state.roundActive,
    prizePoolMon: state.prizePool.toFixed(3),
    result: state.result,
  };
}

function emitAll(broadcast = true) {
  const stageData = buildStagePayload();
  const playData = buildPlayPayload();
  stageListeners.forEach((fn) => fn(stageData));
  playListeners.forEach((fn) => fn(playData));

  if (broadcast && channel) {
    try {
      channel.postMessage({
        type: 'STATE_SYNC',
        state,
        balances: Array.from(balances.entries()),
      });
    } catch {
      // ignore channel errors
    }
  }
}

if (channel) {
  channel.onmessage = (ev) => {
    const msg = ev.data;
    if (!msg || !msg.type) return;
    if (msg.type === 'STATE_SYNC' && msg.state) {
      state = msg.state;
      if (Array.isArray(msg.balances)) {
        for (const [k, v] of msg.balances) balances.set(k, v);
      }
      emitAll(false);
    } else if (msg.type === 'REQUEST_STATE') {
      channel.postMessage({
        type: 'STATE_SYNC',
        state,
        balances: Array.from(balances.entries()),
      });
    }
  };
  // Ask sibling tabs for latest state on startup
  setTimeout(() => {
    try {
      channel.postMessage({ type: 'REQUEST_STATE' });
    } catch {
      // ignore
    }
  }, 50);
}

// Tick active jammers countdown every second
if (typeof window !== 'undefined') {
  setInterval(() => {
    if (state.jammers.length > 0) {
      const before = state.jammers.length;
      getActiveJammers();
      if (state.jammers.length > 0 || before > 0) {
        emitAll(false);
      }
    }
  }, 1000);
}

function getHint(rssi) {
  if (rssi >= 0.78) return 'COK SICAK';
  if (rssi >= 0.56) return 'SICAK';
  if (rssi >= 0.34) return 'ILIK';
  return 'SOGUK';
}

function runParticleFilterStep(px, py) {
  const activeJammers = getActiveJammers();
  const inJammer = activeJammers.some(
    (j) => Math.hypot(px - j.x, py - j.y) <= j.radius
  );

  const dTrue = Math.hypot(px - state.targetX, py - state.targetY);
  const sigma = inJammer ? 165.0 : 55.0;
  const dMeas = Math.max(1, dTrue + randn() * (sigma * 0.32));
  const p0 = state.p0True ?? -40.0;
  const nPath = state.nTrue ?? 2.8;
  const rssiDbm = Number(
    (p0 - 10 * nPath * Math.log10(Math.max(1, dMeas)) + randn() * (inJammer ? 5.5 : 1.6)).toFixed(1)
  );
  const rssi = Number(Math.exp(-dMeas / 350.0).toFixed(3));

  const stdBefore = computeStd(state.particles);

  // Compute likelihood weights
  const weights = new Float64Array(NUM_PARTICLES);
  let wSum = 0;
  for (let i = 0; i < NUM_PARTICLES; i++) {
    const [x, y] = state.particles[i];
    const dp = Math.hypot(x - px, y - py);
    const diff = (dp - dMeas) / sigma;
    const w = Math.exp(-0.5 * diff * diff) + 1e-12;
    weights[i] = w;
    wSum += w;
  }

  // Compute N_eff and smoothly adapt RBPF (P0, n) estimates toward true channel params
  let wSqSum = 0;
  for (let i = 0; i < NUM_PARTICLES; i++) {
    const wn = weights[i] / wSum;
    wSqSum += wn * wn;
  }
  state.neff = Math.max(12, Math.min(NUM_PARTICLES, 1 / Math.max(wSqSum, 1e-9)));
  state.estP0 = (state.estP0 ?? -40.0) * 0.72 + p0 * 0.28 + randn() * 0.15;
  state.estN = (state.estN ?? 2.8) * 0.72 + nPath * 0.28 + randn() * 0.02;

  // 92% systematic resampling + 8% disk re-sprinkling (prevents jammer collapse)
  const keepCount = Math.floor(NUM_PARTICLES * 0.92);
  const nextParticles = [];

  const step = wSum / keepCount;
  let pointer = Math.random() * step;
  let cum = weights[0];
  let idx = 0;

  for (let i = 0; i < keepCount; i++) {
    while (pointer > cum && idx < NUM_PARTICLES - 1) {
      idx++;
      cum += weights[idx];
    }
    const [ox, oy] = state.particles[idx];
    const nx = Math.max(0, Math.min(1000, Math.round(ox + randn() * 10)));
    const ny = Math.max(0, Math.min(1000, Math.round(oy + randn() * 10)));
    nextParticles.push([nx, ny]);
    pointer += step;
  }

  for (let i = keepCount; i < NUM_PARTICLES; i++) {
    const r = 475 * Math.sqrt(Math.random());
    const ang = Math.random() * Math.PI * 2;
    nextParticles.push([
      Math.max(0, Math.min(1000, Math.round(500 + r * Math.cos(ang)))),
      Math.max(0, Math.min(1000, Math.round(500 + r * Math.sin(ang)))),
    ]);
  }

  state.particles = nextParticles;
  const stdAfter = computeStd(nextParticles);
  state.uncertaintyPercent = Math.max(
    2,
    Math.min(100, (stdAfter / (state.initialStd || 288)) * 100)
  );

  const infoGain = Math.max(0, Number(((stdBefore - stdAfter) * 0.5).toFixed(2)));
  const dx = px - state.targetX;
  const dy = py - state.targetY;
  const distSq = dx * dx + dy * dy;
  const won = distSq <= CAPTURE_RADIUS_SQ;

  return { rssi, rssiDbm, hint: getHint(rssi), infoGain, won, distSq, jammed: inJammer };
}

function finalizeMockRound(winnerAddr, winnerNick, distSq) {
  state.roundActive = false;
  const sorted = Object.values(state.players).sort((a, b) => b.infoGain - a.infoGain);
  const mvp = sorted[0] || { address: winnerAddr, nickname: winnerNick, infoGain: 0 };
  const same = mvp.address.toLowerCase() === winnerAddr.toLowerCase();

  const total = state.prizePool;
  const reliefShare = total * 0.2;
  const mvpShare = same ? 0 : total * 0.2;
  const winnerShare = total - reliefShare - mvpShare;

  const wKey = winnerAddr.toLowerCase();
  balances.set(wKey, Number(((balances.get(wKey) || 0) + winnerShare).toFixed(4)));
  if (!same) {
    const mKey = mvp.address.toLowerCase();
    balances.set(mKey, Number(((balances.get(mKey) || 0) + mvpShare).toFixed(4)));
  }

  state.result = {
    winnerNickname: winnerNick,
    winnerAddress: winnerAddr,
    mvpNickname: mvp.nickname,
    mvpAddress: mvp.address,
    sameWinnerAndMvp: same,
    targetX: state.targetX,
    targetY: state.targetY,
    distanceSq: distSq,
    finishTxHash: randomHex(32),
    winnerPrizeMon: winnerShare.toFixed(4),
    mvpPrizeMon: mvpShare.toFixed(4),
    reliefFundMon: reliefShare.toFixed(4),
  };
}

// --- Public Mock Wallet Helpers ---
export function mockGetBalance(address) {
  const key = (address || '').toLowerCase();
  if (!balances.has(key)) return 0;
  return balances.get(key);
}

export async function mockSendPingTx(address, x, y) {
  if (!state.roundActive) {
    throw new Error('Aktif tur yok — yeni tur başlamasını bekle.');
  }
  const latencyMs = Math.floor(240 + Math.random() * 140);
  await new Promise((r) => setTimeout(r, Math.min(260, latencyMs)));
  const key = address.toLowerCase();
  const bal = balances.get(key) ?? 0.03;
  balances.set(key, Math.max(0, Number((bal - 0.0001).toFixed(5))));
  return { txHash: randomHex(32), latencyMs, x, y, address };
}

export async function mockDeployJammerTx(address, x, y) {
  if (!state.roundActive) {
    throw new Error('Aktif tur yok — yeni tur başlamasını bekle.');
  }
  const key = address.toLowerCase();
  const bal = balances.get(key) ?? 0;
  if (bal < 0.0052) {
    throw new Error('Yetersiz MON bakiyesi (Jammer için 0.005 MON gerekli).');
  }
  const latencyMs = Math.floor(260 + Math.random() * 150);
  await new Promise((r) => setTimeout(r, Math.min(280, latencyMs)));
  balances.set(key, Math.max(0, Number((bal - 0.0051).toFixed(5))));
  return { txHash: randomHex(32), latencyMs, x, y, address };
}

// --- Public Mock API Helpers ---
export async function mockJoinGame(address, nickname) {
  await new Promise((r) => setTimeout(r, 220));
  const key = address.toLowerCase();
  if (balances.has(key)) {
    return { status: 'already_funded', txHash: randomHex(32), nickname };
  }
  balances.set(key, 0.03);
  emitAll(true);
  return { status: 'funded', txHash: randomHex(32), amountMon: '0.03' };
}

export async function mockVerifyPing({ txHash, address, nickname, x, y, latencyMs }) {
  if (!state.roundActive) {
    throw new Error('Tur sona erdi.');
  }
  const step = runParticleFilterStep(x, y);
  const key = address.toLowerCase();
  if (!state.players[key]) {
    state.players[key] = { nickname: nickname || 'Operatör', address, infoGain: 0, pings: 0 };
  }
  state.players[key].nickname = nickname || state.players[key].nickname;
  state.players[key].infoGain += step.infoGain;
  state.players[key].pings += 1;

  state.blockCounter += 1;
  state.pings.push({
    x,
    y,
    nickname: state.players[key].nickname,
    rssi: step.rssi,
    rssiDbm: step.rssiDbm,
    txHash,
    timestamp: Date.now(),
  });
  state.txFeed.unshift({
    type: 'PING',
    nickname: state.players[key].nickname,
    txHash,
    latencyMs: latencyMs || 310,
    blockNumber: state.blockCounter,
  });

  if (step.won) {
    finalizeMockRound(address, state.players[key].nickname, step.distSq);
  }

  emitAll(true);
  return {
    ok: true,
    rssi: step.rssi,
    rssiDbm: step.rssiDbm,
    hint: step.hint,
    infoGain: step.infoGain,
    won: step.won,
    jammed: step.jammed,
  };
}

export async function mockVerifyJammer({ txHash, address, nickname, x, y, latencyMs }) {
  if (!state.roundActive) {
    throw new Error('Tur sona erdi.');
  }
  state.prizePool = Number((state.prizePool + 0.005).toFixed(4));
  state.jammers.push({
    x,
    y,
    radius: JAMMER_RADIUS,
    expiresAt: Date.now() + JAMMER_DURATION_MS,
  });
  state.blockCounter += 1;
  state.txFeed.unshift({
    type: 'JAMMER',
    nickname: nickname || 'Operatör',
    txHash,
    latencyMs: latencyMs || 340,
    blockNumber: state.blockCounter,
  });

  emitAll(true);
  return { ok: true, activeForSec: 20 };
}

export async function mockGetRoundStatus() {
  return buildPlayPayload();
}

export async function mockFundPrizePool(amountMon = '0.05', sponsorLabel = 'B2B Sponsor') {
  const amt = Math.max(0.001, Number(amountMon) || 0.05);
  const latencyMs = Math.floor(240 + Math.random() * 110);
  await new Promise((r) => setTimeout(r, Math.min(260, latencyMs)));

  state.prizePool = Number((state.prizePool + amt).toFixed(4));
  state.blockCounter += 1;
  const txHash = randomHex(32);

  state.txFeed.unshift({
    type: 'SPONSOR',
    nickname: `${sponsorLabel} (+${amt.toFixed(2)} MON)`,
    txHash,
    latencyMs,
    blockNumber: state.blockCounter,
  });

  emitAll(true);
  return {
    ok: true,
    txHash,
    latencyMs,
    amountMon: amt.toFixed(3),
    newPrizePoolMon: state.prizePool.toFixed(3),
  };
}

export async function mockAdminStartRound(secret) {
  if (!secret || !secret.trim()) {
    throw new Error('Admin şifresi boş olamaz.');
  }
  await new Promise((r) => setTimeout(r, 180));
  const carry = state.roundActive ? 0 : state.result ? 0 : state.prizePool;
  state = createFreshRound(state.roundId + 1, carry);
  emitAll(true);
  return {
    roundId: state.roundId,
    commitHash: state.commitHash,
    txHash: randomHex(32),
  };
}

export async function mockAdminCancelRound(secret) {
  if (!secret || !secret.trim()) {
    throw new Error('Admin şifresi boş olamaz.');
  }
  await new Promise((r) => setTimeout(r, 180));
  state.roundActive = false;
  state.result = null;
  emitAll(true);
  return { ok: true, cancelledRoundId: state.roundId, carriedPoolMon: state.prizePool.toFixed(3) };
}

export async function mockAdminRunSwarm(secret) {
  if (!secret || !secret.trim()) {
    throw new Error('Admin şifresi boş olamaz.');
  }
  if (!state.roundActive) {
    throw new Error('Swarm başlatmak için aktif bir tur olmalı.');
  }

  // Simulate 12 distinct test wallets firing sendPing(x, y) into the SAME 0.3s Monad block!
  const swarmBlock = state.blockCounter + 1;
  state.blockCounter = swarmBlock;
  const txHashes = [];

  for (let i = 1; i <= 12; i++) {
    if (!state.roundActive) break;

    const walletAddr = `0x5ea10000000000000000000000000000000000${i
      .toString(16)
      .padStart(2, '0')}`;
    const nick = `Swarm-${i.toString().padStart(2, '0')}`;

    // First 10 swarm wallets triangulate around map, last 2 probe closer to estimated cloud
    let px;
    let py;
    if (i <= 8) {
      const angle = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
      const r = 120 + Math.random() * 340;
      px = Math.max(30, Math.min(970, Math.round(500 + Math.cos(angle) * r)));
      py = Math.max(30, Math.min(970, Math.round(500 + Math.sin(angle) * r)));
    } else {
      // Sample around particle centroid so swarm visibly collapses cloud
      const sample = state.particles[Math.floor(Math.random() * state.particles.length)];
      px = Math.max(20, Math.min(980, Math.round(sample[0] + randn() * 45)));
      py = Math.max(20, Math.min(980, Math.round(sample[1] + randn() * 45)));
    }

    const txHash = randomHex(32);
    txHashes.push(txHash);
    const step = runParticleFilterStep(px, py);

    const key = walletAddr.toLowerCase();
    if (!state.players[key]) {
      state.players[key] = { nickname: nick, address: walletAddr, infoGain: 0, pings: 0 };
    }
    state.players[key].infoGain += step.infoGain;
    state.players[key].pings += 1;

    state.pings.push({
      x: px,
      y: py,
      nickname: nick,
      rssi: step.rssi,
      rssiDbm: step.rssiDbm,
      txHash,
      timestamp: Date.now(),
    });
    state.txFeed.unshift({
      type: 'SWARM',
      nickname: nick,
      txHash,
      latencyMs: Math.floor(270 + Math.random() * 75),
      blockNumber: swarmBlock,
    });

    if (step.won) {
      finalizeMockRound(walletAddr, nick, step.distSq);
    }

    emitAll(true);
    await new Promise((r) => setTimeout(r, 75));
  }

  return {
    ok: true,
    wallets: txHashes.length,
    blockNumber: swarmBlock,
    txHashes,
  };
}

export function mockSubscribeStage({ onData, onStatus }) {
  stageListeners.add(onData);
  onStatus?.('connected');
  onData?.(buildStagePayload());
  return () => {
    stageListeners.delete(onData);
  };
}

export function mockSubscribePlay({ onData, onStatus }) {
  playListeners.add(onData);
  onStatus?.('connected');
  onData?.(buildPlayPayload());
  return () => {
    playListeners.delete(onData);
  };
}
