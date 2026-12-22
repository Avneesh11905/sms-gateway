/**
 * Persistence Port Registry (Ports & Adapters pattern)
 *
 * Selects the active database adapter via `DB_DRIVER` (defaults to 'mongodb').
 * Every adapter MUST export:
 *   - db: { connect(), disconnect(), healthCheck() }
 *   - isValidId(value): boolean
 *   - users: { findById, findByEmail, findByApiKey, findByGoogleIdOrEmail,
 *              findByResetToken, findByVerificationToken, create, updateById }
 *   - devices: { create, findById, findOneByIdAndUser, findActiveByUser,
 *                deactivateById, updateFcmToken, updateName, touchLastSeen }
 *   - pairingSessions: { create, findActiveByTokenAndUser, findPendingByToken, markCompleted }
 *   - smsQueue: { create, findById, findByIdempotencyKey, findOneByIdAndDevice,
 *                 findOneByIdAndUser, countPendingByDevice, countSentByDeviceForUser,
 *                 markSent, markFailed, markFailedIfNotSent, updateRetryIfNotSent,
 *                 incrementFailure, findLogsWithCount, getStats }
 *
 * Duplicate-key errors thrown by `smsQueue.create` MUST expose `err.code = 'DUPLICATE_KEY'`.
 *
 * To add PostgreSQL later:
 *   1. Implement `backend/adapters/postgres/index.js` matching the contract above.
 *   2. Register it in `ADAPTERS` below.
 *   3. Set `DB_DRIVER=postgres` and `DATABASE_URL=...` in `.env`.
 */

const ADAPTERS = {
  mongodb: () => require('../adapters/mongodb'),
  // postgres: () => require('../adapters/postgres'),
};

const driver = (process.env.DB_DRIVER || 'mongodb').toLowerCase();
const loadAdapter = ADAPTERS[driver];

if (!loadAdapter) {
  throw new Error(
    `Unsupported DB_DRIVER "${driver}". Supported drivers: ${Object.keys(ADAPTERS).join(', ')}`
  );
}

module.exports = loadAdapter();
