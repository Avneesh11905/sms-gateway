const { query } = require('./db');

const mapPairingSession = (row) => {
  if (!row) return null;
  return {
    _id: row.id,
    pairingToken: row.pairing_token,
    userId: row.user_id,
    status: row.status,
    deviceId: row.device_id,
    createdAt: row.created_at,
  };
};

// 10-minute TTL enforced in queries to match MongoDB's expires: 600 index
const pairingSessions = {
  create: async ({ pairingToken, userId }) => {
    const { rows } = await query(
      `INSERT INTO pairing_sessions (pairing_token, user_id)
       VALUES ($1, $2)
       RETURNING *`,
      [pairingToken, userId]
    );
    return mapPairingSession(rows[0]);
  },

  findActiveByTokenAndUser: async (pairingToken, userId) => {
    const { rows } = await query(
      `SELECT * FROM pairing_sessions
       WHERE pairing_token = $1
         AND user_id = $2
         AND created_at > NOW() - INTERVAL '10 minutes'
       LIMIT 1`,
      [pairingToken, userId]
    );
    return mapPairingSession(rows[0]);
  },

  findPendingByToken: async (pairingToken) => {
    const { rows } = await query(
      `SELECT * FROM pairing_sessions
       WHERE pairing_token = $1
         AND status = 'pending'
         AND created_at > NOW() - INTERVAL '10 minutes'
       LIMIT 1`,
      [pairingToken]
    );
    return mapPairingSession(rows[0]);
  },

  markCompleted: async (id, deviceId) => {
    const { rows } = await query(
      `UPDATE pairing_sessions
       SET status = 'completed', device_id = $1
       WHERE id = $2
       RETURNING *`,
      [deviceId, id]
    );
    return mapPairingSession(rows[0]);
  },
};

module.exports = pairingSessions;
