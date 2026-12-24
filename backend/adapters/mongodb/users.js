const UserModel = require('../../models/User');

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

module.exports = users;
