import type { HubService, HubShop } from "./types";

export type SearchCategory = { key: string; label: string; terms: readonly string[] };
export type Suggestion = { key: string; label: string; shopCount: number };
export type MatchField = "name" | "category" | "service" | "place";
export type MatchQuality = "exact" | "prefix" | "typo";
export type ShopMatch = {
  matchField: MatchField;
  matchQuality: MatchQuality;
  matchedLabel?: string;
  matchedService?: HubService;
  shop: HubShop;
};
export type SearchResult = {
  categories: Suggestion[];
  closest?: string;
  corrected?: string;
  services: Suggestion[];
  shops: ShopMatch[];
};

const FILLER_WORDS = new Set(["em", "de", "da", "do", "no", "na", "para", "com", "e"]);
const FIELD_RANK: Record<MatchField, number> = { name: 0, category: 1, service: 2, place: 3 };
const QUALITY_RANK: Record<MatchQuality, number> = { exact: 0, prefix: 1, typo: 2 };

export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function queryTokens(query: string): string[] {
  const norm = normalizeText(query);
  if (!norm) return [];

  return norm.split(" ").filter((token) => token.length > 0 && !FILLER_WORDS.has(token));
}

export function hasActiveSearchQuery(query: string): boolean {
  return queryTokens(query).length > 0;
}

// Reusable DP rows avoid per-call Int16Array allocations during typo and closest-term scans.
let dpPrevPrev = new Int16Array(64);
let dpPrev = new Int16Array(64);
let dpCurr = new Int16Array(64);

function ensureDpCapacity(size: number) {
  if (dpCurr.length >= size) return;
  const nextSize = Math.max(size, dpCurr.length * 2);
  dpPrevPrev = new Int16Array(nextSize);
  dpPrev = new Int16Array(nextSize);
  dpCurr = new Int16Array(nextSize);
}

// Optimal string alignment (Damerau-Levenshtein) bounded by maxDist with Ukkonen diagonal banding.
// When prefix is true, returns the minimum distance between `a` and any prefix of `b`.
function editDistanceBounded(a: string, b: string, maxDist: number, prefix = false): number {
  const la = a.length;
  const lb = prefix ? Math.min(b.length, la + maxDist) : b.length;
  if (prefix ? b.length < la - maxDist : Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  ensureDpCapacity(lb + 1);
  let prevPrev = dpPrevPrev;
  let prev = dpPrev;
  let curr = dpCurr;
  const inf = maxDist + 1;

  const initEnd = Math.min(lb, maxDist);
  for (let j = 0; j <= initEnd; j += 1) prev[j] = j;

  for (let i = 1; i <= la; i += 1) {
    const jStart = i > maxDist ? i - maxDist : 1;
    const jEnd = i + maxDist < lb ? i + maxDist : lb;
    const prevBandEnd = i - 1 + maxDist;
    const leftBound = i - maxDist;

    curr[0] = i <= maxDist ? i : inf;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    const prevCa = i > 1 ? a.charCodeAt(i - 2) : -1;

    for (let j = jStart; j <= jEnd; j += 1) {
      const cb = b.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;

      let best = prev[j - 1] + cost;
      if (j <= prevBandEnd) {
        const del = prev[j] + 1;
        if (del < best) best = del;
      }
      if (j > leftBound) {
        const ins = curr[j - 1] + 1;
        if (ins < best) best = ins;
      }
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && prevCa === cb) {
        const trans = prevPrev[j - 2] + 1;
        if (trans < best) best = trans;
      }

      curr[j] = best;
      if (best < rowMin) rowMin = best;
    }
    if (rowMin > maxDist) return inf;

    const tmp = prevPrev;
    prevPrev = prev;
    prev = curr;
    curr = tmp;
  }

  if (!prefix) return prev[lb];

  let min = inf;
  const minStart = la > maxDist ? la - maxDist : 0;
  for (let j = minStart; j <= lb; j += 1) {
    if (prev[j] < min) min = prev[j];
  }
  return min;
}

// 26-bit mask of ASCII letters a-z for an exact Damerau-Levenshtein lower bound.
function letterMask(text: string): number {
  let mask = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c >= 97 && c <= 122) mask |= 1 << (c - 97);
  }

  return mask;
}

function popcount32(x: number): number {
  let v = x - ((x >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);

  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function typoBudget(tokenLength: number): number {
  if (tokenLength >= 8) return 2;
  if (tokenLength >= 4) return 1;

  return 0;
}

type FieldPosting = {
  field: MatchField;
  shopIndex: number;
  serviceIndex: number; // -1 when not a service match
};

type IndexedShop = {
  dayOrder: number;
  shop: HubShop;
  serviceNorms: string[];
};

type IndexedCategory = {
  key: string;
  label: string;
  normTokens: string[];
};

export type SearchIndex = {
  categories: IndexedCategory[];
  categoryByKey: Map<string, IndexedCategory>;
  // Inverted index: normalized token -> postings list (for O(1) exact and fast prefix lookup).
  postings: Map<string, FieldPosting[]>;
  // Vocabulary bucketed by length so typo scans touch only nearby lengths.
  vocabByLen: Map<number, string[]>;
  // Display label lookup for "closest term" on zero-result queries.
  displayTerms: Array<{ label: string; mask: number; norm: string }>;
  shops: IndexedShop[];
  // All distinct normalized tokens sorted for binary-search prefix matching.
  sortedTokens: string[];
};

function pushPosting(map: Map<string, FieldPosting[]>, token: string, posting: FieldPosting) {
  let list = map.get(token);
  if (!list) {
    list = [];
    map.set(token, list);
  }
  list.push(posting);
}

export function buildSearchIndex(shops: HubShop[], categories: SearchCategory[]): SearchIndex {
  const postings = new Map<string, FieldPosting[]>();
  const categoryByKey = new Map<string, IndexedCategory>();
  const displaySeen = new Set<string>();
  const displayTerms: Array<{ label: string; mask: number; norm: string }> = [];

  const rememberDisplay = (label: string) => {
    const norm = normalizeText(label);
    if (!norm || displaySeen.has(norm)) return;
    displaySeen.add(norm);
    displayTerms.push({ label, mask: letterMask(norm), norm });
  };

  const indexedCategories: IndexedCategory[] = categories.map((cat) => {
    const raw = [cat.label, ...cat.terms].join(" ");
    const normTokens = [...new Set(normalizeText(raw).split(" ").filter(Boolean))];
    const item = { key: cat.key, label: cat.label, normTokens };
    categoryByKey.set(cat.key, item);
    rememberDisplay(cat.label);
    return item;
  });

  const indexedShops: IndexedShop[] = shops.map((shop, shopIndex) => {
    const seenShopToken = new Set<string>();
    const addField = (text: string | null | undefined, field: MatchField, serviceIndex = -1) => {
      if (!text) return;
      const tokens = normalizeText(text).split(" ").filter(Boolean);
      for (const token of tokens) {
        const key = `${field}:${serviceIndex}:${token}`;
        if (seenShopToken.has(key)) continue;
        seenShopToken.add(key);
        pushPosting(postings, token, { field, serviceIndex, shopIndex });
      }
    };

    rememberDisplay(shop.name);
    addField(shop.name, "name");
    for (const catKey of shop.categories) {
      const cat = categoryByKey.get(catKey);
      if (cat) {
        for (const token of cat.normTokens) addField(token, "category");
      }
    }
    const serviceNorms = shop.services.map((service, serviceIndex) => {
      rememberDisplay(service.name);
      addField(service.name, "service", serviceIndex);
      return normalizeText(service.name);
    });
    addField(shop.district, "place");
    addField(shop.city, "place");

    return { dayOrder: shopIndex, serviceNorms, shop };
  });

  const sortedTokens = [...postings.keys()].sort();
  const vocabByLen = new Map<number, string[]>();
  for (const token of sortedTokens) {
    const len = token.length;
    let bucket = vocabByLen.get(len);
    if (!bucket) {
      bucket = [];
      vocabByLen.set(len, bucket);
    }
    bucket.push(token);
  }

  return {
    categories: indexedCategories,
    categoryByKey,
    displayTerms,
    postings,
    shops: indexedShops,
    sortedTokens,
    vocabByLen,
  };
}

// Lower-bound binary search on sortedTokens.
function firstWithPrefix(sorted: string[], prefix: string): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < prefix) lo = mid + 1;
    else hi = mid;
  }

  return lo;
}

type TokenHit = {
  matchedToken: string;
  postings: FieldPosting[];
  quality: MatchQuality;
};

function matchToken(index: SearchIndex, token: string): TokenHit[] {
  const hits: TokenHit[] = [];
  const exact = index.postings.get(token);
  if (exact) hits.push({ matchedToken: token, postings: exact, quality: "exact" });

  // Prefix scan via binary search (skip exact duplicate).
  let pos = firstWithPrefix(index.sortedTokens, token);
  while (pos < index.sortedTokens.length) {
    const candidate = index.sortedTokens[pos];
    if (!candidate.startsWith(token)) break;
    if (candidate !== token) {
      const list = index.postings.get(candidate);
      if (list) hits.push({ matchedToken: candidate, postings: list, quality: "prefix" });
    }
    pos += 1;
  }

  if (hits.length > 0) return hits;

  // Typo fallback only when exact and prefix produced nothing.
  const maxDist = typoBudget(token.length);
  if (maxDist === 0) return [];

  let bestDist = maxDist + 1;
  let bestTokens: string[] = [];
  for (let len = token.length - maxDist; len <= token.length + maxDist; len += 1) {
    const bucket = index.vocabByLen.get(len);
    if (!bucket) continue;
    for (let i = 0; i < bucket.length; i += 1) {
      const candidate = bucket[i];
      const dist = editDistanceBounded(token, candidate, Math.min(maxDist, bestDist));
      if (dist <= maxDist) {
        if (dist < bestDist) {
          bestDist = dist;
          bestTokens = [candidate];
        } else if (dist === bestDist) {
          bestTokens.push(candidate);
        }
      }
    }
  }

  if (bestTokens.length === 0 && token.length >= 5) {
    // Prefix-typo fallback for unfinished words: same first letter only, longer candidates only.
    const firstCode = token.charCodeAt(0);
    let start = firstWithPrefix(index.sortedTokens, token[0]);
    while (start < index.sortedTokens.length) {
      const candidate = index.sortedTokens[start];
      if (candidate.charCodeAt(0) !== firstCode) break;
      start += 1;
      if (candidate.length <= token.length) continue;
      const dist = editDistanceBounded(token, candidate, Math.min(maxDist, bestDist), true);
      if (dist <= maxDist) {
        if (dist < bestDist) {
          bestDist = dist;
          bestTokens = [candidate];
        } else if (dist === bestDist) {
          bestTokens.push(candidate);
        }
      }
    }
  }

  return bestTokens.map((matchedToken) => ({
    matchedToken,
    postings: index.postings.get(matchedToken) ?? [],
    quality: "typo" as const,
  }));
}

function findClosestTerm(index: SearchIndex, queryNorm: string): string | undefined {
  let bestLabel: string | undefined;
  let bestScore = Infinity;
  const qLen = queryNorm.length;
  const qMask = letterMask(queryNorm);

  for (let i = 0; i < index.displayTerms.length; i += 1) {
    const term = index.displayTerms[i];
    const tLen = term.norm.length;
    const maxAllowed = Math.max(3, Math.floor(Math.max(qLen, tLen) * 0.5));
    const limit = Math.min(maxAllowed, bestScore - 1);
    if (limit < 0 || Math.abs(qLen - tLen) > limit) continue;

    if (
      popcount32(qMask & ~term.mask) > limit ||
      popcount32(term.mask & ~qMask) > limit
    ) {
      continue;
    }

    const dist = editDistanceBounded(queryNorm, term.norm, limit);
    if (dist <= limit) {
      bestScore = dist;
      bestLabel = term.label;
      if (bestScore === 0) break;
    }
  }

  return bestLabel;
}

export function searchShops(index: SearchIndex, query: string): SearchResult {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return { categories: [], services: [], shops: [] };

  const correctedParts: string[] = [];
  let hadCorrection = false;

  // For each token, record the best (field, quality, serviceIndex) per shop.
  type ShopScore = { field: MatchField; quality: MatchQuality; serviceIndex: number };
  let activeShops: Map<number, ShopScore> | null = null;
  const matchedServiceKeys = new Map<string, { label: string; shopIds: Set<number> }>();

  for (let tIdx = 0; tIdx < tokens.length; tIdx += 1) {
    const token = tokens[tIdx];
    const hits = matchToken(index, token);
    if (hits.length === 0) {
      const closest = findClosestTerm(index, tokens.join(" "));
      return { categories: [], ...(closest ? { closest } : {}), services: [], shops: [] };
    }

    if (hits[0].quality === "typo") {
      hadCorrection = true;
      correctedParts.push(hits[0].matchedToken);
    } else {
      correctedParts.push(token);
    }

    const tokenShops = new Map<number, ShopScore>();
    for (let hIdx = 0; hIdx < hits.length; hIdx += 1) {
      const hit = hits[hIdx];
      for (let pIdx = 0; pIdx < hit.postings.length; pIdx += 1) {
        const posting = hit.postings[pIdx];
        if (activeShops && !activeShops.has(posting.shopIndex)) continue;

        const existing = tokenShops.get(posting.shopIndex);
        if (
          !existing ||
          QUALITY_RANK[hit.quality] < QUALITY_RANK[existing.quality] ||
          (hit.quality === existing.quality && FIELD_RANK[posting.field] < FIELD_RANK[existing.field])
        ) {
          tokenShops.set(posting.shopIndex, {
            field: posting.field,
            quality: hit.quality,
            serviceIndex: posting.serviceIndex,
          });
        }

        if (posting.field === "service" && posting.serviceIndex >= 0) {
          const item = index.shops[posting.shopIndex];
          const norm = item.serviceNorms[posting.serviceIndex];
          const service = item.shop.services[posting.serviceIndex];
          let entry = matchedServiceKeys.get(norm);
          if (!entry) {
            entry = { label: service.name, shopIds: new Set() };
            matchedServiceKeys.set(norm, entry);
          }
          entry.shopIds.add(posting.shopIndex);
        }
      }
    }

    activeShops = tokenShops;
    if (activeShops.size === 0) {
      const closest = findClosestTerm(index, tokens.join(" "));
      return { categories: [], ...(closest ? { closest } : {}), services: [], shops: [] };
    }
  }

  const finalShops = activeShops ?? new Map<number, ShopScore>();
  const matches: ShopMatch[] = [];
  const categoryCounts = new Map<string, number>();

  for (const [shopIndex, score] of finalShops) {
    const indexed = index.shops[shopIndex];
    const matchedService =
      score.field === "service" && score.serviceIndex >= 0 ? indexed.shop.services[score.serviceIndex] : undefined;

    for (const catKey of indexed.shop.categories) {
      categoryCounts.set(catKey, (categoryCounts.get(catKey) ?? 0) + 1);
    }

    matches.push({
      matchField: score.field,
      matchQuality: score.quality,
      ...(matchedService ? { matchedLabel: matchedService.name, matchedService } : {}),
      shop: indexed.shop,
    });
  }

  // Ranking: exact/prefix before typo; shop name > category > service > place; ties keep day's order.
  const orderById = new Map(index.shops.map((item) => [item.shop.id, item.dayOrder]));
  matches.sort((a, b) => {
    const qa = a.matchQuality === "typo" ? 1 : 0;
    const qb = b.matchQuality === "typo" ? 1 : 0;
    if (qa !== qb) return qa - qb;
    const fa = FIELD_RANK[a.matchField];
    const fb = FIELD_RANK[b.matchField];
    if (fa !== fb) return fa - fb;

    return (orderById.get(a.shop.id) ?? 0) - (orderById.get(b.shop.id) ?? 0);
  });

  // Service suggestions: only those belonging to the final matched shop set.
  const services: Suggestion[] = [...matchedServiceKeys.entries()]
    .map(([key, entry]) => ({
      key,
      label: entry.label,
      shopCount: [...entry.shopIds].filter((id) => finalShops.has(id)).length,
    }))
    .filter((item) => item.shopCount > 0)
    .sort((a, b) => b.shopCount - a.shopCount || a.label.localeCompare(b.label));

  const categories: Suggestion[] = [...categoryCounts.entries()]
    .map(([key, shopCount]) => ({
      key,
      label: index.categoryByKey.get(key)?.label ?? key,
      shopCount,
    }))
    .sort((a, b) => b.shopCount - a.shopCount || a.label.localeCompare(b.label));

  return {
    categories,
    ...(hadCorrection ? { corrected: correctedParts.join(" ") } : {}),
    services,
    shops: matches,
  };
}
