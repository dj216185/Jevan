/**
 * Bounded caches. Map preserves insertion order, so re-inserting on read gives
 * us LRU recency for free without a linked list.
 */

export class LRU<K, V> {
  private readonly map = new Map<K, V>();

  constructor(private readonly max: number) {}

  get(key: K): V | undefined {
    if (this.max <= 0) return undefined;
    const value = this.map.get(key);
    if (value === undefined) return undefined;
    // Re-insert to move to the most-recent end.
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  set(key: K, value: V): void {
    if (this.max <= 0) return;
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.max) {
      // Iterator's first entry is the least-recently used.
      const oldest = this.map.keys().next();
      if (oldest.done === true) break;
      this.map.delete(oldest.value);
    }
  }

  has(key: K): boolean {
    return this.max > 0 && this.map.has(key);
  }

  delete(key: K): boolean {
    return this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }

  values(): IterableIterator<V> {
    return this.map.values();
  }
}

interface Stamped<V> {
  value: V;
  expires: number;
}

/** LRU with a wall-clock TTL. Expired entries are treated as absent and pruned lazily. */
export class TTLCache<K, V> {
  private readonly lru: LRU<K, Stamped<V>>;

  constructor(max: number, private readonly ttlMs: number) {
    this.lru = new LRU<K, Stamped<V>>(max);
  }

  get(key: K): V | undefined {
    const hit = this.lru.get(key);
    if (hit === undefined) return undefined;
    if (hit.expires <= Date.now()) {
      this.lru.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: K, value: V): void {
    this.lru.set(key, { value, expires: Date.now() + this.ttlMs });
  }

  has(key: K): boolean {
    return this.get(key) !== undefined;
  }

  delete(key: K): boolean {
    return this.lru.delete(key);
  }

  clear(): void {
    this.lru.clear();
  }

  get size(): number {
    return this.lru.size;
  }
}
