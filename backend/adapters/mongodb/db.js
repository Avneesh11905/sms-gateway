const mongoose = require('mongoose');

const isValidId = (value) => mongoose.Types.ObjectId.isValid(value);

const db = {
  connect: async () => {
    try {
      const uri = process.env.DATABASE_URL || process.env.MONGO_URI;
      if (!uri) {
        throw new Error('DATABASE_URL (or MONGO_URI) environment variable is required when DB_DRIVER=mongodb');
      }

      const conn = await mongoose.connect(uri);
      console.log(`[MongoDB] ✓ Connected: ${conn.connection.host}`);

      mongoose.connection.on('error', (err) => {
        console.error('[MongoDB] Connection error:', err.message);
      });

      mongoose.connection.on('disconnected', () => {
        console.warn('[MongoDB] Disconnected — Mongoose will attempt to reconnect...');
      });

      mongoose.connection.on('reconnected', () => {
        console.log('[MongoDB] Reconnected successfully.');
      });
    } catch (err) {
      console.error('[MongoDB] ✗ Initial connection failed:', err.message);
      process.exit(1);
    }
  },

  disconnect: async () => {
    await mongoose.connection.close();
  },

  healthCheck: async () => (mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'),
};

module.exports = { db, isValidId };
