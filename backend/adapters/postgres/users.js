const { query } = require('./db');

const mapUser = (row, { includePasswordHash = false } = {}) => {
  if (!row) return null;
  const user = {
    _id: row.id,
    email: row.email,
    googleId: row.google_id ?? undefined,
    apiKey: row.api_key,
    isSuspended: row.is_suspended,
    isVerified: row.is_verified,
    emailVerificationToken: row.email_verification_token,
    emailVerificationExpiry: row.email_verification_expiry,
    emailVerificationCount: row.email_verification_count,
    emailVerificationDate: row.email_verification_date,
    passwordResetToken: row.password_reset_token,
    passwordResetExpiry: row.password_reset_expiry,
    passwordResetCount: row.password_reset_count,
    passwordResetDate: row.password_reset_date,
    emailDailyLimit: row.email_daily_limit,
    dailySmsLimit: row.daily_sms_limit,
    minuteSmsLimit: row.minute_sms_limit,
    hourlyPhoneLimit: row.hourly_phone_limit,
    createdAt: row.created_at,
  };
  if (includePasswordHash) {
    user.passwordHash = row.password_hash;
  }
  return user;
};

const USER_COLUMN_MAP = {
  email: 'email',
  passwordHash: 'password_hash',
  googleId: 'google_id',
  apiKey: 'api_key',
  isSuspended: 'is_suspended',
  isVerified: 'is_verified',
  emailVerificationToken: 'email_verification_token',
  emailVerificationExpiry: 'email_verification_expiry',
  emailVerificationCount: 'email_verification_count',
  emailVerificationDate: 'email_verification_date',
  passwordResetToken: 'password_reset_token',
  passwordResetExpiry: 'password_reset_expiry',
  passwordResetCount: 'password_reset_count',
  passwordResetDate: 'password_reset_date',
  emailDailyLimit: 'email_daily_limit',
  dailySmsLimit: 'daily_sms_limit',
  minuteSmsLimit: 'minute_sms_limit',
  hourlyPhoneLimit: 'hourly_phone_limit',
};

const users = {
  findById: async (id) => {
    const { rows } = await query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
    return mapUser(rows[0]);
  },

  findByEmail: async (email, { includePasswordHash = false } = {}) => {
    const { rows } = await query('SELECT * FROM users WHERE email = $1 LIMIT 1', [
      email.toLowerCase().trim(),
    ]);
    return mapUser(rows[0], { includePasswordHash });
  },

  findByApiKey: async (apiKey) => {
    const { rows } = await query('SELECT * FROM users WHERE api_key = $1 LIMIT 1', [apiKey]);
    return mapUser(rows[0]);
  },

  findByGoogleIdOrEmail: async (googleId, email) => {
    const { rows } = await query(
      'SELECT * FROM users WHERE google_id = $1 OR email = $2 LIMIT 1',
      [googleId, email.toLowerCase().trim()]
    );
    return mapUser(rows[0], { includePasswordHash: true });
  },

  findByResetToken: async (token) => {
    const { rows } = await query(
      'SELECT * FROM users WHERE password_reset_token = $1 AND password_reset_expiry > NOW() LIMIT 1',
      [token]
    );
    return mapUser(rows[0], { includePasswordHash: true });
  },

  findByVerificationToken: async (token) => {
    const { rows } = await query(
      'SELECT * FROM users WHERE email_verification_token = $1 AND email_verification_expiry > NOW() LIMIT 1',
      [token]
    );
    return mapUser(rows[0], { includePasswordHash: true });
  },

  create: async (fields) => {
    const columns = [];
    const values = [];
    const placeholders = [];

    for (const [key, value] of Object.entries(fields)) {
      const col = USER_COLUMN_MAP[key];
      if (!col || value === undefined) continue;
      columns.push(col);
      values.push(key === 'email' && typeof value === 'string' ? value.toLowerCase().trim() : value);
      placeholders.push(`$${values.length}`);
    }

    const { rows } = await query(
      `INSERT INTO users (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`,
      values
    );
    return mapUser(rows[0], { includePasswordHash: true });
  },

  updateById: async (id, fields) => {
    const sets = [];
    const values = [];

    for (const [key, value] of Object.entries(fields)) {
      const col = USER_COLUMN_MAP[key];
      if (!col || value === undefined) continue;
      values.push(key === 'email' && typeof value === 'string' ? value.toLowerCase().trim() : value);
      sets.push(`${col} = $${values.length}`);
    }

    if (sets.length === 0) {
      return users.findById(id);
    }

    values.push(id);
    const { rows } = await query(
      `UPDATE users SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`,
      values
    );
    return mapUser(rows[0], { includePasswordHash: true });
  },
};

module.exports = users;
