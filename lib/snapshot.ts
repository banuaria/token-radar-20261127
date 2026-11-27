// Reading the sealed snapshot and putting each of its protocols in exactly one group.
// Standard library only. Nothing here reads a clock: every age is measured from the snapshot's as_of.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

/** The six groups. Every protocol lands in one, and only the first three are ranked. */
export type Group = 'watchlist' | 'below_floor' | 'off_list' | 'priced' | 'no_cap' | 'set_aside';

export interface Placement {
  group: Group;
  reason: string;
}

/** A market cap under this is a dead or unlisted ticker, not a price to learn from. */
export const USABLE_CAP_USD = 1_000_000;

const SET_ASIDE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/;

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!raw || !Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) throw new Error('snapshot: protocols and watchlist are required');
  if (typeof raw.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.as_of)) throw new Error('snapshot: as_of must be YYYY-MM-DD');
  for (const p of raw.protocols) {
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || !(p.tvl_usd > 0)) throw new Error(`snapshot: bad protocol ${String(p.slug)}`);
    if (!Array.isArray(p.chains)) p.chains = [];
  }
  return raw;
}

export const recordsToken = (p: Protocol): boolean => p.gecko_id !== null || p.symbol !== null;

/** Whole days between two YYYY-MM-DD dates. */
export function daysBetween(from: string, to: string): number {
  const utc = (d: string): number => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/** The first listed_at in the file. DefiLlama dates no listing before it, so an undated protocol is read as at least this old. */
export function earliestListing(snapshot: Snapshot): string {
  let first = snapshot.as_of;
  for (const p of snapshot.protocols) if (p.listed_at !== null && p.listed_at < first) first = p.listed_at;
  return first;
}

/** Why a pre-token protocol is not ranked, or null when it is rankable. Field rules only, no names listed. */
export function setAsideReason(p: Protocol): string | null {
  if (p.category !== null && SET_ASIDE_CATEGORIES.has(p.category)) return `category ${p.category}`;
  if (VERSIONED.test(p.name)) return 'versioned name';
  if (WRAPPED.test(p.name)) return 'wrapped or staked by name';
  if (EXCHANGE.test(p.name)) return 'exchange product by name';
  return null;
}

export function placeProtocol(p: Protocol, snapshot: Snapshot, watch: Set<string>): Placement {
  if (watch.has(p.slug)) return { group: 'watchlist', reason: 'on the snapshot watchlist: no token recorded, TVL at or above the floor' };
  if (recordsToken(p)) {
    if (p.mcap_usd !== null && p.mcap_usd >= USABLE_CAP_USD) return { group: 'priced', reason: 'records a token with a usable market cap: a priced comparable' };
    return { group: 'no_cap', reason: p.mcap_usd === null ? 'records a token, no market cap in the snapshot' : 'records a token, market cap under $1M is not a usable price' };
  }
  const aside = setAsideReason(p);
  if (aside !== null) return { group: 'set_aside', reason: `no token recorded, set aside: ${aside}` };
  if (p.tvl_usd < snapshot.floor_usd) return { group: 'below_floor', reason: 'no token recorded, TVL below the watchlist floor' };
  return { group: 'off_list', reason: 'no token recorded, at or above the floor, left off the watchlist by the house (parent protocol on record)' };
}
