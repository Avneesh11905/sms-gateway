const mongoose = require('mongoose');

const connectDB = async () => {
  try {
    const uri = process.env.DATABASE_URL;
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
};

module.exports = connectDB;
