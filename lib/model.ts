export interface SnapshotProtocol {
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
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  implied_value_usd: number;
  implied_to_tvl: number;
  watchlist: boolean;
  confidence: number;
  confidence_components: Record<string, number>;
  comparable_multiple: number;
  comparable_sample_size: number;
  multipliers: {
    category_haircut: number;
    growth: number;
    age: number;
    breadth: number;
    risk: number;
  };
  risk_flags: string[];
  farm_steps: string[];
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols_scanned: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: BoardRow[];
  live: Array<{
    slug: string;
    name: string;
    category: string | null;
    chains: string[];
    tvl_usd: number;
    mcap_usd: number;
    change_7d: number | null;
  }>;
}

const EXCLUDED_CATEGORIES = new Set([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'Stablecoin Wrapper',
]);
const EXCHANGE_PREFIX = /^(?:Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const VERSION_ENDING = /\s(?:V\d+(?:\.\d+)?|v\d+(?:\.\d+)?|\d+\.\d+)$/;
const WRAPPED_OR_STAKED = /\b(?:wrapped|staked|staking)\b/i;
const DAY_MS = 86_400_000;

const HAIRCUTS: Record<string, number> = {
  'Risk Curators': 0.45,
  RWA: 0.55,
  'Onchain Capital Allocator': 0.6,
  CeDeFi: 0.5,
  Insurance: 0.7,
  Chain: 0.8,
  Payments: 0.7,
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function rounded(value: number, digits = 4): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const asOfMs = Date.parse(`${asOf}T00:00:00Z`);
  const listedMs = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(asOfMs) || !Number.isFinite(listedMs)) return null;
  return Math.max(0, Math.floor((asOfMs - listedMs) / DAY_MS));
}

function hasNoRecordedToken(protocol: SnapshotProtocol): boolean {
  return protocol.mcap_usd === null && protocol.gecko_id === null && protocol.symbol === null;
}

function isEarlyCandidate(protocol: SnapshotProtocol): boolean {
  return hasNoRecordedToken(protocol)
    && !EXCLUDED_CATEGORIES.has(protocol.category ?? '')
    && !VERSION_ENDING.test(protocol.name)
    && !WRAPPED_OR_STAKED.test(protocol.name)
    && !EXCHANGE_PREFIX.test(protocol.name);
}

function comparableMultiples(protocols: SnapshotProtocol[]): {
  global: number;
  byCategory: Map<string, { multiple: number; count: number }>;
} {
  const samples = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd >= 5_000_000);
  if (samples.length === 0) throw new Error('Snapshot has no live-token comparables.');
  const ratios = samples.map((p) => Math.min(5, Math.max(0.01, p.mcap_usd! / p.tvl_usd)));
  const global = median(ratios);
  const grouped = new Map<string, number[]>();
  samples.forEach((p, index) => {
    const category = p.category ?? 'Uncategorized';
    const values = grouped.get(category) ?? [];
    values.push(ratios[index]!);
    grouped.set(category, values);
  });
  const byCategory = new Map<string, { multiple: number; count: number }>();
  for (const [category, values] of grouped) {
    const count = values.length;
    const weight = count / (count + 8);
    const shrunk = median(values) * weight + global * (1 - weight);
    byCategory.set(category, { multiple: Math.min(1.25, Math.max(0.05, shrunk)), count });
  }
  return { global, byCategory };
}

function categoryMultiple(category: string | null, comparables: ReturnType<typeof comparableMultiples>) {
  return comparables.byCategory.get(category ?? 'Uncategorized')
    ?? { multiple: Math.min(1.25, Math.max(0.05, comparables.global)), count: 0 };
}

function confidenceFor(
  age: number | null,
  chainCount: number,
  change: number | null,
  comparableCount: number,
  tvl: number,
): { score: number; components: Record<string, number> } {
  const components = {
    age: Math.round(20 * (age === null ? 0.44 : 1 - Math.exp(-age / 365))),
    chain_breadth: Math.round(15 * Math.min(1, Math.log2(Math.max(1, chainCount)) / 3)),
    growth_stability: Math.round(20 * (change === null ? 0.5 : Math.exp(-Math.abs(change) / 30))),
    comparable_sample: Math.round(25 * comparableCount / (comparableCount + 12)),
    tvl_size: Math.round(20 * Math.min(1, Math.log10(tvl / 5_000_000) / 3)),
  };
  return { score: Math.max(0, Math.min(100, Object.values(components).reduce((a, b) => a + b, 0))), components };
}

function farmPlan(protocol: SnapshotProtocol): string[] {
  const category = (protocol.category ?? '').toLowerCase();
  const name = protocol.name;
  let action: string;
  if (category.includes('lend') || category.includes('cdp') || category.includes('collateral')) {
    action = `Supply a small stable-asset position to ${name}; read borrow and liquidation terms first.`;
  } else if (category.includes('dex') || category.includes('liquidity')) {
    action = `Add a small, unlevered position to a deep ${name} pool; account for impermanent loss.`;
  } else if (category.includes('yield') || category.includes('allocator') || category.includes('curator') || category.includes('vault')) {
    action = `Deposit a small amount into a ${name} vault only after checking strategy, fees, and withdrawal terms.`;
  } else if (category.includes('rwa')) {
    action = `Review ${name}'s eligibility and offering terms; use a small permitted subscription only if eligible.`;
  } else if (category.includes('restak') || category.includes('staking')) {
    action = `Review lockup and slashing terms, then stake a small amount only if the exposure is acceptable.`;
  } else if (category.includes('derivative') || category.includes('perpetual')) {
    action = `Use ${name}'s published sandbox or test environment; do not use leverage or open a live trade.`;
  } else if (category.includes('insurance')) {
    action = `Read exclusions and claim conditions, then compare a small cover quote from ${name}.`;
  } else if (category.includes('chain') || category.includes('payments')) {
    action = `Try one low-value native app action on ${name}'s primary chain; verify fees before signing.`;
  } else {
    action = `Complete one small, reversible core action in ${name}'s app after reading its current terms.`;
  }
  return [
    `Verify the app and documentation links from ${name}'s own official site; check the domain before opening anything. Cost: $0. Time: 5 minutes.`,
    `Use a separate low-balance wallet, keep its seed phrase offline, and set a monthly spend cap of $25-$100 before starting. Cost: $0-$5. Time: 10 minutes.`,
    `${action} Cost: $25-$100 capital at risk plus $1-$15 network fees. Time: 15-30 minutes once.`,
    `Review the position and protocol status monthly; repeat only the same low-risk action if fees and terms still make sense. Cost: $0-$10 per month. Time: 10 minutes monthly.`,
    `Revoke approvals you no longer need and follow a written exit rule: stop if terms, domain, or withdrawal access changes. Cost: $0-$10 network fees. Time: 5-15 minutes monthly.`,
  ];
}

function scoreProtocol(
  protocol: SnapshotProtocol,
  asOf: string,
  isWatchlist: boolean,
  comparables: ReturnType<typeof comparableMultiples>,
) {
  const age = ageDays(asOf, protocol.listed_at);
  const comparable = categoryMultiple(protocol.category, comparables);
  const haircut = HAIRCUTS[protocol.category ?? ''] ?? 1;
  const growth = protocol.change_7d === null
    ? 0.97
    : 1 + 0.35 * Math.tanh(protocol.change_7d / 25);
  const ageMultiplier = age === null ? 0.88 : 0.72 + 0.38 * (1 - Math.exp(-age / 730));
  const breadth = 1 + Math.min(0.12, 0.025 * Math.log2(Math.max(1, protocol.chains.length)));
  let risk = 1;
  const flags = ['DefiLlama records no token; this is not proof no token exists.'];
  if (protocol.change_7d !== null && protocol.change_7d < -15) {
    risk *= 0.9;
    flags.push('TVL falling fast');
  }
  if (protocol.chains.length <= 1) {
    risk *= 0.96;
    flags.push('Single-chain');
  }
  if (age !== null && age < 180) {
    risk *= 0.92;
    flags.push('Listed under 6 months');
  }
  if (comparable.count < 8) flags.push('Thin comparable sample');
  if (haircut < 1) flags.push('TVL may include client assets');
  const implied = Math.max(1, Math.round(
    protocol.tvl_usd * comparable.multiple * haircut * growth * ageMultiplier * breadth * risk,
  ));
  const confidence = confidenceFor(age, protocol.chains.length, protocol.change_7d, comparable.count, protocol.tvl_usd);
  return {
    protocol,
    age,
    implied,
    comparable,
    haircut,
    growth,
    ageMultiplier,
    breadth,
    risk,
    flags,
    confidence,
    isWatchlist,
  };
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const protocols = snapshot.protocols;
  const comparables = comparableMultiples(protocols);
  const bySlug = new Map(protocols.map((p) => [p.slug, p]));
  const watchlist = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const protocol = bySlug.get(slug);
    if (!protocol) throw new Error(`Watchlist slug is missing from protocols: ${slug}`);
    chosen.set(slug, protocol);
  }
  const early = protocols
    .filter((p) => !chosen.has(p.slug) && p.tvl_usd < snapshot.floor_usd && isEarlyCandidate(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug, 'en'))
    .slice(0, 180);
  for (const protocol of early) chosen.set(protocol.slug, protocol);

  const scored = [...chosen.values()]
    .map((p) => scoreProtocol(p, snapshot.as_of, watchlist.has(p.slug), comparables))
    .sort((a, b) => b.implied - a.implied || a.protocol.slug.localeCompare(b.protocol.slug, 'en'));
  const board: BoardRow[] = scored.map((item, index) => ({
    rank: index + 1,
    slug: item.protocol.slug,
    name: item.protocol.name,
    category: item.protocol.category,
    chains: item.protocol.chains,
    tvl_usd: item.protocol.tvl_usd,
    change_7d: item.protocol.change_7d,
    age_days: item.age,
    implied_value_usd: item.implied,
    implied_to_tvl: rounded(item.implied / item.protocol.tvl_usd),
    watchlist: item.isWatchlist,
    confidence: item.confidence.score,
    confidence_components: item.confidence.components,
    comparable_multiple: rounded(item.comparable.multiple),
    comparable_sample_size: item.comparable.count,
    multipliers: {
      category_haircut: rounded(item.haircut),
      growth: rounded(item.growth),
      age: rounded(item.ageMultiplier),
      breadth: rounded(item.breadth),
      risk: rounded(item.risk),
    },
    risk_flags: item.flags,
    farm_steps: farmPlan(item.protocol),
  }));
  const live = protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || a.slug.localeCompare(b.slug, 'en'))
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
    }));
  return {
    board,
    radar: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      protocols_scanned: protocols.length,
      watchlist_size: snapshot.watchlist.length,
      board_size: board.length,
      early_size: early.length,
      live_size: live.length,
      rows: board,
      live,
    },
  };
}

export function parseSnapshot(text: string): Snapshot {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Snapshot must be a JSON object.');
  const raw = value as Record<string, unknown>;
  if (typeof raw.as_of !== 'string' || !Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('Snapshot is missing as_of, protocols, or watchlist.');
  }
  const protocols = raw.protocols as SnapshotProtocol[];
  if (protocols.some((p) => !p || typeof p.slug !== 'string' || typeof p.name !== 'string' || !Number.isFinite(p.tvl_usd))) {
    throw new Error('Snapshot contains a malformed protocol record.');
  }
  return {
    as_of: raw.as_of,
    source: typeof raw.source === 'string' ? raw.source : '',
    floor_usd: typeof raw.floor_usd === 'number' ? raw.floor_usd : 50_000_000,
    protocols,
    watchlist: raw.watchlist as string[],
  };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4_000) return `board has invalid row count ${board.length}`;
  const slugs = new Set<string>();
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (row.rank !== i + 1) return `rank sequence fails at row ${i + 1}`;
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd < 1) return `${row.slug} has invalid implied value`;
    if (i > 0 && row.implied_value_usd > board[i - 1]!.implied_value_usd) return `value rises at rank ${row.rank}`;
    if (slugs.has(row.slug)) return `duplicate slug ${row.slug}`;
    slugs.add(row.slug);
    if (row.farm_steps.length !== 5 || row.farm_steps.some((s) => s.trim().length < 20 || s.trim().length > 600)) {
      return `${row.slug} has invalid farm steps`;
    }
  }
  const missing = snapshot.watchlist.filter((slug) => !slugs.has(slug));
  if (missing.length) return `missing watchlist rows: ${missing.join(', ')}`;
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
