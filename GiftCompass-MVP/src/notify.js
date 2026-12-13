'use strict';
/** In-app notifications (bell icon in the header). Each belongs to exactly one user. */
const db = require('./db');

db.registerMigrations('notify', [
  `CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT, link TEXT, data_json TEXT, read_at TEXT, created_at TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id)`
]);
function add(userId, { type, title, body, link, data }) {
  const id = db.newId();
  db.run('INSERT INTO notifications VALUES (?,?,?,?,?,?,?,NULL,?)', [id, userId, type, String(title).slice(0, 200), body ? String(body).slice(0, 1000) : null, link || null, data ? JSON.stringify(data) : null, db.now()]);
  return id;
}
function list(userId, limit = 50) {
  return db.all(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ${Number(limit) || 50}`, [userId])
    .map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, data: n.data_json ? JSON.parse(n.data_json) : null, read: !!n.read_at, createdAt: n.created_at }));
}
const unread = (userId) => db.one('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', [userId]).n;
function markRead(userId, id) { if (id) db.run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND id = ? AND read_at IS NULL', [db.now(), userId, id]); else db.run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', [db.now(), userId]); }
function removeWhere(type, dataKey, value) { for (const n of db.all('SELECT id, data_json FROM notifications WHERE type = ?', [type])) { try { if (JSON.parse(n.data_json || '{}')[dataKey] === value) db.run('DELETE FROM notifications WHERE id = ?', [n.id]); } catch { /* ignore */ } } }
db.onUserDelete((id) => db.run('DELETE FROM notifications WHERE user_id = ?', [id]));
module.exports = { add, list, unread, markRead, removeWhere };
