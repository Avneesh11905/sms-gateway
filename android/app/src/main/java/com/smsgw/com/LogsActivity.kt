package com.smsgw.com

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Bundle
import android.util.TypedValue
import android.view.MotionEvent
import android.view.View
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.button.MaterialButton
import com.smsgw.com.data.SmsLogDbHelper
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class LogsActivity : AppCompatActivity() {

    private lateinit var dbHelper: SmsLogDbHelper
    private lateinit var logsContainer: LinearLayout
    private lateinit var scrollViewLogs: ScrollView
    private lateinit var pullIndicator: View
    private lateinit var tvEmptyLogs: TextView

    private var pullStartY = 0f
    private var isPulling = false
    private var isRefreshing = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_logs)

        dbHelper = SmsLogDbHelper(this)
        logsContainer = findViewById(R.id.logsContainer)
        scrollViewLogs = findViewById(R.id.scrollViewLogs)
        pullIndicator = findViewById(R.id.pullIndicator)
        tvEmptyLogs = findViewById(R.id.tvEmptyLogs)

        findViewById<MaterialButton>(R.id.btnBack).setOnClickListener { finish() }
        findViewById<TextView>(R.id.btnClearLogs).setOnClickListener {
            val dialogView = layoutInflater.inflate(R.layout.dialog_clear_logs, null)
            val dialog = android.app.AlertDialog.Builder(this)
                .setView(dialogView)
                .create()

            dialog.window?.setBackgroundDrawable(
                android.graphics.drawable.ColorDrawable(Color.TRANSPARENT)
            )

            dialogView.findViewById<MaterialButton>(R.id.btnCancel).setOnClickListener {
                dialog.dismiss()
            }

            dialogView.findViewById<MaterialButton>(R.id.btnDelete).setOnClickListener {
                dbHelper.clearAllLogs()
                loadLogs()
                dialog.dismiss()
            }

            dialog.show()
        }

        setupPullToRefresh()
        loadLogs()
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun setupPullToRefresh() {
        val triggerDistance = dpToPx(80).toFloat()
        val restingOffset = dpToPx(64).toFloat()

        scrollViewLogs.setOnTouchListener { _, event ->
            if (isRefreshing) return@setOnTouchListener false

            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    pullStartY = event.rawY
                    isPulling = false
                }
                MotionEvent.ACTION_MOVE -> {
                    val delta = (event.rawY - pullStartY) * 0.5f
                    if (scrollViewLogs.scrollY == 0 && delta > 0f) {
                        isPulling = true
                        val offset = delta.coerceAtMost(dpToPx(110).toFloat())
                        scrollViewLogs.translationY = offset
                        pullIndicator.alpha = (offset / triggerDistance).coerceIn(0f, 1f)
                        return@setOnTouchListener true
                    }
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (isPulling) {
                        val pulled = scrollViewLogs.translationY
                        isPulling = false
                        if (pulled >= triggerDistance) {
                            isRefreshing = true
                            scrollViewLogs.animate().translationY(restingOffset).setDuration(150).start()
                            pullIndicator.animate().alpha(1f).setDuration(150).start()
                            loadLogs()
                            scrollViewLogs.postDelayed({
                                scrollViewLogs.animate().translationY(0f).setDuration(220).start()
                                pullIndicator.animate().alpha(0f).setDuration(180).withEndAction {
                                    isRefreshing = false
                                }.start()
                            }, 500)
                        } else {
                            scrollViewLogs.animate().translationY(0f).setDuration(200).start()
                            pullIndicator.animate().alpha(0f).setDuration(150).start()
                        }
                        return@setOnTouchListener true
                    }
                }
            }
            false
        }
    }

    private fun loadLogs() {
        logsContainer.removeAllViews()
        val logs = dbHelper.getAllLogs()

        if (logs.isEmpty()) {
            tvEmptyLogs.visibility = View.VISIBLE
        } else {
            tvEmptyLogs.visibility = View.GONE
            val dateFormat = SimpleDateFormat("MMM dd, HH:mm:ss", Locale.getDefault())

            for (log in logs) {
                val logView = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(0, 0, 0, dpToPx(16))
                }

                val headerRow = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    weightSum = 1f
                }

                val toText = TextView(this).apply {
                    text = "To: ${log.recipient}"
                    setTextColor(Color.WHITE)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                }

                val statusText = TextView(this).apply {
                    text = log.status
                    setTextColor(if (log.status == "SENT") Color.parseColor("#4ade80") else Color.parseColor("#f87171"))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    setTypeface(null, android.graphics.Typeface.BOLD)
                }

                headerRow.addView(toText)
                headerRow.addView(statusText)

                val msgText = TextView(this).apply {
                    text = log.message
                    setTextColor(Color.parseColor("#94A3B8"))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                    setPadding(0, dpToPx(4), 0, dpToPx(4))
                }

                val timeText = TextView(this).apply {
                    text = dateFormat.format(Date(log.timestamp))
                    setTextColor(Color.parseColor("#64748B"))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f)
                }

                val divider = View(this).apply {
                    setBackgroundColor(Color.parseColor("#1AFFFFFF"))
                    layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dpToPx(1)).apply {
                        setMargins(0, dpToPx(12), 0, 0)
                    }
                }

                logView.addView(headerRow)
                logView.addView(msgText)
                logView.addView(timeText)
                logView.addView(divider)

                logsContainer.addView(logView)
            }
        }
    }

    private fun dpToPx(dp: Int): Int {
        return TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, dp.toFloat(), resources.displayMetrics).toInt()
    }
}
