// Farm plans and farm economics. A plan is assembled from the protocol's own category (what you do
// there) and its own chains (which wallet, what a transaction costs, how money gets there), and its
// exit rule is written from its own TVL and 7-day change. Fees and minutes are typical figures I chose;
// they are assumptions, kept in the two tables below so a reader can change them.

export interface ChainFamily {
  wallet: string;
  tx_usd: number; // typical fee of one transaction
  fund_usd: number; // typical cost to land money on the chain (withdrawal or bridge fee)
  fund_min: number;
  fund: string; // how money gets there
}

export const FAMILIES: Record<string, ChainFamily> = {
  eth: { wallet: 'an EVM wallet (Rabby or MetaMask) on a hardware signer', tx_usd: 3, fund_usd: 5, fund_min: 15, fund: 'withdraw USDC plus about $40 of ETH for gas from an exchange straight to Ethereum mainnet' },
  l2: { wallet: 'an EVM wallet (Rabby or MetaMask) with this network added from its official docs', tx_usd: 0.05, fund_usd: 1.5, fund_min: 10, fund: 'withdraw USDC from an exchange that supports this network directly, or bridge from Ethereum over the network\'s official bridge, and keep about $5 of gas' },
  evm: { wallet: 'an EVM wallet (Rabby or MetaMask) with this chain\'s RPC added from its official docs', tx_usd: 0.1, fund_usd: 2, fund_min: 12, fund: 'withdraw the chain\'s gas token and USDC from an exchange that lists the network, or bridge stablecoins in over the chain\'s official bridge' },
  solana: { wallet: 'a Solana wallet (Phantom or Solflare)', tx_usd: 0.01, fund_usd: 1, fund_min: 8, fund: 'withdraw USDC and 0.05 SOL for fees and account rent from an exchange to Solana' },
  bitcoin: { wallet: 'a Bitcoin wallet that signs PSBTs (Xverse or Leather)', tx_usd: 2.5, fund_usd: 3, fund_min: 45, fund: 'withdraw BTC from an exchange to a native SegWit or Taproot address and wait for 2 confirmations' },
  tron: { wallet: 'a Tron wallet (TronLink)', tx_usd: 1.5, fund_usd: 1.5, fund_min: 8, fund: 'withdraw USDT and 30 TRX for energy from an exchange over TRC-20' },
  move: { wallet: 'that chain\'s native wallet (Slush on Sui, Petra on Aptos)', tx_usd: 0.01, fund_usd: 1, fund_min: 8, fund: 'withdraw native USDC and a little of the gas token from an exchange to the chain' },
  ledger: { wallet: 'that ledger\'s native wallet (Freighter on Stellar, Xaman on XRPL, Pera on Algorand)', tx_usd: 0.01, fund_usd: 1, fund_min: 10, fund: 'withdraw the native coin from an exchange, keep the account reserve, then add the trustline or opt-in for the asset you will deposit' },
  cosmos: { wallet: 'a Cosmos wallet (Keplr or Leap)', tx_usd: 0.02, fund_usd: 1.5, fund_min: 12, fund: 'send USDC over IBC or withdraw it from an exchange that lists the chain, plus a little gas token' },
  other: { wallet: 'the wallet that chain\'s own docs name', tx_usd: 0.25, fund_usd: 3, fund_min: 20, fund: 'use the route the chain\'s docs name (an exchange withdrawal where one exists, otherwise its official bridge) and keep a few dollars of gas' },
};

const CHAIN_FAMILY: Record<string, string> = {
  Ethereum: 'eth',
  Base: 'l2', Arbitrum: 'l2', Optimism: 'l2', Ink: 'l2', Unichain: 'l2', Linea: 'l2', Scroll: 'l2', 'zkSync Era': 'l2', Mantle: 'l2', Blast: 'l2', 'World Chain': 'l2', Manta: 'l2', Morph: 'l2', Katana: 'l2', RISE: 'l2', Fluent: 'l2', 'Reya Network': 'l2', 'Robinhood Chain': 'l2', Hemi: 'l2', 'X Layer': 'l2',
  Binance: 'evm', Avalanche: 'evm', Polygon: 'evm', Monad: 'evm', 'Hyperliquid L1': 'evm', Berachain: 'evm', Plasma: 'evm', Sonic: 'evm', Arc: 'evm', Flare: 'evm', 'Plume Mainnet': 'evm', Kava: 'evm', Ronin: 'evm', Klaytn: 'evm', RSK: 'evm', Tempo: 'evm', Stable: 'evm', Pharos: 'evm', BSquared: 'evm', Mezo: 'evm', 'Bifrost Network': 'evm', Strato: 'evm', CORE: 'evm', Fantom: 'evm', xDai: 'evm', Celo: 'evm', Sei: 'evm', Cronos: 'evm',
  Solana: 'solana', Bitcoin: 'bitcoin', Tron: 'tron', Sui: 'move', Aptos: 'move',
  Stellar: 'ledger', Ripple: 'ledger', Algorand: 'ledger',
  Noble: 'cosmos', Provenance: 'cosmos', XION: 'cosmos',
};

export const familyKey = (chain: string): string => CHAIN_FAMILY[chain] ?? 'other';
export const familyOf = (chain: string): ChainFamily => FAMILIES[familyKey(chain)]!;

/** What a reader actually does on a protocol of this category. */
export type Play = 'vault' | 'lend' | 'pool' | 'perps' | 'predict' | 'rwa' | 'basis' | 'cdp' | 'restake' | 'network';

const CATEGORY_PLAY: Record<string, Play> = {
  'Risk Curators': 'vault', 'Onchain Capital Allocator': 'vault', 'Yield Aggregator': 'vault', Yield: 'vault', 'Liquidity Manager': 'vault', Farm: 'vault', 'Leveraged Farming': 'vault', Indexes: 'vault', CeDeFi: 'vault', 'CDP Manager': 'vault', 'Options Vault': 'vault',
  Lending: 'lend', 'Uncollateralized Lending': 'lend',
  Dexs: 'pool', 'OTC Marketplace': 'pool',
  Derivatives: 'perps', 'Interest Rate Derivatives': 'perps', Options: 'perps', Synthetics: 'perps',
  'Prediction Market': 'predict',
  RWA: 'rwa',
  'Basis Trading': 'basis', 'Stablecoin Wrapper': 'basis', 'Dual-Token Stablecoin': 'basis', 'Algo-Stables': 'basis',
  CDP: 'cdp',
  Restaking: 'restake', 'Collateral Markets': 'restake', 'Staking Pool': 'restake', 'Anchor BTC': 'restake', 'Decentralized BTC': 'restake', Insurance: 'restake', 'Governance Incentives': 'restake',
};

export const playOf = (category: string | null): Play => (category !== null && CATEGORY_PLAY[category]) || 'network';

interface PlayBook {
  label: string;
  enter: (name: string, chain: string, usd: string) => string;
  enter_txs: number;
  enter_min: number;
  bps: number; // round-trip cost that scales with the deposit: swap fees, slippage, borrow interest, entry and exit fees
  every_weeks: number;
  visit: string;
  visit_txs: number;
  visit_min: number;
  exit: string;
  exit_txs: number;
}

const PLAYS: Record<Play, PlayBook> = {
  vault: {
    label: 'Deposit to a vault',
    enter: (n, c, d) => `On ${n}'s vault list for ${c}, pick the largest stablecoin vault by deposits, approve the token and deposit ${d} in one transaction pair. The vault shares are your receipt: leave them in this wallet, because moving or looping them usually breaks the link to the depositor.`,
    enter_txs: 2, enter_min: 15, bps: 5, every_weeks: 2,
    visit: 'read the vault\'s allocation and share price, and if the same curator has opened a newer vault move a tenth of the position into it',
    visit_txs: 0.5, visit_min: 8,
    exit: 'redeem the shares back to the stablecoin', exit_txs: 1,
  },
  lend: {
    label: 'Lend and borrow',
    enter: (n, c, d) => `Supply ${d} of USDC to ${n} on ${c}, switch it on as collateral, then borrow 20% of it back in a stablecoin so the wallet sits on both sides of the book. Keep the health factor above 2.0; the borrow interest is the scaling cost counted below.`,
    enter_txs: 3, enter_min: 20, bps: 35, every_weeks: 1,
    visit: 'check the health factor and both rates, and repay part of the loan if the borrow rate has jumped above the supply rate by more than 3 points',
    visit_txs: 0.25, visit_min: 5,
    exit: 'repay the loan first, then withdraw the collateral', exit_txs: 2,
  },
  pool: {
    label: 'Provide liquidity',
    enter: (n, c, d) => `On ${n} (${c}) take the deepest stable or blue-chip pair, swap half of ${d} into the second asset and add both sides as liquidity in a wide range (or the full-range option). Depth, not trade count, is what an exchange usually rewards.`,
    enter_txs: 3, enter_min: 25, bps: 60, every_weeks: 2,
    visit: 'route one swap worth about 10% of the position through its own router for volume, and re-centre the range if price has left it',
    visit_txs: 1.5, visit_min: 10,
    exit: 'remove the liquidity and swap back to one stablecoin', exit_txs: 2,
  },
  perps: {
    label: 'Trade with margin',
    enter: (n, c, d) => `Deposit ${d} of USDC as margin on ${n} (${c}). Open one position of the same notional at 1x in its most liquid market and close it inside the day: no leverage, the point is fee-paying volume and an account with history.`,
    enter_txs: 3, enter_min: 25, bps: 140, every_weeks: 2,
    visit: 'do one round trip of the same 1x notional in the most liquid market (about 0.1% in taker fees each time, counted in the scaling cost)',
    visit_txs: 2, visit_min: 12,
    exit: 'close any open position and withdraw the margin', exit_txs: 2,
  },
  predict: {
    label: 'Take market positions',
    enter: (n, c, d) => `Fund ${n} on ${c} with ${d} and spread it over four markets priced at 90 cents or more that resolve inside a month, a quarter of the money each, with limit orders so you pay no spread twice.`,
    enter_txs: 5, enter_min: 35, bps: 150, every_weeks: 4,
    visit: 'claim resolved markets and recycle the money into four new near-certain markets',
    visit_txs: 5, visit_min: 20,
    exit: 'sell or let the open markets resolve, then withdraw', exit_txs: 2,
  },
  rwa: {
    label: 'Subscribe to a tokenised asset',
    enter: (n, c, d) => `Complete ${n}'s onboarding first (identity and proof of address where it asks; allow two working days for approval), then subscribe ${d} of USDC to its lowest-minimum product on ${c}. If its minimum is above your deposit, buy the token on the secondary pool it links instead.`,
    enter_txs: 2, enter_min: 50, bps: 25, every_weeks: 4,
    visit: 'download the NAV statement and confirm the token still redeems at par',
    visit_txs: 0, visit_min: 10,
    exit: 'file a redemption (often a queue of several days) or sell on the secondary pool', exit_txs: 1,
  },
  basis: {
    label: 'Mint and stake its dollar',
    enter: (n, c, d) => `Mint or buy ${d} of ${n}'s dollar token on ${c} with USDC (take whichever of mint and pool quotes better), then stake it in the protocol's own savings contract. Holding the staked form is the action such issuers have counted.`,
    enter_txs: 3, enter_min: 20, bps: 20, every_weeks: 2,
    visit: 'check the peg on the main pool and the staking rate; a discount deeper than 0.5% for two checks is an exit signal',
    visit_txs: 0, visit_min: 6,
    exit: 'unstake (a cooldown of about 7 days is common) and redeem or sell to USDC', exit_txs: 2,
  },
  cdp: {
    label: 'Open a vault and mint',
    enter: (n, c, d) => `Open a position on ${n} (${c}): lock ${d} of its most used collateral and mint its stablecoin at no more than 40% loan-to-value, then put the minted dollars into the protocol's savings module. The stability fee is the scaling cost counted below.`,
    enter_txs: 4, enter_min: 25, bps: 60, every_weeks: 1,
    visit: 'check the collateral ratio against the liquidation ratio and top up if the cushion is under 60%',
    visit_txs: 0.25, visit_min: 5,
    exit: 'withdraw from savings, repay the stablecoin debt, unlock the collateral', exit_txs: 3,
  },
  restake: {
    label: 'Stake or restake',
    enter: (n, c, d) => `Deposit ${d} of the asset ${n} accepts on ${c} (the chain's coin or its liquid-staked form: swap into it first) and delegate to an operator or pool outside the top three by stake, where a small deposit carries more weight.`,
    enter_txs: 3, enter_min: 25, bps: 25, every_weeks: 4,
    visit: 'confirm the operator is still active and unslashed and claim any points or rewards shown',
    visit_txs: 0.5, visit_min: 8,
    exit: 'request withdrawal (unbonding of 7 to 21 days is common) and claim once it matures', exit_txs: 2,
  },
  network: {
    label: 'Use the network',
    enter: (n, c, d) => `Move ${d} onto ${c} through ${n}'s own route, then use it there three ways on day one: a transfer, a swap of 10% and a deposit of the rest into the largest app the chain lists. Distinct actions on distinct days are what such networks have counted.`,
    enter_txs: 4, enter_min: 30, bps: 30, every_weeks: 2,
    visit: 'make two transactions on a new day (one transfer, one contract call) so the address shows steady activity',
    visit_txs: 2, visit_min: 8,
    exit: 'withdraw from the app and move the funds back out over the same route', exit_txs: 3,
  },
};

/** The assumptions of the farm economics. All of these are mine, none is in the snapshot. */
export const FARM = {
  deposit_usd: 2000,
  drop_share: 0.1, // share of the implied value handed to farmers pro rata to deposits
  hold_weeks: 26,
  tbill_rate: 0.04, // annual
  hourly_bar_usd: 25, // FARM only when the edge over a T-bill pays this per hands-on hour
  dilution_clamp: 0.3,
  exit_tvl_share: 0.65,
};

export interface PlanStep {
  text: string;
  cost_usd: number;
  time: string;
}

export interface Plan {
  play: Play;
  play_label: string;
  steps: PlanStep[];
  fixed_usd: number; // transaction, bridge and withdrawal fees: do not scale with the deposit
  bps: number; // costs that scale with the deposit
  minutes: number; // hands-on time over the whole hold
}

export interface PlanInput {
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function money(n: number): string {
  const a = Math.abs(n);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e4 ? `${Math.round(a / 1e3)}K` : a >= 100 ? `${Math.round(a).toLocaleString('en-US')}` : a.toFixed(2);
  return `${n < 0 ? '-' : ''}$${s}`;
}

/** The plan for one protocol at the default deposit. Every step carries a dollar cost and a time. */
export function buildPlan(p: PlanInput): Plan {
  const D = FARM.deposit_usd;
  const weeks = FARM.hold_weeks;
  const play = playOf(p.category);
  const book = PLAYS[play];
  const chain = p.chains[0] ?? 'its main chain';
  const fam = familyOf(chain);
  // The second deployment is the cheapest of the protocol's other chains to repeat the action on,
  // not simply the next one listed: a blind second leg on Ethereum cost more than the modelled drop.
  const legCost = (c: string): number => familyOf(c).fund_usd + (book.enter_txs + 1) * familyOf(c).tx_usd;
  const second = p.chains.slice(1).reduce<string | null>((best, c) => (best === null || legCost(c) < legCost(best) ? c : best), null);
  const steps: PlanStep[] = [];
  let fixed = 0;
  let minutes = 0;
  const add = (text: string, cost: number, mins: number, time?: string): void => {
    const c = round2(cost);
    const t = time ?? `${Math.round(mins)} min`;
    steps.push({ text: `${text} Cost: about $${c.toFixed(2)}. Time: ${t}.`, cost_usd: c, time: t });
    minutes += mins;
  };
  const fix = (usd: number): number => {
    fixed += usd;
    return usd;
  };

  add(`Wallet: set up ${fam.wallet} for ${chain} and make a fresh address used for this farm only, so its history is easy to read and to prove.`, 0, 10);
  add(`Fund ${chain}: ${fam.fund}. Send a $20 test first, then the rest of the ${money(D)}. A transaction on ${chain} typically costs $${fam.tx_usd.toFixed(2)}.`, fix(fam.fund_usd + fam.tx_usd), fam.fund_min);

  const sharePct = (D / p.tvl_usd) * 100;
  const enterScaling = (book.bps / 1e4) * D;
  add(
    `${book.label}: ${book.enter(p.name, chain, money(D))} ${money(D)} is ${sharePct.toPrecision(2)}% of its ${money(p.tvl_usd)} TVL. ${book.enter_txs} transactions at $${fam.tx_usd.toFixed(2)}, plus ${book.bps} bps of the deposit (${money(enterScaling)}) over the hold.`,
    fix(book.enter_txs * fam.tx_usd) + enterScaling,
    book.enter_min,
  );

  if (second !== null) {
    const fam2 = familyOf(second);
    const part = D * 0.3;
    add(
      `Second chain: ${p.name} counts TVL on ${p.chains.length} chains, and ${second} is the cheapest of the others to transact on ($${fam2.tx_usd.toFixed(2)} a transaction). Move 30% (${money(part)}) there (${fam2.wallet}; accept a bridge quote only under 0.1%) and repeat the same action, so the address appears on two deployments.`,
      fix(legCost(second)),
      fam2.fund_min + 10,
    );
  }

  const visits = Math.floor(weeks / book.every_weeks);
  const visitFee = book.visit_txs * fam.tx_usd;
  add(
    `Cadence: every ${book.every_weeks === 1 ? 'week' : `${book.every_weeks} weeks`} for ${weeks} weeks (${visits} visits), ${book.visit}. Each visit: about $${visitFee.toFixed(2)} in fees and ${book.visit_min} minutes.`,
    fix(visits * visitFee),
    visits * book.visit_min,
    `${visits * book.visit_min} min over ${weeks} weeks`,
  );

  const g = p.change_7d;
  const floor = money(p.tvl_usd * FARM.exit_tvl_share);
  const trend =
    g === null
      ? 'The snapshot reports no 7-day change for it, so take the first two visits as your own baseline.'
      : g <= -10
        ? `Its TVL fell ${Math.abs(g).toFixed(1)}% in the snapshot week: enter with half (${money(D / 2)}) and add the rest only after a visit shows the outflow has stopped.`
        : g >= 10
          ? `Its TVL grew ${g.toFixed(1)}% in the snapshot week: new deposits dilute a pro-rata drop, so do not add size to chase it.`
          : `Its TVL moved ${g > 0 ? '+' : ''}${g.toFixed(1)}% in the snapshot week, inside normal noise: enter in full.`;
  add(
    `Exit rule: ${trend} Leave in full if TVL drops below ${floor} (65% of today's ${money(p.tvl_usd)}), if two visits in a row show a 7-day change under -15%, or once a token claim has been made. To leave, ${book.exit}.`,
    fix(book.exit_txs * fam.tx_usd + fam.tx_usd),
    15,
  );

  add(`Records: keep one sheet with every transaction hash, date, dollar amount and fee for this address on ${chain}${second !== null ? ` and ${second}` : ''}, and a monthly screenshot of the position. It settles the tax line and proves eligibility if a claim is disputed.`, 0, 5 + Math.ceil(weeks / 4) * 3);

  return { play, play_label: book.label, steps, fixed_usd: round2(fixed), bps: book.bps, minutes: Math.round(minutes) };
}

export type Verdict = 'FARM' | 'MARGINAL' | 'SKIP';

export interface Economics {
  share: number;
  drop_usd: number;
  fees_usd: number;
  net_usd: number;
  tbill_usd: number;
  edge_usd: number;
  hours: number;
  net_per_hour: number;
  verdict: Verdict;
}

export interface EconomicsInput {
  tvl_usd: number;
  change_7d: number | null;
  implied_value_usd: number;
  fixed_usd: number;
  bps: number;
  minutes: number;
}

/**
 * The farm's arithmetic at a deposit and a drop share. dashboard/app.js repeats it line for line.
 *   share = deposit / (TVL x (1 + this week's change, clamped to +-30%) + deposit)
 *   drop  = implied value x drop share x share      (the implied value already carries the launch odds)
 *   fees  = fixed fees of the plan + bps x deposit
 *   net   = drop - fees;  T-bill = deposit x 4% x 26/52;  edge = net - T-bill
 * FARM when the edge pays at least $25 per hands-on hour, MARGINAL when it is merely positive, else SKIP.
 * Yield the deposit earns inside the protocol is not in the snapshot and is counted as zero.
 */
export function farmEconomics(r: EconomicsInput, deposit: number, dropShare: number): Economics {
  const drift = Math.max(-FARM.dilution_clamp, Math.min(FARM.dilution_clamp, (r.change_7d ?? 0) / 100));
  const share = deposit / (r.tvl_usd * (1 + drift) + deposit);
  const drop = r.implied_value_usd * dropShare * share;
  const fees = r.fixed_usd + (r.bps / 1e4) * deposit;
  const net = drop - fees;
  const tbill = (deposit * FARM.tbill_rate * FARM.hold_weeks) / 52;
  const edge = net - tbill;
  const hours = r.minutes / 60;
  const verdict: Verdict = edge >= FARM.hourly_bar_usd * hours ? 'FARM' : edge > 0 ? 'MARGINAL' : 'SKIP';
  return { share, drop_usd: round2(drop), fees_usd: round2(fees), net_usd: round2(net), tbill_usd: round2(tbill), edge_usd: round2(edge), hours: round2(hours), net_per_hour: round2(net / hours), verdict };
}
