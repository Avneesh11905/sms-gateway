const { query } = require('./db');

const mapDevice = (row) => {
  if (!row) return null;
  return {
    _id: row.id,
    userId: row.user_id,
    fcmToken: row.fcm_token,
    deviceName: row.device_name,
    deviceSecretHash: row.device_secret_hash,
    isActive: row.is_active,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
  };
};

const devices = {
  create: async ({ userId, fcmToken, deviceName = 'Unnamed Device', deviceSecretHash }) => {
    const { rows } = await query(
      `INSERT INTO devices (user_id, fcm_token, device_name, device_secret_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [userId, fcmToken, deviceName.trim(), deviceSecretHash]
    );
    return mapDevice(rows[0]);
  },

  findById: async (id) => {
    const { rows } = await query('SELECT * FROM devices WHERE id = $1 LIMIT 1', [id]);
    return mapDevice(rows[0]);
  },

  findOneByIdAndUser: async (id, userId) => {
    const { rows } = await query(
      'SELECT * FROM devices WHERE id = $1 AND user_id = $2 LIMIT 1',
      [id, userId]
    );
    return mapDevice(rows[0]);
  },

  findActiveByUser: async (userId) => {
    const { rows } = await query(
      'SELECT * FROM devices WHERE user_id = $1 AND is_active = TRUE',
      [userId]
    );
    return rows.map(mapDevice);
  },

  deactivateById: async (id) => {
    const { rows } = await query(
      'UPDATE devices SET is_active = FALSE WHERE id = $1 RETURNING *',
      [id]
    );
    return mapDevice(rows[0]);
  },

  updateFcmToken: async (id, fcmToken) => {
    const { rows } = await query(
      'UPDATE devices SET fcm_token = $1 WHERE id = $2 RETURNING *',
      [fcmToken, id]
    );
    return mapDevice(rows[0]);
  },

  updateName: async (id, userId, deviceName) => {
    const { rows } = await query(
      'UPDATE devices SET device_name = $1 WHERE id = $2 AND user_id = $3 RETURNING *',
      [deviceName, id, userId]
    );
    return mapDevice(rows[0]);
  },

  touchLastSeen: async (id) => {
    await query('UPDATE devices SET last_seen_at = NOW() WHERE id = $1', [id]);
  },
};

module.exports = devices;
