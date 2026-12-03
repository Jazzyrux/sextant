import fs from 'node:fs';
import path from 'node:path';

export class FileStore {
  constructor(basePath) {
    this.basePath = basePath;
    this.queues = new Map();
    this.cursors = new Map();
  }

  static async init(basePath) {
    const store = new FileStore(basePath);
    await fs.promises.mkdir(basePath, { recursive: true });
    return store;
  }

  async _loadQueue(name) {
    if (this.queues.has(name)) return this.queues.get(name);
    
    const queuePath = path.join(this.basePath, `${name}.jsonl`);
    const items = [];
    
    try {
      const data = await fs.promises.readFile(queuePath, 'utf8');
      for (const line of data.trim().split('\n')) {
        if (line) items.push(JSON.parse(line));
      }
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    
    this.queues.set(name, items);
    return items;
  }

  async _loadCursor(name) {
    if (this.cursors.has(name)) return this.cursors.get(name);
    
    const cursorPath = path.join(this.basePath, `${name}.cursor`);
    let cursor = 0;
    
    try {
      const data = await fs.promises.readFile(cursorPath, 'utf8');
      cursor = parseInt(data.trim(), 10) || 0;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    
    this.cursors.set(name, cursor);
    return cursor;
  }

  async _saveQueue(name, items) {
    const queuePath = path.join(this.basePath, `${name}.jsonl`);
    const lines = items.map(item => JSON.stringify(item)).join('\n');
    await fs.promises.writeFile(queuePath, lines + (lines ? '\n' : ''));
  }

  async _saveCursor(name, cursor) {
    const cursorPath = path.join(this.basePath, `${name}.cursor`);
    await fs.promises.writeFile(cursorPath, String(cursor));
    this.cursors.set(name, cursor);
  }

  async enqueue(name, item) {
    const items = await this._loadQueue(name);
    items.push(item);
    await this._saveQueue(name, items);
  }

  async dequeue(name) {
    const items = await this._loadQueue(name);
    const cursor = await this._loadCursor(name);
    
    if (cursor >= items.length) return null;
    
    return items[cursor];
  }

  async ack(name) {
    const cursor = await this._loadCursor(name);
    const nextCursor = cursor + 1;
    await this._saveCursor(name, nextCursor);
  }

  async getCursor(name) {
    return this._loadCursor(name);
  }

  async setCursor(name, cursor) {
    await this._saveCursor(name, cursor);
  }

  async close() {
    this.queues.clear();
    this.cursors.clear();
  }
}

export async function createStore(basePath) {
  return FileStore.init(basePath);
}
