'use strict';
// SQLite (sql.js / WebAssembly) tabanlı veritabanı katmanı.
// Native derleme gerektirmez; her yazma işlemi transaction içinde yapılır ve
// dosyaya atomik olarak (geçici dosya + yeniden adlandırma) kaydedilir.
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const { migrations } = require('./schema');

let SQL = null;
// sql.js verilen Buffer'ı kopyalamaz, veritabanı değiştikçe onun içine yazar (Buffer.slice aynı belleği gösterir); hep kopyası verilir
const load = (bytes) => new SQL.Database(new Uint8Array(bytes));

async function loadSql() {
  if (SQL) return SQL;
  const wasmPath = path.join(path.dirname(require.resolve('sql.js')), 'sql-wasm.wasm');
  SQL = await initSqlJs({ wasmBinary: fs.readFileSync(wasmPath) });
  return SQL;
}

class Database {
  constructor(sqlDb, filePath) {
    this.db = sqlDb;
    this.filePath = filePath; // null => yalnızca bellekte (testler)
    this.inTx = false;
    this.saved = null; // dosyaya son yazılan hâl; yazma başarısız olursa buna dönülür
    this.db.run('PRAGMA foreign_keys = ON;');
  }

  // beforeMigrate(fromVersion, bytes): mevcut bir dosyada şema güncellenecekse, değişiklikten önce çağrılır (yedek için).
  static async open(filePath, { beforeMigrate } = {}) {
    const S = await loadSql();
    const bytes = filePath && fs.existsSync(filePath) ? fs.readFileSync(filePath) : null;
    const d = new Database(bytes ? load(bytes) : new S.Database(), filePath || null);
    d.saved = bytes;
    d.beforeMigrate = beforeMigrate || null;
    d.migrate();
    return d;
  }

  static async openBytes(bytes) {
    await loadSql();
    return new Database(load(bytes), null);
  }

  all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  }

  get(sql, params = []) {
    return this.all(sql, params)[0] || null;
  }

  value(sql, params = []) {
    const row = this.get(sql, params);
    if (!row) return null;
    return row[Object.keys(row)[0]];
  }

  run(sql, params = []) {
    this.db.run(sql, params);
    return {
      lastId: this.value('SELECT last_insert_rowid() AS id'),
      changes: this.db.getRowsModified(),
    };
  }

  // Tüm iş kuralları bu fonksiyon içinden çağrılır: ya hepsi kaydedilir ya hiçbiri.
  tx(fn) {
    if (this.inTx) return fn();
    this.db.run('BEGIN IMMEDIATE;');
    this.inTx = true;
    try {
      const result = fn();
      this.db.run('COMMIT;');
      this.inTx = false;
      this.save();
      return result;
    } catch (err) {
      try { this.db.run('ROLLBACK;'); } catch (_) { /* yoksay */ }
      this.inTx = false;
      throw err;
    }
  }

  save() {
    if (!this.filePath) return;
    const data = Buffer.from(this.db.export());
    const tmp = this.filePath + '.tmp';
    try {
      fs.writeFileSync(tmp, data);
      try {
        fs.renameSync(tmp, this.filePath);
      } catch (_) {
        // Bulut klasörlerinde dosya kilitliyse kopyalayarak yaz
        fs.copyFileSync(tmp, this.filePath);
        fs.unlinkSync(tmp);
      }
    } catch (err) {
      this.revert();
      throw Object.assign(err, { unsaved: true });
    }
    this.saved = data;
  }

  // Dosyaya yazılamayan kayıt bellekte de kalmaz: kullanıcıya "kaydedilmedi" denir, yeniden denediğinde kayıt iki kez oluşmasın
  revert() {
    if (!this.saved) return;
    this.db.close();
    this.db = load(this.saved);
    this.db.run('PRAGMA foreign_keys = ON;');
  }

  exportBytes() {
    return Buffer.from(this.db.export());
  }

  integrityOk() {
    return this.value('PRAGMA integrity_check') === 'ok';
  }

  migrate() {
    this.db.run('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    const current = this.value('SELECT COALESCE(MAX(version),0) FROM schema_migrations') || 0;
    const pending = migrations.filter((m) => m.version > current);
    if (!pending.length) return;
    if (current > 0 && this.beforeMigrate) this.beforeMigrate(current, Buffer.from(this.db.export()));
    this.db.run('BEGIN;');
    try {
      for (const m of pending) {
        this.db.exec(m.sql);
        if (m.seed) m.seed(this);
        this.db.run('INSERT INTO schema_migrations(version, applied_at) VALUES (?, datetime(\'now\'))', [m.version]);
      }
      this.db.run('COMMIT;');
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
    this.save();
  }

  close() {
    this.db.close();
  }
}

module.exports = { Database, loadSql };
