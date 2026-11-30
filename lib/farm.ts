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
  explorer: string; // where a contract or address is checked before anything is signed
  bridged: boolean; // true when the usual way in is a bridge, so bridge risk applies to funding
}

export const FAMILIES: Record<string, ChainFamily> = {
  eth: { wallet: 'an EVM wallet (Rabby or MetaMask) on a hardware signer', tx_usd: 3, fund_usd: 5, fund_min: 15, fund: 'withdraw USDC plus about $40 of ETH for gas from an exchange straight to Ethereum mainnet', explorer: 'Etherscan', bridged: false },
  l2: { wallet: 'an EVM wallet (Rabby or MetaMask) with this network added from its official docs', tx_usd: 0.05, fund_usd: 1.5, fund_min: 10, fund: 'withdraw USDC from an exchange that supports this network directly, or bridge from Ethereum over the network\'s official bridge, and keep about $5 of gas', explorer: "the network's own block explorer (Basescan, Arbiscan and the like)", bridged: true },
  evm: { wallet: 'an EVM wallet (Rabby or MetaMask) with this chain\'s RPC added from its official docs', tx_usd: 0.1, fund_usd: 2, fund_min: 12, fund: 'withdraw the chain\'s gas token and USDC from an exchange that lists the network, or bridge stablecoins in over the chain\'s official bridge', explorer: "the chain's official block explorer", bridged: true },
  solana: { wallet: 'a Solana wallet (Phantom or Solflare)', tx_usd: 0.01, fund_usd: 1, fund_min: 8, fund: 'withdraw USDC and 0.05 SOL for fees and account rent from an exchange to Solana', explorer: 'Solscan', bridged: false },
  bitcoin: { wallet: 'a Bitcoin wallet that signs PSBTs (Xverse or Leather)', tx_usd: 2.5, fund_usd: 3, fund_min: 45, fund: 'withdraw BTC from an exchange to a native SegWit or Taproot address and wait for 2 confirmations', explorer: 'mempool.space', bridged: false },
  tron: { wallet: 'a Tron wallet (TronLink)', tx_usd: 1.5, fund_usd: 1.5, fund_min: 8, fund: 'withdraw USDT and 30 TRX for energy from an exchange over TRC-20', explorer: 'Tronscan', bridged: false },
  move: { wallet: 'that chain\'s native wallet (Slush on Sui, Petra on Aptos)', tx_usd: 0.01, fund_usd: 1, fund_min: 8, fund: 'withdraw native USDC and a little of the gas token from an exchange to the chain', explorer: "the chain's explorer (SuiVision, Aptos Explorer)", bridged: false },
  ledger: { wallet: 'that ledger\'s native wallet (Freighter on Stellar, Xaman on XRPL, Pera on Algorand)', tx_usd: 0.01, fund_usd: 1, fund_min: 10, fund: 'withdraw the native coin from an exchange, keep the account reserve, then add the trustline or opt-in for the asset you will deposit', explorer: "the ledger's explorer (StellarExpert, XRPScan, Pera Explorer)", bridged: false },
  cosmos: { wallet: 'a Cosmos wallet (Keplr or Leap)', tx_usd: 0.02, fund_usd: 1.5, fund_min: 12, fund: 'send USDC over IBC or withdraw it from an exchange that lists the chain, plus a little gas token', explorer: 'Mintscan', bridged: true },
  other: { wallet: 'the wallet that chain\'s own docs name', tx_usd: 0.25, fund_usd: 3, fund_min: 20, fund: 'use the route the chain\'s docs name (an exchange withdrawal where one exists, otherwise its official bridge) and keep a few dollars of gas', explorer: "the block explorer that chain's docs link", bridged: true },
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
  bps_once: number; // paid once on the deposit: swap fees, slippage, entry and exit fees
  bps_week: number; // paid on the deposit every week held: borrow interest, stability fee, trading fees of the routine
  test: string; // the small round trip made before the full deposit
  test_txs: number;
  risk_label: string; // the main way this kind of position loses money
  risk: string; // how to bound it, with numbers
  deepen: string; // a second position on the same chain, for a protocol that runs on one chain only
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
    enter_txs: 2, enter_min: 15, bps_once: 5, bps_week: 0, every_weeks: 2,
    test: 'deposit $25 into the vault you chose and redeem it', test_txs: 3,
    risk_label: 'strategy stacking',
    risk: 'a curated vault lends into markets that may hold looped or exotic collateral, so one bad market can freeze every withdrawal. Read the vault\'s market list: skip a vault with more than 25% in one market or with collateral you cannot name, and keep this farm under 5% of your stablecoins',
    deepen: 'put 30% into a second vault of the same protocol with a different asset or risk tier',
    visit: 'read the vault\'s allocation and share price, and move a tenth into any newer vault of the same curator',
    visit_txs: 0.5, visit_min: 8,
    exit: 'redeem the shares back to the stablecoin', exit_txs: 1,
  },
  lend: {
    label: 'Lend and borrow',
    enter: (n, c, d) => `Supply ${d} of USDC to ${n} on ${c}, switch it on as collateral, then borrow 20% of it back in a stablecoin so the wallet sits on both sides of the book. Keep the health factor above 2.0; the borrow interest is the scaling cost counted below.`,
    enter_txs: 3, enter_min: 20, bps_once: 0, bps_week: 1.35, every_weeks: 1,
    test: 'supply $25, borrow $5 against it, repay and withdraw', test_txs: 4,
    risk_label: 'liquidation and frozen withdrawals',
    risk: 'borrowing 20% of a stablecoin against a stablecoin leaves a health factor near 4, so price cannot liquidate it, but a pool at 100% utilisation cannot pay withdrawals. Set a wallet alert at health factor 2.0 and leave the same day if utilisation of your market passes 95%',
    deepen: 'supply 30% into a second asset market so the address is on two books',
    visit: 'check the health factor and both rates, and repay part of the loan if the borrow rate has jumped above the supply rate by more than 3 points',
    visit_txs: 0.25, visit_min: 5,
    exit: 'repay the loan first, then withdraw the collateral', exit_txs: 2,
  },
  pool: {
    label: 'Provide liquidity',
    enter: (n, c, d) => `On ${n} (${c}) take the deepest stable or blue-chip pair, swap half of ${d} into the second asset and add both sides as liquidity in a wide range (or the full-range option). Depth, not trade count, is what an exchange usually rewards.`,
    enter_txs: 3, enter_min: 25, bps_once: 21, bps_week: 1.5, every_weeks: 2,
    test: 'add $25 of liquidity to the pair and remove it', test_txs: 4,
    risk_label: 'impermanent loss',
    risk: 'a stable-to-stable pair keeps it under about 0.5%. On a blue-chip pair a 25% move in the price ratio costs about 0.6% against holding and a 50% move about 2%, so pull the liquidity if the ratio has moved more than 25% from your entry',
    deepen: 'place 30% in a second pair so fees and depth show on two pools',
    visit: 'route one swap worth about 10% of the position through its own router for volume, and re-centre the range if price has left it',
    visit_txs: 1.5, visit_min: 10,
    exit: 'remove the liquidity and swap back to one stablecoin', exit_txs: 2,
  },
  perps: {
    label: 'Trade with margin',
    enter: (n, c, d) => `Deposit ${d} of USDC as margin on ${n} (${c}). Open one position of the same notional at 1x in its most liquid market and close it inside the day: no leverage, the point is fee-paying volume and an account with history.`,
    enter_txs: 3, enter_min: 25, bps_once: 10, bps_week: 5, every_weeks: 2,
    test: 'deposit $25 of margin, open and close the smallest position, withdraw', test_txs: 4,
    risk_label: 'liquidation, funding and the venue itself',
    risk: 'at 1x and closed inside the day a position cannot be liquidated by a normal move and pays no funding overnight. What remains is the venue: keep only this margin on it, never hold a position through a funding stamp, and withdraw everything if withdrawals take longer than an hour',
    deepen: 'trade a second market with 30% of the notional so volume shows on two books',
    visit: 'do one round trip of the same 1x notional in the most liquid market (about 0.1% in taker fees each time, counted in the scaling cost)',
    visit_txs: 2, visit_min: 12,
    exit: 'close any open position and withdraw the margin', exit_txs: 2,
  },
  predict: {
    label: 'Take market positions',
    enter: (n, c, d) => `Fund ${n} on ${c} with ${d} and spread it over four markets priced at 90 cents or more that resolve inside a month, a quarter of the money each, with limit orders so you pay no spread twice.`,
    enter_txs: 5, enter_min: 35, bps_once: 20, bps_week: 5, every_weeks: 4,
    test: 'buy $25 of one liquid market and sell it back', test_txs: 3,
    risk_label: 'resolution',
    risk: 'a market bought at 90 cents that resolves the other way loses the whole stake, ten times what it could win. Cap each market at a quarter of the deposit, skip markets with under $50,000 of volume or wording a reasonable person could read two ways, and never average down',
    deepen: 'rest 30% as limit orders on both sides of two markets, which counts as liquidity and not only volume',
    visit: 'claim resolved markets and recycle the money into four new near-certain markets',
    visit_txs: 5, visit_min: 20,
    exit: 'sell or let the open markets resolve, then withdraw', exit_txs: 2,
  },
  rwa: {
    label: 'Subscribe to a tokenised asset',
    enter: (n, c, d) => `Complete ${n}'s onboarding first (identity and proof of address where it asks; allow two working days for approval), then subscribe ${d} of USDC to its lowest-minimum product on ${c}. If its minimum is above your deposit, buy the token on the secondary pool it links instead.`,
    enter_txs: 2, enter_min: 50, bps_once: 25, bps_week: 0, every_weeks: 4,
    test: 'subscribe its minimum, or buy $25 of the token on the secondary pool, and sell or redeem it', test_txs: 3,
    risk_label: 'issuer and redemption',
    risk: 'the token is a claim on an off-chain issuer and its custodian, not on a contract. Before the full amount, read the redemption terms: the notice period, the fee and any gate, and who holds the assets. Put in only money you could leave locked for 30 days, and treat a secondary-pool discount over 1% as a warning',
    deepen: 'hold 30% as a second product of the same issuer, or supply the token in the lending market it lists',
    visit: 'download the NAV statement and confirm the token still redeems at par',
    visit_txs: 0, visit_min: 10,
    exit: 'file a redemption (often a queue of several days) or sell on the secondary pool', exit_txs: 1,
  },
  basis: {
    label: 'Mint and stake its dollar',
    enter: (n, c, d) => `Mint or buy ${d} of ${n}'s dollar token on ${c} with USDC (take whichever of mint and pool quotes better), then stake it in the protocol's own savings contract. Holding the staked form is the action such issuers have counted.`,
    enter_txs: 3, enter_min: 20, bps_once: 20, bps_week: 0, every_weeks: 2,
    test: 'mint or buy $25 of the dollar token, stake it and start the unstake', test_txs: 4,
    risk_label: 'the peg and a slow exit',
    risk: 'the dollar is backed by hedged positions on exchanges, so negative funding or an exchange failure can break it, and the unstake cooldown means you cannot leave at once. Check the pool price before each step, start the unstake at a discount of 0.5%, and size as money that can wait out a 7-day queue',
    deepen: 'supply 30% of the staked token in the lending market or pool the protocol lists as a partner',
    visit: 'check the peg on the main pool and the staking rate; a discount deeper than 0.5% for two checks is an exit signal',
    visit_txs: 0, visit_min: 6,
    exit: 'unstake (a cooldown of about 7 days is common) and redeem or sell to USDC', exit_txs: 2,
  },
  cdp: {
    label: 'Open a vault and mint',
    enter: (n, c, d) => `Open a position on ${n} (${c}): lock ${d} of its most used collateral and mint its stablecoin at no more than 40% loan-to-value, then put the minted dollars into the protocol's savings module. The stability fee is the scaling cost counted below.`,
    enter_txs: 4, enter_min: 25, bps_once: 8, bps_week: 2, every_weeks: 1,
    test: 'open a position with $25 of collateral, mint the minimum, repay and close', test_txs: 4,
    risk_label: 'liquidation',
    risk: 'at 40% loan-to-value the collateral has to lose roughly half its value before the position is liquidated, and a liquidation takes a penalty of about 10% on top. Use a stablecoin as collateral where one is offered, set an alert at 55% loan-to-value and repay part of the debt the day it fires',
    deepen: 'place 30% of the minted dollars in the stability pool as well as the savings module',
    visit: 'check the collateral ratio against the liquidation ratio and top up if the cushion is under 60%',
    visit_txs: 0.25, visit_min: 5,
    exit: 'withdraw from savings, repay the stablecoin debt, unlock the collateral', exit_txs: 3,
  },
  restake: {
    label: 'Stake or restake',
    enter: (n, c, d) => `Deposit ${d} of the asset ${n} accepts on ${c} (the chain's coin or its liquid-staked form: swap into it first) and delegate to an operator or pool outside the top three by stake, where a small deposit carries more weight.`,
    enter_txs: 3, enter_min: 25, bps_once: 25, bps_week: 0, every_weeks: 4,
    test: 'stake $25 and file the withdrawal request, to see the real unbonding time', test_txs: 3,
    risk_label: 'slashing and the exit queue',
    risk: 'an operator fault can cut the stake, and unbonding of 7 to 21 days means the exit rule below acts late. Choose an operator with no slashing on record and a commission under 10%, split across two if the deposit is over $5,000, and count the money as locked for three weeks',
    deepen: 'split 30% to a second operator or vault inside the protocol',
    visit: 'confirm the operator is still active and unslashed and claim any points or rewards shown',
    visit_txs: 0.5, visit_min: 8,
    exit: 'request withdrawal (unbonding of 7 to 21 days is common) and claim once it matures', exit_txs: 2,
  },
  network: {
    label: 'Use the network',
    enter: (n, c, d) => `Move ${d} onto ${c} through ${n}'s own route, then use it there three ways on day one: a transfer, a swap of 10% and a deposit of the rest into the largest app the chain lists. Distinct actions on distinct days are what such networks have counted.`,
    enter_txs: 4, enter_min: 30, bps_once: 30, bps_week: 0, every_weeks: 2,
    test: 'send $25 in over the route and bring it back out', test_txs: 3,
    risk_label: 'the bridge',
    risk: 'money sitting in a bridge or a young chain\'s contracts is the most attacked place in crypto. Use only the canonical route named in the docs, wait for each transfer to arrive before sending the next, and keep nothing on the chain beyond this plan\'s deposit',
    deepen: 'use a second app on the chain with 30% of the money, so activity is not one contract only',
    visit: 'make two transactions on a new day (one transfer, one contract call) so the address shows steady activity',
    visit_txs: 2, visit_min: 8,
    exit: 'withdraw from the app and move the funds back out over the same route', exit_txs: 3,
  },
};

/** The assumptions of the farm economics. All of these are mine, none is in the snapshot. */
export const FARM = {
  // Plan size follows the pool: $5,000 at $5M of TVL (the smallest pool in the file; a ticket under that
  // cannot repay five hands-on hours), growing with the square root of TVL, so a pool 100 times larger
  // takes a ticket 10 times larger and the ticket is never a visible share of the pool.
  deposit_base_usd: 5000,
  deposit_base_tvl: 5_000_000,
  deposit_max_usd: 100000,
  deposit_options: [1000, 2500, 5000, 10000, 25000], // the flat sizes the page offers instead
  // Share of the implied value handed to farmers pro rata to deposits. The implied value is a market
  // cap (the comparables' caps count only tokens that float), while a drop is quoted in total supply:
  // 10% of supply is 20% of the cap when half the supply floats. The snapshot carries no supply
  // figures, so both numbers are assumptions; the page states them and lets the reader change the share.
  drop_share: 0.2,
  drop_of_supply: 0.1,
  float_share: 0.5,
  hold_weeks: 26,
  full_credit_weeks: 26, // a deposit held for less earns that fraction of its pro-rata drop; longer earns no more
  tbill_rate: 0.04, // annual
  hourly_bar_usd: 25, // FARM only when the edge over a T-bill pays this per hands-on hour
  dilution_clamp: 0.3,
  exit_tvl_share: 0.65, // leave when TVL is under this share of the snapshot's
  exit_change_pct: -15, // or when the 7-day change is under this on two weekly checks running
  watch_min: 3, // minutes of the weekly check
  test_usd: 25,
};

/** The default deposit for a protocol: $5,000 x sqrt(TVL / $5M), to the nearest $100, at most $100,000. */
export function planDeposit(tvl: number): number {
  return Math.min(FARM.deposit_max_usd, Math.round((FARM.deposit_base_usd * Math.sqrt(tvl / FARM.deposit_base_tvl)) / 100) * 100);
}

export interface PlanStep {
  when: string; // the day or week the step falls on, counted from the first deposit
  text: string; // "<when> · <what to do> Cost: about $x. Time: y."
  cost_usd: number;
  time: string;
}

export interface Plan {
  play: Play;
  play_label: string;
  risk_label: string;
  steps: PlanStep[];
  deposit_usd: number; // the deposit the steps are written for
  once_usd: number; // fees paid once: funding, test, entry, second position, unwinding, claim
  visit_usd: number; // fees of one routine visit
  every_weeks: number; // weeks between routine visits
  once_min: number; // hands-on minutes spent once
  visit_min: number; // minutes of one routine visit
  bps_once: number; // costs that scale with the deposit, paid once
  bps_week: number; // costs that scale with the deposit and with every week held
}

export interface PlanInput {
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  years_listed: number;
  listed_at: string | null;
}

/** Fees of a plan at a deposit and a horizon. dashboard/radar.js planFees() is the same line. */
export function planFees(plan: Plan, deposit: number, weeks: number): number {
  return plan.once_usd + Math.floor(weeks / plan.every_weeks) * plan.visit_usd + ((plan.bps_once + plan.bps_week * weeks) / 1e4) * deposit;
}

/** Hands-on minutes of a plan over a horizon: the one-off steps, a weekly check and the routine visits. */
export function planMinutes(plan: Plan, weeks: number): number {
  return plan.once_min + weeks * FARM.watch_min + Math.floor(weeks / plan.every_weeks) * plan.visit_min;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function money(n: number): string {
  const a = Math.abs(n);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e4 ? `${Math.round(a / 1e3)}K` : a >= 100 ? `${Math.round(a).toLocaleString('en-US')}` : a.toFixed(2);
  return `${n < 0 ? '-' : ''}$${s}`;
}

/**
 * The ten-step plan for one protocol at its default deposit and the default horizon. Every step carries
 * a dollar cost and a time. Order: verify, wallet, fund, test, enter, bound the main risk, second
 * position, weekly watch with the numeric exit rule, unwind, prepare for a claim.
 */
export function buildPlan(p: PlanInput): Plan {
  const D = planDeposit(p.tvl_usd);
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
  let once = 0; // fees paid once
  let onceMin = 0;
  const tx = `$${fam.tx_usd.toFixed(2)}`;
  const add = (text: string, cost: number, mins: number, time?: string): void => {
    const c = round2(cost);
    const t = time ?? `${Math.round(mins)} min`;
    // The plan is dated from the first deposit: setup on day 0, entry on day 1, the second position on
    // day 2, then a weekly watch to the end of the horizon, the unwind, and the claim whenever it opens.
    const when = ['Day 0', 'Day 0', 'Day 0', 'Day 1', 'Day 1', 'Day 1', 'Day 2', `Weekly ×${weeks}`, `Week ${weeks}`, 'Claim day'][steps.length] ?? 'Any day';
    steps.push({ when, text: `${when} · ${text} Cost: about $${c.toFixed(2)}. Time: ${t}.`, cost_usd: c, time: t });
  };
  /** A step done once: its fee and minutes go into the plan's one-off totals. */
  const addOnce = (text: string, fee: number, mins: number, scaling = 0): void => {
    once += fee;
    onceMin += mins;
    add(text, fee + scaling, mins);
  };

  const since = p.listed_at === null ? 'before late 2021, the first listings DefiLlama dates' : `about ${p.listed_at.slice(0, 7)}`;
  addOnce(
    `Verify before connecting: reach ${p.name} only through its DefiLlama listing or its own docs, bookmark that address and use nothing else. On ${fam.explorer}, check the contract you are asked to approve: it should be verified and show deposits going back to ${since} (${p.years_listed.toFixed(1)} years listed). Never follow a search ad or a link sent in a message.`,
    0,
    12,
  );
  addOnce(`Wallet: set up ${fam.wallet} for ${chain} and make a fresh address used for this farm only, so its history is easy to read and to prove. Write the seed phrase on paper, not in a file or a photo.`, 0, 10);
  addOnce(
    `Fund ${chain}: ${fam.fund}. Send $20 first and wait for it to arrive, then the rest of the ${money(D)}.${fam.bridged ? ' Bridge risk: use only the official bridge named in the chain\'s docs, and never one found through a search result.' : ''} A transaction on ${chain} typically costs ${tx}.`,
    fam.fund_usd + fam.tx_usd,
    fam.fund_min,
  );
  addOnce(
    `Test with $${FARM.test_usd} before the full amount: ${book.test}. You are checking that the way out works and what it really costs, before ${money(D)} goes in. ${book.test_txs} transactions at ${tx}.`,
    book.test_txs * fam.tx_usd,
    10,
  );

  const sharePct = (D / p.tvl_usd) * 100;
  const scalingBps = book.bps_once + book.bps_week * weeks;
  const scaling = (scalingBps / 1e4) * D;
  addOnce(
    `${book.label}: ${book.enter(p.name, chain, money(D))} ${money(D)} is ${sharePct.toPrecision(2)}% of its ${money(p.tvl_usd)} TVL. ${book.enter_txs} transactions at ${tx}, plus ${Math.round(scalingBps)} bps of the deposit (${money(scaling)}) over ${weeks} weeks.`,
    book.enter_txs * fam.tx_usd,
    book.enter_min,
    scaling,
  );
  addOnce(`Bound the main risk, ${book.risk_label}: ${book.risk}.`, 0, 10);

  if (second !== null) {
    const fam2 = familyOf(second);
    const part = D * 0.3;
    addOnce(
      `Second chain: ${p.name} counts TVL on ${p.chains.length} chains, and ${second} is the cheapest of the others to transact on ($${fam2.tx_usd.toFixed(2)} a transaction). Move 30% (${money(part)}) there with ${fam2.wallet}, repeat the same action, and keep it for the whole hold so the address shows on two deployments. Bridge risk: accept a quote only under 0.1%, send $20 first, and never leave money resting in the bridge.`,
      legCost(second),
      fam2.fund_min + 10,
    );
  } else {
    addOnce(
      `Second position: ${p.name} counts TVL on ${chain} only, so deepen there instead of bridging: ${book.deepen} (30% is ${money(D * 0.3)}). Two distinct positions read as use, where one parked deposit reads as a farm. ${book.enter_txs} transactions at ${tx}.`,
      book.enter_txs * fam.tx_usd,
      12,
    );
  }

  const visits = Math.floor(weeks / book.every_weeks);
  const visitFee = book.visit_txs * fam.tx_usd;
  const g = p.change_7d;
  const floor = money(p.tvl_usd * FARM.exit_tvl_share);
  const trend =
    g === null
      ? 'the snapshot reports no 7-day change, so your first two checks are the baseline'
      : g <= -10
        ? `the 7-day change was ${g.toFixed(1)}%, so start with half (${money(D / 2)}) and add the rest after a check above -5%`
        : g >= 10
          ? `the 7-day change was +${g.toFixed(1)}%: new deposits dilute a pro-rata drop, so do not add size to chase it`
          : `the 7-day change was ${g > 0 ? '+' : ''}${g.toFixed(1)}%, inside normal noise`;
  const watchMin = weeks * FARM.watch_min + visits * book.visit_min;
  add(
    `Weekly watch (${FARM.watch_min} min, ${weeks} checks): read ${p.name}'s TVL and 7-day change. In the snapshot TVL was ${money(p.tvl_usd)} and ${trend}. Exit in full if TVL is under ${floor} (65% of that) or the 7-day change is under ${FARM.exit_change_pct}% on two checks running. ${book.every_weeks === 1 ? 'At every check' : `Every ${book.every_weeks} weeks`} also ${book.visit} (${visits} visits, about $${visitFee.toFixed(2)} and ${book.visit_min} min each).`,
    visits * visitFee,
    watchMin,
    `${watchMin} min over ${weeks} weeks`,
  );
  addOnce(
    `Unwind when an exit rule fires or after a claim: ${book.exit}. Send the money back to your exchange or home wallet and revoke the token approvals this address granted. ${book.exit_txs + 2} transactions at ${tx}.`,
    (book.exit_txs + 2) * fam.tx_usd,
    15,
  );
  addOnce(
    `Prepare for a claim: keep one sheet with every transaction hash, date, dollar amount and fee for this address on ${chain}${second !== null ? ` and ${second}` : ''}, plus a monthly screenshot of the position. If a claim opens, reach it only from your bookmark and claim to this same address (${tx}). Tax note: in many countries the token's dollar value on the claim day is income and a later sale is a separate gain, so write that value down.`,
    fam.tx_usd,
    20,
  );

  return { play, play_label: book.label, risk_label: book.risk_label, steps, deposit_usd: D, once_usd: round2(once), visit_usd: round2(visitFee), every_weeks: book.every_weeks, once_min: Math.round(onceMin), visit_min: book.visit_min, bps_once: book.bps_once, bps_week: book.bps_week };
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
  needs_apy: number; // yield the deposit must earn inside the protocol for the farm to match a T-bill; 0 when the drop alone does
  verdict: Verdict;
}

export interface EconomicsInput {
  tvl_usd: number;
  change_7d: number | null;
  implied_value_usd: number;
  plan: Plan;
}

/**
 * The farm's arithmetic at a deposit, a drop share and a horizon in weeks. dashboard/radar.js
 * farmEconomics() repeats it line for line.
 *   share  = deposit / (TVL x (1 + this week's change, clamped to +-30%) + deposit)
 *   credit = min(1, weeks / 26)                      (a shorter hold earns that fraction of its share)
 *   drop   = implied value x drop share x share x credit   (the implied value already carries the odds)
 *   fees   = one-off fees + visits x visit fee + (bps once + bps a week x weeks) x deposit
 *   net    = drop - fees;  T-bill = deposit x 4% x weeks/52;  edge = net - T-bill
 * FARM when the edge pays at least $25 per hands-on hour, MARGINAL when it is merely positive, else SKIP.
 * Yield the deposit earns inside the protocol is not in the snapshot and is counted as zero in the
 * verdict; needs_apy says what that yield would have to be for a SKIP to match the T-bill.
 */
export function farmEconomics(r: EconomicsInput, deposit: number, dropShare: number, weeks: number): Economics {
  const drift = Math.max(-FARM.dilution_clamp, Math.min(FARM.dilution_clamp, (r.change_7d ?? 0) / 100));
  const share = deposit / (r.tvl_usd * (1 + drift) + deposit);
  const credit = Math.min(1, weeks / FARM.full_credit_weeks);
  const drop = r.implied_value_usd * dropShare * share * credit;
  const fees = planFees(r.plan, deposit, weeks);
  const net = drop - fees;
  const tbill = (deposit * FARM.tbill_rate * weeks) / 52;
  const edge = net - tbill;
  const hours = planMinutes(r.plan, weeks) / 60;
  const verdict: Verdict = edge >= FARM.hourly_bar_usd * hours ? 'FARM' : edge > 0 ? 'MARGINAL' : 'SKIP';
  const needsApy = edge >= 0 ? 0 : (-edge / deposit) * (52 / weeks);
  return { share, drop_usd: round2(drop), fees_usd: round2(fees), net_usd: round2(net), tbill_usd: round2(tbill), edge_usd: round2(edge), hours: round2(hours), net_per_hour: round2(net / hours), needs_apy: Math.round(needsApy * 1e4) / 1e4, verdict };
}
