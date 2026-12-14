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

export interface Comparable {
  global_median: number;
  category_median: number;
  comparable_multiple: number;
  sample_size: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  implied_value_usd: number;
  watchlist: boolean;
  age_days: number | null;
  confidence: number;
  risk_flags: string[];
  farm_steps: string[];
  model: {
    comparable: Comparable;
    haircut: number;
    growth_multiplier: number;
    age_multiplier: number;
    breadth_multiplier: number;
    risk_multiplier: number;
    implied_formula: string;
  };
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols_scanned: number;
  watchlist_size: number;
  board_size: number;
  live_size: number;
  model_note: string;
  comparables: ComparableSummary;
  rows: BoardRow[];
  live: LiveRow[];
}

export interface ComparableSummary {
  live_sample_size: number;
  global_median: number;
}

const DAY_MS = 86400000;
const EARLY_ROWS = 180;
const LIVE_ROWS = 24;

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SnapshotError('snapshot.json is not JSON'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not an object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || typeof o.source !== 'string' || typeof o.floor_usd !== 'number') throw new SnapshotError('snapshot.json has invalid headline fields');
  if (!Array.isArray(o.protocols) || !Array.isArray(o.watchlist)) throw new SnapshotError('snapshot.json lacks protocols or watchlist');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number') throw new SnapshotError(`snapshot protocol ${i} lacks required fields`);
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

function median(values: number[]): number {
  const x = values.slice().sort((a, b) => a - b);
  if (!x.length) return 1;
  const m = Math.floor(x.length / 2);
  return x.length % 2 ? x[m]! : (x[m - 1]! + x[m]!)/2;
}

function clamp(n: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, n));
}

function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a-b)/DAY_MS));
}

function comparableMap(snapshot: Snapshot): { map: Map<string, Comparable>; global: number; liveSample: number } {
  const ratios: number[] = [];
  const byCategory = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd >= 5_000_000) {
      const ratio = clamp(p.mcap_usd/p.tvl_usd, 0.01, 5);
      ratios.push(ratio);
      const c = p.category || 'Other';
      const a = byCategory.get(c) ?? [];
      a.push(ratio);
      byCategory.set(c, a);
    }
  }
  const global = median(ratios);
  const map = new Map<string, Comparable>();
  for (const [category, values] of byCategory) {
    const n = values.length;
    const catMedian = median(values);
    const weight = n/(n+8);
    const multiple = clamp(catMedian*weight + global*(1-weight), 0.05, 1.25);
    map.set(category, { global_median: global, category_median: catMedian, comparable_multiple: multiple, sample_size: n });
  }
  return { map, global, liveSample: ratios.length };
}

function haircut(category: string | null): number {
  switch (category) {
    case 'Risk Curators': return 0.45;
    case 'RWA': return 0.55;
    case 'Onchain Capital Allocator': return 0.60;
    case 'CeDeFi': return 0.50;
    case 'Insurance': return 0.70;
    case 'Chain': return 0.80;
    case 'Payments': return 0.70;
    default: return 1;
  }
}

function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(?:V\d+(?:\.\d+)?|v\d+(?:\.\d+)?|\d+\.\d+)$/;
const WHOLE_WORD_STUFF = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_START = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

export function isEarlyEligible(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (['CEX','Bridge','Canonical Bridge','Liquid Staking','Liquid Restaking','Restaked BTC','Stablecoin Wrapper'].includes(p.category ?? '')) return false;
  if (VERSIONED.test(p.name) || WHOLE_WORD_STUFF.test(p.name) || EXCHANGE_START.test(p.name)) return false;
  return true;
}

function confidence(p: SnapshotProtocol, age: number | null, sample: number): number {
  const ageScore = age === null ? 45 : clamp(age/730*100, 0, 100);
  const breadthScore = clamp(p.chains.length/5*100, 0, 100);
  const growth = p.change_7d;
  const stability = growth === null ? 45 : clamp(100-Math.abs(growth)*1.8, 15, 100);
  const sampleScore = clamp(sample/30*100, 0, 100);
  const tvlScore = clamp(Math.log10(Math.max(5_000_000,p.tvl_usd)/5_000_000)/3*100, 20, 100);
  return Math.round(clamp(ageScore*.20+breadthScore*.20+stability*.20+sampleScore*.20+tvlScore*.20,0,100));
}

function riskFlags(p: SnapshotProtocol, age: number | null): string[] {
  const flags: string[] = [];
  if (p.change_7d !== null && p.change_7d < -15) flags.push('TVL falling fast');
  if (age !== null && age < 180) flags.push('Listed under 6 months');
  if (p.chains.length <= 1) flags.push('Single-chain');
  if (p.category && ['Risk Curators','RWA','Onchain Capital Allocator','CeDeFi','Insurance','Chain','Payments'].includes(p.category)) flags.push('TVL is mostly client assets');
  const caveat = 'DefiLlama records no token';
  return [...flags, caveat];
}

function categoryAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} USDC to ${p.name} on ${chain}; borrow sparingly and monitor health.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('swap') || c.includes('leveraged farm')) return `Add $${capital} to a stable-pair pool on ${p.name} on ${chain}; review impermanent loss.`;
  if (c.includes('rwa')) return `Deposit $${capital} into ${p.name} on ${chain} only after reading its asset and redemption terms.`;
  if (c.includes('restak') || c.includes('staking')) return `Delegate $${capital} through ${p.name} on ${chain}; verify unbonding and slashing rules.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Use $${capital} USDC as margin at ${p.name} on ${chain}; set a fixed test position and no leverage above 1x.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into one reviewed ${p.name} vault on ${chain}; verify custodian and withdrawal terms.`;
  if (c.includes('insurance')) return `Purchase $${capital} of cover through ${p.name} on ${chain}; confirm covered risks and claim process.`;
  if (c.includes('payment')) return `Move $${capital} USDC through ${p.name} on ${chain} once and keep the route and fee receipt.`;
  if (c.includes('chain')) return `Bridge $${capital} USDC to ${chain} and complete one low-risk native app action through ${p.name}.`;
  return `Deposit $${capital} USDC into ${p.name} on ${chain}; verify the test transaction in the official app.`;
}

export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const capital = p.tvl_usd >= 5e9 ? 250 : p.tvl_usd >= 1e9 ? 150 : p.tvl_usd >= 1e8 ? 100 : 50;
  const hold = age !== null && age < 180 ? 60 : age !== null && age < 365 ? 45 : 30;
  const action = categoryAction(p, capital, chain);
  return [
    `Verify ${p.name}'s official app, contract and announcements from the protocol's own site; reject paid claims or look-alike links. Cost: $0-$5 in test fees. Time: 10 minutes.`,
    `${action} Time: 15-30 minutes. Cost: $${capital} capital plus about $${capital >= 150 ? 8 : 4} gas.`,
    `Use a separate low-balance wallet and keep the seed phrase offline; never paste or share it, even for support. Cost: $0. Time: 5-10 minutes.`,
    `Weekly, repeat one documented qualifying action for ${hold} days, then revoke unnecessary approvals and review every permission. Cost: about $2-$8 weekly. Time: 10 minutes weekly.`,
    `Set a fixed monthly budget of $${Math.round(capital*0.5)}-$${capital}; exit if TVL drops 15% in 7 days, an official warning appears, or the position loses 20%. Cost: $0 to $5 gas. Time: 10 minutes monthly.`,
  ];
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows`;
  const slugs = new Set<string>();
  const watch = new Set(snapshot.watchlist);
  for (const r of board) {
    if (slugs.has(r.slug)) return `duplicate slug ${r.slug}`;
    slugs.add(r.slug);
  }
  for (const s of snapshot.watchlist) if (!slugs.has(s)) return `misses watchlist slug ${s}`;
  for (let i=0;i<board.length;i++) {
    const r=board[i]!;
    if (r.rank !== i+1) return `rank at row ${i+1} is ${r.rank}`;
    if (r.implied_value_usd <= 0 || !Number.isSafeInteger(r.implied_value_usd)) return `invalid value for ${r.slug}`;
    if (i>0 && r.implied_value_usd>board[i-1]!.implied_value_usd) return `values are not descending at ${r.slug}`;
    if (r.farm_steps.length<3 || r.farm_steps.length>12) return `bad farm step count for ${r.slug}`;
    for (const s of r.farm_steps) if (s.trim().length<20 || s.trim().length>600) return `bad farm step length for ${r.slug}`;
  }
  if (board.length>=2 && board[0]!.implied_value_usd===board[board.length-1]!.implied_value_usd) return 'all implied values are identical';
  return null;
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const comparable = comparableMap(snapshot);
  const bySlug = new Map(snapshot.protocols.map(p => [p.slug,p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p) chosen.set(slug,p);
  }
  const early = snapshot.protocols
    .filter(p => p.tvl_usd < snapshot.floor_usd && isEarlyEligible(p) && !chosen.has(p.slug))
    .sort((a,b) => b.tvl_usd-a.tvl_usd || (a.slug<b.slug?-1:a.slug>b.slug?1:0))
    .slice(0,EARLY_ROWS);
  for (const p of early) chosen.set(p.slug,p);

  const scored = [...chosen.values()].map(p => {
    const age=ageDays(snapshot.as_of,p.listed_at);
    const c=comparable.map.get(p.category||'Other') ?? {global_median:comparable.global,category_median:comparable.global,comparable_multiple:clamp(comparable.global,0.05,1.25),sample_size:0};
    const haircutValue=haircut(p.category);
    const growth=p.change_7d===null?0.97:1+0.35*Math.tanh(p.change_7d/25);
    const ageValue=age===null?0.88:0.72+0.38*(1-Math.exp(-age/730));
    const breadth=1+Math.min(0.12,0.025*Math.log2(Math.max(1,p.chains.length)));
    let risk=1;
    if (p.change_7d!==null && p.change_7d<-15) risk*=0.90;
    if (p.chains.length===1) risk*=0.96;
    if (age!==null && age<180) risk*=0.92;
    const implied=Math.max(1,Math.round(p.tvl_usd*c.comparable_multiple*haircutValue*growth*ageValue*breadth*risk));
    return {p,age,c,haircutValue,growth,ageValue,breadth,risk,implied};
  });
  scored.sort((a,b)=>b.implied-a.implied || (a.p.slug<b.p.slug?-1:a.p.slug>b.p.slug?1:0));
  const board=scored.map((s,i)=>{
    return {
      rank:i+1,
      slug:s.p.slug,
      name:s.p.name,
      category:s.p.category,
      chains:s.p.chains,
      tvl_usd:s.p.tvl_usd,
      change_7d:s.p.change_7d,
      implied_value_usd:s.implied,
      watchlist:snapshot.watchlist.includes(s.p.slug),
      age_days:s.age,
      confidence:confidence(s.p,s.age,s.c.sample_size),
      risk_flags:riskFlags(s.p,s.age),
      farm_steps:farmSteps(s.p,s.age),
      model:{
        comparable:s.c,
        haircut:s.haircutValue,
        growth_multiplier:s.growth,
        age_multiplier:s.ageValue,
        breadth_multiplier:s.breadth,
        risk_multiplier:s.risk,
        implied_formula:'TVL x comparable multiple x haircut x growth x age x breadth x risk',
      },
    };
  });
  const live=snapshot.protocols
    .filter(p=>p.mcap_usd!==null && p.mcap_usd>0)
    .sort((a,b)=>(b.mcap_usd!-a.mcap_usd!)||b.tvl_usd-a.tvl_usd||(a.slug<b.slug?-1:a.slug>b.slug?1:0))
    .slice(0,LIVE_ROWS)
    .map(p=>({slug:p.slug,name:p.name,category:p.category,chains:p.chains,tvl_usd:p.tvl_usd,mcap_usd:p.mcap_usd!,change_7d:p.change_7d}));
  const radar: RadarData={as_of:snapshot.as_of,source:snapshot.source,floor_usd:snapshot.floor_usd,protocols_scanned:snapshot.protocols.length,watchlist_size:snapshot.watchlist.length,board_size:board.length,live_size:live.length,model_note:'TVL x comparable mcap/TVL multiple x client-TVl haircut x 7d growth x age x chain breadth x risk.',comparables:{live_sample_size:comparable.liveSample,global_median:comparable.global},rows:board,live};
  return {board,radar};
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
