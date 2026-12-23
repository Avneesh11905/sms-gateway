const { query } = require('./db');

const mapSmsQueue = (row) => {
  if (!row) return null;
  return {
    _id: row.id,
    userId: row.user_id,
    deviceId:
      row.joined_device_name !== undefined
        ? { _id: row.device_id, deviceName: row.joined_device_name }
        : row.device_id,
    to: row.to,
    message: row.message,
    type: row.type,
    status: row.status,
    idempotencyKey: row.idempotency_key ?? undefined,
    webhookUrl: row.webhook_url,
    retries: row.retries,
    sentAt: row.sent_at,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
};

const smsQueue = {
  create: async ({
    userId,
    deviceId,
    to,
    message,
    type = 'custom',
    idempotencyKey = null,
    webhookUrl = null,
    status = 'pending',
  }) => {
    try {
      const { rows } = await query(
        `INSERT INTO sms_queue (user_id, device_id, "to", message, type, idempotency_key, webhook_url, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [userId, deviceId, to.trim(), message.trim(), type, idempotencyKey, webhookUrl, status]
      );
      return mapSmsQueue(rows[0]);
    } catch (err) {
      if (err.code === '23505') {
        const dupErr = new Error('Duplicate key');
        dupErr.code = 'DUPLICATE_KEY';
        throw dupErr;
      }
      throw err;
    }
  },

  findById: async (id) => {
    const { rows } = await query('SELECT * FROM sms_queue WHERE id = $1 LIMIT 1', [id]);
    return mapSmsQueue(rows[0]);
  },

  findByIdempotencyKey: async (idempotencyKey) => {
    const { rows } = await query(
      'SELECT * FROM sms_queue WHERE idempotency_key = $1 LIMIT 1',
      [idempotencyKey]
    );
    return mapSmsQueue(rows[0]);
  },

  findOneByIdAndDevice: async (id, deviceId) => {
    const { rows } = await query(
      'SELECT * FROM sms_queue WHERE id = $1 AND device_id = $2 LIMIT 1',
      [id, deviceId]
    );
    return mapSmsQueue(rows[0]);
  },

  findOneByIdAndUser: async (id, userId) => {
    const { rows } = await query(
      `SELECT id, "to", status, error, sent_at, created_at
       FROM sms_queue
       WHERE id = $1 AND user_id = $2
       LIMIT 1`,
      [id, userId]
    );
    if (!rows[0]) return null;
    return {
      _id: rows[0].id,
      to: rows[0].to,
      status: rows[0].status,
      error: rows[0].error,
      sentAt: rows[0].sent_at,
      createdAt: rows[0].created_at,
    };
  },

  countPendingByDevice: async (deviceId) => {
    const { rows } = await query(
      `SELECT COUNT(*)::int AS count FROM sms_queue WHERE device_id = $1 AND status = 'pending'`,
      [deviceId]
    );
    return rows[0].count;
  },

  countSentByDeviceForUser: async (userId) => {
    const { rows } = await query(
      `SELECT device_id, COUNT(*)::int AS count
       FROM sms_queue
       WHERE user_id = $1 AND status = 'sent'
       GROUP BY device_id`,
      [userId]
    );
    return rows.map((r) => ({ deviceId: r.device_id, count: r.count }));
  },

  markSent: async (id) => {
    const { rows } = await query(
      `UPDATE sms_queue
       SET status = 'sent', sent_at = NOW(), updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id]
    );
    return mapSmsQueue(rows[0]);
  },

  markFailed: async (id, errorMessage) => {
    const { rows } = await query(
      `UPDATE sms_queue
       SET status = 'failed', error = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [errorMessage, id]
    );
    return mapSmsQueue(rows[0]);
  },

  markFailedIfNotSent: async (id, errorMessage) => {
    await query(
      `UPDATE sms_queue
       SET status = 'failed', error = $1, updated_at = NOW()
       WHERE id = $2 AND status <> 'sent'`,
      [errorMessage, id]
    );
  },

  updateRetryIfNotSent: async (id, { retries, status, error: errorMessage }) => {
    await query(
      `UPDATE sms_queue
       SET retries = $1, status = $2, error = $3, updated_at = NOW()
       WHERE id = $4 AND status <> 'sent'`,
      [retries, status, errorMessage, id]
    );
  },

  incrementFailure: async (id, failureReason) => {
    const { rows } = await query(
      `UPDATE sms_queue
       SET retries = retries + 1,
           status = CASE WHEN retries + 1 >= 24 THEN 'failed' ELSE 'pending' END,
           error = $1,
           updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [failureReason, id]
    );
    return mapSmsQueue(rows[0]);
  },

  findLogsWithCount: async ({ userId, status, deviceId, startDate, endDate, limit, offset }) => {
    const conditions = ['s.user_id = $1'];
    const params = [userId];

    if (status) {
      params.push(status);
      conditions.push(`s.status = $${params.length}`);
    }
    if (deviceId) {
      params.push(deviceId);
      conditions.push(`s.device_id = $${params.length}`);
    }
    if (startDate) {
      params.push(startDate);
      conditions.push(`s.created_at >= $${params.length}`);
    }
    if (endDate) {
      params.push(endDate);
      conditions.push(`s.created_at <= $${params.length}`);
    }

    const whereClause = conditions.join(' AND ');
    const listParams = [...params, limit, offset];

    const [listResult, countResult] = await Promise.all([
      query(
        `SELECT s.*, d.device_name AS joined_device_name
         FROM sms_queue s
         LEFT JOIN devices d ON d.id = s.device_id
         WHERE ${whereClause}
         ORDER BY s.created_at DESC
         LIMIT $${params.length + 1}
         OFFSET $${params.length + 2}`,
        listParams
      ),
      query(`SELECT COUNT(*)::int AS total FROM sms_queue s WHERE ${whereClause}`, params),
    ]);

    return {
      messages: listResult.rows.map(mapSmsQueue),
      total: countResult.rows[0].total,
    };
  },

  getStats: async (userId, startOfDay, sevenDaysAgo) => {
    const [summaryResult, chartResult] = await Promise.all([
      query(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE status = 'sent')::int AS sent_all,
           COUNT(*) FILTER (WHERE status = 'sent' AND sent_at >= $2)::int AS sent_today,
           COUNT(*) FILTER (WHERE status = 'failed' AND created_at >= $2)::int AS failed_today
         FROM sms_queue
         WHERE user_id = $1`,
        [userId, startOfDay]
      ),
      query(
        `SELECT
           TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date_key,
           COUNT(*) FILTER (WHERE status = 'sent')::int AS sent,
           COUNT(*) FILTER (WHERE status = 'failed')::int AS failed
         FROM sms_queue
         WHERE user_id = $1 AND created_at >= $2
         GROUP BY date_key
         ORDER BY date_key ASC`,
        [userId, sevenDaysAgo]
      ),
    ]);

    const s = summaryResult.rows[0];
    return {
      summary: {
        total: s?.total ?? 0,
        sentAll: s?.sent_all ?? 0,
        sentToday: s?.sent_today ?? 0,
        failedToday: s?.failed_today ?? 0,
      },
      chartRows: chartResult.rows.map((r) => ({
        dateKey: r.date_key,
        sent: r.sent,
        failed: r.failed,
      })),
    };
  },
};

module.exports = smsQueue;
