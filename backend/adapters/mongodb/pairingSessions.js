const PairingSessionModel = require('../../models/PairingSession');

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

module.exports = pairingSessions;
