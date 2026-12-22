const Joi = require('joi');

const { devices, smsQueue, isValidId } = require('../ports');
const { success, error } = require('../utils/apiResponse');

const getQueue = () => {
  try {
    const { getSmsQueue } = require('../queue/sms.queue');
    return getSmsQueue();
  } catch {
    return null;
  }
};

const queueSchema = Joi.object({
  to: Joi.string()
    .pattern(/^\+[1-9]\d{6,14}$/)
    .required()
    .messages({
      'string.pattern.base': 'Phone number must be in E.164 format (e.g. +91XXXXXXXXXX)',
      'any.required': '"to" phone number is required',
    }),
  message: Joi.string().min(1).max(1600).required().messages({
    'string.min': 'Message cannot be empty',
    'string.max': 'Message too long (max 1600 characters)',
    'any.required': '"message" is required',
  }),
  deviceId: Joi.string().required().messages({
    'any.required': '"deviceId" is required',
  }),
  type: Joi.string()
    .valid('otp', 'welcome', 'forgot-password', 'custom')
    .default('custom'),
  idempotencyKey: Joi.string().max(255).optional(),
  webhookUrl: Joi.string().uri().max(500).optional(),
});

const queue = async (req, res) => {
  const { error: validationError, value } = queueSchema.validate(req.body, { abortEarly: true });
  if (validationError) {
    return error(res, validationError.details[0].message, 400);
  }

  const { to, message, deviceId, type, idempotencyKey, webhookUrl } = value;

  if (!isValidId(deviceId)) {
    return error(res, 'Invalid deviceId format', 400);
  }

  const device = await devices.findOneByIdAndUser(deviceId, req.user._id);
  if (!device) {
    return error(res, 'Device not found or does not belong to your account', 404);
  }

  if (!device.isActive) {
    return error(res, 'Device is deactivated. Please register a new device.', 400);
  }

  if (idempotencyKey) {
    const existing = await smsQueue.findByIdempotencyKey(idempotencyKey);
    if (existing) {
      console.log(`[SMS] Idempotency hit: ${idempotencyKey}`);
      return success(res, {
        messageId: existing._id,
        status: existing.status,
        idempotent: true,
        message: 'Duplicate request. Returning existing message record.',
      });
    }
  }

  let smsRecord;
  try {
    smsRecord = await smsQueue.create({
      userId: req.user._id,
      deviceId: device._id,
      to,
      message,
      type,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      webhookUrl: webhookUrl || null,
      status: 'pending',
    });
  } catch (dbErr) {
    if (dbErr.code === 'DUPLICATE_KEY' && idempotencyKey) {
      const existing = await smsQueue.findByIdempotencyKey(idempotencyKey);
      return success(res, { messageId: existing._id, status: existing.status, idempotent: true });
    }
    throw dbErr;
  }

  const pendingCount = await smsQueue.countPendingByDevice(device._id);

  const bullQueue = getQueue();
  if (bullQueue) {
    try {
      const addJobPromise = bullQueue.add('send-sms', {
        smsId: smsRecord._id.toString(),
        deviceId: device._id.toString(),
        fcmToken: device.fcmToken,
        userId: req.user._id.toString(),
        pendingCount,
        to,
        message,
      }, {
        attempts: 5,
        backoff: { type: 'fixed', delay: 5000 },
        removeOnComplete: true,
        removeOnFail: true,
      });

      let timeoutId;
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('Redis connection timeout')), 3000);
      });

      await Promise.race([addJobPromise, timeoutPromise]);
      clearTimeout(timeoutId);
    } catch (err) {
      console.error('[SMS] Failed to queue job (Redis down?):', err.message);
      await smsQueue.markFailed(smsRecord._id, 'Queue error: System temporarily unavailable');
      return error(res, 'System temporarily unavailable. Please try again later.', 503);
    }
  } else {
    console.log('[SMS] BullMQ not initialized — Queueing failed.');
  }

  console.log(`[SMS] Queued: ${to} via device ${device.deviceName} (${smsRecord._id})`);

  return success(res, { messageId: smsRecord._id, status: 'pending' }, 201);
};

const webhookCallback = async (req, res) => {
  const { jobId } = req.params;
  const { status, error: failureReason, smsId } = req.body;

  if (!jobId || !smsId) {
    return error(res, 'Missing jobId or smsId', 400);
  }
  if (!isValidId(smsId)) {
    return error(res, 'Invalid smsId format', 400);
  }

  let sms = await smsQueue.findOneByIdAndDevice(smsId, req.device._id);
  if (!sms) {
    return error(res, 'Message not found or does not belong to this device', 404);
  }

  if (status === 'sent') {
    sms = await smsQueue.markSent(smsId);
  } else {
    sms = await smsQueue.incrementFailure(smsId, failureReason || 'Unknown Android error');
  }

  if (sms.webhookUrl) {
    const axios = require('axios');
    axios.post(sms.webhookUrl, {
      messageId: sms._id,
      to: sms.to,
      status: sms.status,
      error: sms.error,
      sentAt: sms.sentAt,
      type: sms.type,
      idempotencyKey: sms.idempotencyKey
    }, { timeout: 10000 }).catch(err => {
      console.error(`[Webhook] Failed to send outbound webhook to ${sms.webhookUrl}:`, err.message);
    });
  }

  await devices.touchLastSeen(req.device._id);

  const { getRedisClient } = require('../config/redis');
  const publisher = getRedisClient();

  if (status === 'sent') {
    publisher.publish(`webhook:${jobId}`, 'SUCCESS');
  } else {
    publisher.publish(`webhook:${jobId}`, `FAILED: ${failureReason || 'Unknown error'}`);
  }

  return success(res, { message: 'Webhook processed successfully' });
};

const getLogs = async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
  const offset = (page - 1) * limit;

  const status = req.query.status && ['pending', 'processing', 'sent', 'failed'].includes(req.query.status)
    ? req.query.status
    : undefined;
  const deviceId = req.query.deviceId && isValidId(req.query.deviceId)
    ? req.query.deviceId
    : undefined;
  const startDate = req.query.startDate ? new Date(req.query.startDate) : undefined;
  const endDate = req.query.endDate ? new Date(req.query.endDate) : undefined;

  const { messages, total } = await smsQueue.findLogsWithCount({
    userId: req.user._id,
    status,
    deviceId,
    startDate,
    endDate,
    limit,
    offset,
  });

  return success(res, {
    messages,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  });
};

const getStats = async (req, res) => {
  const userId = req.user._id;
  const now = new Date();
  const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const sevenDaysAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6));

  const { summary, chartRows } = await smsQueue.getStats(userId, startOfDay, sevenDaysAgo);

  const total = summary.total ?? 0;
  const sentAll = summary.sentAll ?? 0;
  const sentToday = summary.sentToday ?? 0;
  const failedToday = summary.failedToday ?? 0;
  const successRate = total > 0 ? Math.round((sentAll / total) * 100) : 0;

  const chartMap = {};
  chartRows.forEach((d) => {
    chartMap[d.dateKey] = { sent: d.sent, failed: d.failed };
  });

  const chart = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(Date.UTC(sevenDaysAgo.getUTCFullYear(), sevenDaysAgo.getUTCMonth(), sevenDaysAgo.getUTCDate() + i));
    const dateKey = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    return {
      date: dateKey,
      day: label,
      sent: chartMap[dateKey]?.sent ?? 0,
      failed: chartMap[dateKey]?.failed ?? 0,
    };
  });

  return success(res, {
    total,
    sentAll,
    sentToday,
    failedToday,
    successRate,
    chart,
  });
};

const getStatus = async (req, res) => {
  const { messageId } = req.params;

  if (!isValidId(messageId)) {
    return error(res, 'Invalid message ID format', 400);
  }

  let message = await smsQueue.findOneByIdAndUser(messageId, req.user._id);
  if (!message) {
    return error(res, 'Message not found', 404);
  }

  let attempts = 0;
  while ((message.status === 'pending' || message.status === 'processing') && attempts < 6) {
    await new Promise(resolve => setTimeout(resolve, 500));
    message = await smsQueue.findOneByIdAndUser(messageId, req.user._id);
    attempts++;
  }

  return success(res, {
    messageId: message._id,
    to: message.to,
    status: message.status,
    error: message.error,
    sentAt: message.sentAt,
    createdAt: message.createdAt
  });
};

const getDispatchPayload = async (req, res) => {
  const { smsId } = req.params;
  if (!isValidId(smsId)) {
    return error(res, 'Invalid smsId format', 400);
  }

  const smsRecord = await smsQueue.findOneByIdAndDevice(smsId, req.device._id);
  if (!smsRecord) {
    return error(res, 'SMS record not found for this device', 404);
  }

  return success(res, {
    smsId: smsRecord._id,
    to: smsRecord.to,
    message: smsRecord.message,
    status: smsRecord.status,
  });
};

module.exports = {
  queue,
  webhookCallback,
  getLogs,
  getStats,
  getStatus,
  getDispatchPayload
};
