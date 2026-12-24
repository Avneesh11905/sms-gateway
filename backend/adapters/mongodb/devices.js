const DeviceModel = require('../../models/Device');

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

module.exports = devices;
