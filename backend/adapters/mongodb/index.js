const mongoose = require('mongoose');
const connectDB = require('../../config/db');
const UserModel = require('../../models/User');
const DeviceModel = require('../../models/Device');
const PairingSessionModel = require('../../models/PairingSession');
const SmsQueueModel = require('../../models/SmsQueue');

const isValidId = (value) => mongoose.Types.ObjectId.isValid(value);

const db = {
  connect: () => connectDB(),
  disconnect: async () => {
    await mongoose.connection.close();
  },
  healthCheck: async () => (mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'),
};

const users = {
  findById: (id) =>
    UserModel.findById(id).select('-passwordHash').lean(),

  findByEmail: (email, { includePasswordHash = false } = {}) => {
    const query = UserModel.findOne({ email });
    return (includePasswordHash ? query.select('+passwordHash') : query).lean();
  },

  findByApiKey: (apiKey) =>
    UserModel.findOne({ apiKey }).select('-passwordHash').lean(),

  findByGoogleIdOrEmail: (googleId, email) =>
    UserModel.findOne({ $or: [{ googleId }, { email }] }).lean(),

  findByResetToken: (token) =>
    UserModel.findOne({
      passwordResetToken: token,
      passwordResetExpiry: { $gt: new Date() },
    }).lean(),

  findByVerificationToken: (token) =>
    UserModel.findOne({
      emailVerificationToken: token,
      emailVerificationExpiry: { $gt: new Date() },
    }).lean(),

  create: async (fields) => {
    const doc = await UserModel.create(fields);
    return doc.toObject();
  },

  updateById: (id, fields) =>
    UserModel.findByIdAndUpdate(id, fields, { new: true }).lean(),
};

const devices = {
  create: async (fields) => {
    const doc = await DeviceModel.create(fields);
    return doc.toObject();
  },

  findById: (id) =>
    DeviceModel.findById(id).lean(),

  findOneByIdAndUser: (id, userId) =>
    DeviceModel.findOne({ _id: id, userId }).lean(),

  findActiveByUser: (userId) =>
    DeviceModel.find({ userId, isActive: true }).lean(),

  deactivateById: (id) =>
    DeviceModel.findByIdAndUpdate(id, { isActive: false }, { new: true }).lean(),

  updateFcmToken: (id, fcmToken) =>
    DeviceModel.findByIdAndUpdate(id, { fcmToken }, { new: true }).lean(),

  updateName: (id, userId, deviceName) =>
    DeviceModel.findOneAndUpdate({ _id: id, userId }, { deviceName }, { new: true }).lean(),

  touchLastSeen: async (id) => {
    await DeviceModel.findByIdAndUpdate(id, { lastSeenAt: new Date() });
  },
};

const pairingSessions = {
  create: async ({ pairingToken, userId }) => {
    const doc = await PairingSessionModel.create({ pairingToken, userId });
    return doc.toObject();
  },

  findActiveByTokenAndUser: (pairingToken, userId) =>
    PairingSessionModel.findOne({ pairingToken, userId }).lean(),

  findPendingByToken: (pairingToken) =>
    PairingSessionModel.findOne({ pairingToken, status: 'pending' }).lean(),

  markCompleted: (id, deviceId) =>
    PairingSessionModel.findByIdAndUpdate(
      id,
      { status: 'completed', deviceId },
      { new: true }
    ).lean(),
};

const smsQueue = {
  create: async (fields) => {
    try {
      const doc = await SmsQueueModel.create(fields);
      return doc.toObject();
    } catch (err) {
      if (err.code === 11000) {
        const dupErr = new Error('Duplicate key');
        dupErr.code = 'DUPLICATE_KEY';
        throw dupErr;
      }
      throw err;
    }
  },

  findById: (id) =>
    SmsQueueModel.findById(id).lean(),

  findByIdempotencyKey: (idempotencyKey) =>
    SmsQueueModel.findOne({ idempotencyKey }).lean(),

  findOneByIdAndDevice: (id, deviceId) =>
    SmsQueueModel.findOne({ _id: id, deviceId }).lean(),

  findOneByIdAndUser: (id, userId) =>
    SmsQueueModel.findOne({ _id: id, userId })
      .select('_id to status error sentAt createdAt')
      .lean(),

  countPendingByDevice: (deviceId) =>
    SmsQueueModel.countDocuments({ deviceId, status: 'pending' }),

  countSentByDeviceForUser: async (userId) => {
    const rows = await SmsQueueModel.aggregate([
      { $match: { userId, status: 'sent' } },
      { $group: { _id: '$deviceId', count: { $sum: 1 } } },
    ]);
    return rows.map((r) => ({ deviceId: r._id.toString(), count: r.count }));
  },

  markSent: (id) =>
    SmsQueueModel.findByIdAndUpdate(
      id,
      { status: 'sent', sentAt: new Date() },
      { new: true }
    ).lean(),

  markFailed: (id, errorMessage) =>
    SmsQueueModel.findByIdAndUpdate(
      id,
      { status: 'failed', error: errorMessage },
      { new: true }
    ).lean(),

  markFailedIfNotSent: async (id, errorMessage) => {
    await SmsQueueModel.findOneAndUpdate(
      { _id: id, status: { $ne: 'sent' } },
      { status: 'failed', error: errorMessage }
    );
  },

  updateRetryIfNotSent: async (id, { retries, status, error: errorMessage }) => {
    await SmsQueueModel.findOneAndUpdate(
      { _id: id, status: { $ne: 'sent' } },
      { retries, status, error: errorMessage }
    );
  },

  incrementFailure: async (id, failureReason) => {
    const doc = await SmsQueueModel.findById(id);
    if (!doc) return null;
    doc.retries += 1;
    doc.status = doc.retries >= 24 ? 'failed' : 'pending';
    doc.error = failureReason;
    await doc.save();
    return doc.toObject();
  },

  findLogsWithCount: async ({ userId, status, deviceId, startDate, endDate, limit, offset }) => {
    const filter = { userId };
    if (status) filter.status = status;
    if (deviceId) filter.deviceId = deviceId;
    if (startDate) filter.createdAt = { ...filter.createdAt, $gte: startDate };
    if (endDate) filter.createdAt = { ...filter.createdAt, $lte: endDate };

    const [messages, total] = await Promise.all([
      SmsQueueModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(offset)
        .limit(limit)
        .populate('deviceId', 'deviceName')
        .lean(),
      SmsQueueModel.countDocuments(filter),
    ]);

    return { messages, total };
  },

  getStats: async (userId, startOfDay, sevenDaysAgo) => {
    const [result] = await SmsQueueModel.aggregate([
      { $match: { userId } },
      {
        $facet: {
          total: [{ $count: 'n' }],
          sentAll: [{ $match: { status: 'sent' } }, { $count: 'n' }],
          sentToday: [
            { $match: { status: 'sent', sentAt: { $gte: startOfDay } } },
            { $count: 'n' },
          ],
          failedToday: [
            { $match: { status: 'failed', createdAt: { $gte: startOfDay } } },
            { $count: 'n' },
          ],
          chart: [
            { $match: { createdAt: { $gte: sevenDaysAgo } } },
            {
              $group: {
                _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
                sent: { $sum: { $cond: [{ $eq: ['$status', 'sent'] }, 1, 0] } },
                failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
              },
            },
            { $sort: { _id: 1 } },
          ],
        },
      },
    ]);

    return {
      summary: {
        total: result.total[0]?.n ?? 0,
        sentAll: result.sentAll[0]?.n ?? 0,
        sentToday: result.sentToday[0]?.n ?? 0,
        failedToday: result.failedToday[0]?.n ?? 0,
      },
      chartRows: result.chart.map((d) => ({
        dateKey: d._id,
        sent: d.sent,
        failed: d.failed,
      })),
    };
  },
};

module.exports = {
  db,
  isValidId,
  users,
  devices,
  pairingSessions,
  smsQueue,
};
