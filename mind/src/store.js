// gork-mind store — one data layout, three backends.
//
// Layout (identical across backends, so a brain can migrate hosts by copying):
//   state.json          — { version, tasks, memory:{coreFacts,goals,stats}, meta }
//   manifest.json       — { chunks:[{file,count}], totalEvents, nextChunk }
//   journal-00001.json  — { chunkId, events:[...] }   (append-only subconscious)
//
// Backends:
//   FILE  — GORK_HOME dir (default: <cwd>/data) — Termux / VPS / local
//   BLOB  — Vercel Blob (BLOB_READ_WRITE_TOKEN) — serverless, no disk
//   MEM   — in-memory fallback (honest, marked non-persistent in /health)
//
// Keys are namespaced "gork-mind/<name>" in blob mode; plain filenames on disk.

const CHUNK_SIZE = 200; // events per journal chunk before rolling over

function resolveBackend() {
  if (process.env.GORK_STORE === "file") return "file";
  if (process.env.GORK_STORE === "blob") return process.env.BLOB_READ_WRITE_TOKEN ? "blob" : "mem";
  if (process.env.BLOB_READ_WRITE_TOKEN) return "blob"; // default: cloud-ish if token present
  return "file";
}

// ------------------------------------------------------------------ FILE ---
class FileStore {
  constructor(dir) {
    this.dir = dir;
    this.ready = Promise.resolve();
  }
  _path(key) {
    return `${this.dir}/${key}`;
  }
  async init() {
    const fs = await import("node:fs/promises");
    await fs.mkdir(this.dir, { recursive: true });
    this._fs = fs;
  }
  async readJSON(key) {
    try {
      const txt = await this._fs.readFile(this._path(key), "utf8");
      return JSON.parse(txt);
    } catch (e) {
      if (e && e.code === "ENOENT") return null;
      throw e;
    }
  }
  async writeJSON(key, obj) {
    const p = this._path(key);
    const tmp = `${p}.tmp`;
    await this._fs.writeFile(tmp, JSON.stringify(obj), "utf8");
    await this._fs.rename(tmp, p); // atomic-ish on local fs
  }
}

// ------------------------------------------------------------------ BLOB ---
class BlobStore {
  constructor(token) {
    this.token = token;
    this._mod = null;
    this._urlCache = new Map(); // key -> url
    this.ready = null;
  }
  async init() {
    this._mod = await import("@vercel/blob");
    const blobs = await this._mod.list({ prefix: "gork-mind/", token: this.token });
    for (const b of blobs.blobs || []) {
      this._urlCache.set(b.pathname, b.url);
    }
  }
  async _urlFor(key) {
    const path = `gork-mind/${key}`;
    let url = this._urlCache.get(path);
    if (!url) {
      const res = await this._mod.list({ prefix: path, token: this.token });
      const hit = (res.blobs || []).find((b) => b.pathname === path);
      if (hit) {
        url = hit.url;
        this._urlCache.set(path, url);
      }
    }
    return url;
  }
  async readJSON(key) {
    const url = await this._urlFor(key);
    if (!url) return null;
    const res = await fetch(url);
    if (!res.ok) return null;
    return JSON.parse(await res.text());
  }
  async writeJSON(key, obj) {
    const path = `gork-mind/${key}`;
    const res = await this._mod.put(path, JSON.stringify(obj), {
      access: "public",
      addRandomSuffix: false,
      token: this.token,
    });
    if (res && res.url) this._urlCache.set(res.pathname || path, res.url);
    return res;
  }
}

// ------------------------------------------------------------------- MEM ---
class MemStore {
  constructor() {
    this.data = new Map();
    this.ready = Promise.resolve();
  }
  async init() {}
  async readJSON(key) {
    return this.data.get(key) ?? null;
  }
  async writeJSON(key, obj) {
    this.data.set(key, structuredClone(obj));
  }
}

// ---------------------------------------------------------------- create ---
export async function createStore() {
  const backend = resolveBackend();
  let store;
  if (backend === "blob") {
    store = new BlobStore(process.env.BLOB_READ_WRITE_TOKEN);
  } else if (backend === "file") {
    const dir = process.env.GORK_HOME || `${process.cwd()}/data`;
    store = new FileStore(dir);
  } else {
    store = new MemStore();
  }
  await store.init();

  // ---- journal manifest + state bootstrapping ----
  let manifest = await store.readJSON("manifest.json");
  if (!manifest) {
    manifest = { chunks: [], totalEvents: 0, nextChunk: 1, createdAt: Date.now() };
    await store.writeJSON("manifest.json", manifest);
  }
  let state = await store.readJSON("state.json");
  if (!state) {
    state = {
      version: 1,
      createdAt: Date.now(),
      meta: {},
      tasks: [],
      memory: { coreFacts: [], goals: [], stats: { events: 0 } },
    };
    await store.writeJSON("state.json", state);
  }
  return { store, backend, manifest, state, CHUNK_SIZE };
}

export { CHUNK_SIZE, resolveBackend };
