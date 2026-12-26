import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

let localMode = false;
const collections = new Map();
let persistPath = null;

export function enableLocalDb(filePath = null) {
  localMode = true;
  persistPath = filePath;
  if (persistPath && fs.existsSync(persistPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(persistPath, 'utf8'));
      for (const [name, rows] of Object.entries(raw)) {
        collections.set(name, rows);
      }
    } catch {
      // Ignore corrupt local snapshot
    }
  }
}

export function clearLocalDb() {
  collections.clear();
  localMode = false;
  persistPath = null;
}

export function isLocalDbEnabled() {
  return localMode;
}

function flushPersist() {
  if (!persistPath) return;
  try {
    fs.mkdirSync(path.dirname(persistPath), { recursive: true });
    const obj = {};
    for (const [k, v] of collections.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(persistPath, JSON.stringify(obj), 'utf8');
  } catch {
    // Best-effort local persistence
  }
}

function getCollection(name) {
  if (!collections.has(name)) {
    collections.set(name, []);
  }
  return collections.get(name);
}

function matchesQuery(doc, query = {}) {
  for (const [key, cond] of Object.entries(query)) {
    const val = key === '_id' ? String(doc._id) : doc[key];
    if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
      if ('$gt' in cond && !(val > cond.$gt)) return false;
      if ('$lt' in cond && !(val < cond.$lt)) return false;
      if ('$gte' in cond && !(val >= cond.$gte)) return false;
      if ('$lte' in cond && !(val <= cond.$lte)) return false;
      if ('$in' in cond && !cond.$in.map(String).includes(String(val))) return false;
    } else {
      if (String(val) !== String(cond)) return false;
    }
  }
  return true;
}

function cloneDoc(doc) {
  return structuredClone(doc);
}

class LocalQuery {
  constructor(rows) {
    this._rows = rows;
    this._sort = null;
    this._limit = null;
    this._select = null;
  }

  sort(spec) {
    this._sort = spec;
    return this;
  }

  limit(n) {
    this._limit = n;
    return this;
  }

  select(fields) {
    this._select = fields;
    return this;
  }

  lean() {
    return this._exec(true);
  }

  then(resolve, reject) {
    return this._exec(false).then(resolve, reject);
  }

  async _exec(isLean) {
    let out = this._rows.map(cloneDoc);
    if (this._sort) {
      const entries = Object.entries(this._sort);
      out.sort((a, b) => {
        for (const [k, dir] of entries) {
          if (a[k] === b[k]) continue;
          return (a[k] > b[k] ? 1 : -1) * dir;
        }
        return 0;
      });
    }
    if (typeof this._limit === 'number') {
      out = out.slice(0, this._limit);
    }
    if (this._select === '_id') {
      out = out.map((d) => ({ _id: d._id }));
      return out;
    }
    return isLean ? out : out.map(this._wrap);
  }
}

export function wrapWithLocalFallback(mongooseModel, { name, uniqueKeys = [], defaults = {}, methods = {} }) {
  const wrapInstance = (raw) => {
    const store = getCollection(name);
    const doc = cloneDoc(raw);
    Object.assign(doc, {
      toObject() {
        const clean = { ...this };
        for (const fn of ['toObject', 'save', ...Object.keys(methods)]) {
          delete clean[fn];
        }
        return cloneDoc(clean);
      },
      async save() {
        const idx = store.findIndex((r) => String(r._id) === String(this._id));
        const clean = this.toObject();
        clean.updatedAt = new Date().toISOString();
        if (idx >= 0) store[idx] = clean;
        else store.push(clean);
        flushPersist();
        return this;
      },
    });
    for (const [mName, mFn] of Object.entries(methods)) {
      doc[mName] = mFn.bind(doc);
    }
    return doc;
  };

  return {
    find(query = {}) {
      if (!isLocalDbEnabled()) return mongooseModel.find(query);
      const rows = getCollection(name).filter((d) => matchesQuery(d, query));
      const q = new LocalQuery(rows);
      q._wrap = wrapInstance;
      return q;
    },

    findOne(query = {}) {
      if (!isLocalDbEnabled()) return mongooseModel.findOne(query);
      const found = getCollection(name).find((d) => matchesQuery(d, query));
      const wrapped = found ? wrapInstance(found) : null;
      return {
        lean: async () => (wrapped ? wrapped.toObject() : null),
        then: (resolve, reject) => Promise.resolve(wrapped).then(resolve, reject),
      };
    },

    findById(id) {
      if (!isLocalDbEnabled()) return mongooseModel.findById(id);
      return this.findOne({ _id: String(id) });
    },

    async create(payload) {
      if (!isLocalDbEnabled()) return mongooseModel.create(payload);
      const store = getCollection(name);
      const now = new Date().toISOString();
      const doc = {
        ...cloneDoc(defaults),
        ...cloneDoc(payload),
        _id: crypto.randomBytes(12).toString('hex'),
        createdAt: payload.createdAt || now,
        updatedAt: now,
      };
      for (const keys of uniqueKeys) {
        const dup = store.find((existing) => keys.every((k) => String(existing[k]) === String(doc[k])));
        if (dup) {
          const err = new Error('Duplicate key error');
          err.code = 11000;
          throw err;
        }
      }
      store.push(doc);
      flushPersist();
      return wrapInstance(doc);
    },

    async updateOne(query, update) {
      if (!isLocalDbEnabled()) return mongooseModel.updateOne(query, update);
      const store = getCollection(name);
      const idx = store.findIndex((d) => matchesQuery(d, query));
      if (idx >= 0 && update?.$set) {
        Object.assign(store[idx], cloneDoc(update.$set));
        flushPersist();
      }
      return { modifiedCount: idx >= 0 ? 1 : 0 };
    },

    async deleteMany(query = {}) {
      if (!isLocalDbEnabled()) return mongooseModel.deleteMany(query);
      const store = getCollection(name);
      const kept = store.filter((d) => !matchesQuery(d, query));
      const deletedCount = store.length - kept.length;
      collections.set(name, kept);
      flushPersist();
      return { deletedCount };
    },

    async countDocuments(query = {}) {
      if (!isLocalDbEnabled()) return mongooseModel.countDocuments(query);
      return getCollection(name).filter((d) => matchesQuery(d, query)).length;
    },

    async aggregate(pipeline) {
      if (!isLocalDbEnabled()) return mongooseModel.aggregate(pipeline);
      // Supports match -> group -> sort -> limit for leaderboard
      let rows = getCollection(name).map(cloneDoc);
      for (const stage of pipeline) {
        if (stage.$match) {
          rows = rows.filter((d) => matchesQuery(d, stage.$match));
        } else if (stage.$group) {
          const groups = new Map();
          const idField = stage.$group._id.slice(1);
          for (const row of rows) {
            const key = String(row[idField]);
            if (!groups.has(key)) {
              groups.set(key, {
                _id: key,
                name: row.userName,
                points: 0,
                totalPredictions: 0,
                settledPredictions: 0,
                exactHits: 0,
                adjacentHits: 0,
              });
            }
            const g = groups.get(key);
            g.name = row.userName;
            g.points += row.pointsAwarded || 0;
            g.totalPredictions += 1;
            if (row.status === 'settled') g.settledPredictions += 1;
            if (row.pointsAwarded === 10) g.exactHits += 1;
            if (row.pointsAwarded === 3) g.adjacentHits += 1;
          }
          rows = Array.from(groups.values());
        } else if (stage.$sort) {
          const entries = Object.entries(stage.$sort);
          rows.sort((a, b) => {
            for (const [k, dir] of entries) {
              if (a[k] === b[k]) continue;
              return (a[k] > b[k] ? 1 : -1) * dir;
            }
            return 0;
          });
        } else if (stage.$limit) {
          rows = rows.slice(0, stage.$limit);
        }
      }
      return rows;
    },
  };
}
