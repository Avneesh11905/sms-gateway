package com.smsgw.com.fcm

import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.smsgw.com.data.ApiClient
import com.smsgw.com.data.SecureStorage

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class SmsFirebaseService : FirebaseMessagingService() {

    companion object {
        private const val TAG = "SmsFirebaseService"
        private val inFlightSmsIds = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    }

    // Coroutine scope tied to this service's lifecycle
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)

        val data = message.data
        val type = data["type"]

        Log.d(TAG, "FCM message received: type=$type")

        when (type) {
            // Backend sends only a wake-up ping; fetch SMS body directly from backend
            "SMS_DISPATCH" -> {
                val jobId = data["jobId"]
                val smsId = data["smsId"]

                if (jobId != null && smsId != null) {
                    Log.d(TAG, "SMS_DISPATCH wake-up received for smsId=$smsId")
                    
                    // Acquire WakeLock to ensure CPU stays awake while sending
                    val powerManager = getSystemService(android.content.Context.POWER_SERVICE) as android.os.PowerManager
                    val wakeLock = powerManager.newWakeLock(
                        android.os.PowerManager.PARTIAL_WAKE_LOCK,
                        "SmsGateway::FcmSmsDispatchWakeLock"
                    )
                    wakeLock.acquire(120 * 1000L /*1 minute max*/)
                    
                    serviceScope.launch {
                        val logDb = com.smsgw.com.data.SmsLogDbHelper(applicationContext)
                        if (!inFlightSmsIds.add(smsId)) {
                            Log.w(TAG, "SMS $smsId already in flight — ignoring duplicate push")
                            if (wakeLock.isHeld) {
                                wakeLock.release()
                            }
                            return@launch
                        }
                        var to = ""
                        var messageText = ""
                        try {
                            if (logDb.hasSentLog(smsId)) {
                                Log.w(TAG, "SMS $smsId already SENT — skipping duplicate send, acking webhook")
                                ApiClient.sendWebhook(applicationContext, jobId, smsId, true, "Already sent (deduped)")
                                return@launch
                            }

                            val payload = ApiClient.fetchSmsPayload(applicationContext, smsId)
                            if (payload == null) {
                                Log.e(TAG, "Failed to fetch payload for smsId=$smsId")
                                ApiClient.sendWebhook(applicationContext, jobId, smsId, false, "Failed to fetch SMS payload from backend")
                                return@launch
                            }

                            if (payload.status == "sent") {
                                Log.w(TAG, "Backend says SMS $smsId is already SENT — acking webhook")
                                ApiClient.sendWebhook(applicationContext, jobId, smsId, true, "Already sent (deduped)")
                                return@launch
                            }

                            to = payload.to
                            messageText = payload.message

                            // Send SMS
                            val smsManager = android.telephony.SmsManager.getDefault()
                            
                            val parts = smsManager.divideMessage(messageText)
                            if (parts.size > 1) {
                                smsManager.sendMultipartTextMessage(to, null, parts, null, null)
                            } else {
                                smsManager.sendTextMessage(to, null, messageText, null, null)
                            }
                            
                            // Log locally as SENT
                            logDb.insertLog(smsId, to, messageText, "SENT")

                            // Immediately report success to backend
                            val success = ApiClient.sendWebhook(applicationContext, jobId, smsId, true, "Delivered")
                            if (success) {
                                Log.d(TAG, "SMS $smsId reported as SENT")
                            }
                        } catch (e: Exception) {
                            Log.e(TAG, "Error sending SMS: ${e.message}")
                            // Log locally as FAILED
                            if (to.isNotEmpty() && messageText.isNotEmpty()) {
                                logDb.insertLog(smsId, to, messageText, "FAILED")
                            }
                            ApiClient.sendWebhook(applicationContext, jobId, smsId, false, e.message ?: "Unknown error")
                        } finally {
                            inFlightSmsIds.remove(smsId)
                            if (wakeLock.isHeld) {
                                wakeLock.release()
                            }
                        }
                    }
                } else {
                    Log.e(TAG, "Invalid SMS_DISPATCH payload: missing jobId or smsId")
                }
            }
            "FORCE_LOGOUT" -> {
                Log.w(TAG, "FORCE_LOGOUT received: wiping local credentials")
                SecureStorage.clearCredentials(applicationContext)
                
                // Send broadcast to update UI if app is open
                val intent = android.content.Intent("com.smsgw.com.DEVICE_DELETED")
                androidx.localbroadcastmanager.content.LocalBroadcastManager.getInstance(applicationContext).sendBroadcast(intent)
            }

            else -> {
                // Unknown message type — log and ignore
                Log.w(TAG, "Unknown FCM message type: $type")
            }
        }
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Log.d(TAG, "FCM token refreshed: ${token.take(20)}…")

        val oldToken = SecureStorage.getFcmToken(applicationContext)

        // Save the new token locally
        SecureStorage.saveFcmToken(applicationContext, token)

        // If we have a different old token AND we're configured → notify backend
        if (oldToken != token && SecureStorage.isConfigured(applicationContext)) {
            serviceScope.launch {
                val success = ApiClient.refreshFcmToken(applicationContext, token)
                if (success) {
                    Log.d(TAG, "FCM token update reported to backend ✓")
                } else {
                    Log.w(TAG, "Failed to report FCM token update to backend")
                }
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        // serviceScope coroutines are cancelled automatically when scope is cancelled
    }
}
