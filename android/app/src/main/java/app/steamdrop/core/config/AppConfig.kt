package app.steamdrop.core.config

import android.content.Context
import app.steamdrop.BuildConfig
import com.google.firebase.FirebaseApp

/**
 * Centralized runtime configuration checks.
 * Never embeds secrets or production passwords.
 */
object AppConfig {
    val rewardedAdUnitId: String = BuildConfig.ADMOB_REWARDED_UNIT_ID
    val bannerAdUnitId: String = BuildConfig.ADMOB_BANNER_UNIT_ID
    val allowDemoLogin: Boolean = BuildConfig.DEBUG && BuildConfig.ALLOW_DEMO_LOGIN
    val isPlayBillingConfigured: Boolean = false

    fun isFirebaseConfigured(context: Context): Boolean {
        return try {
            BuildConfig.HAS_GOOGLE_SERVICES && FirebaseApp.getApps(context).isNotEmpty()
        } catch (_: Exception) {
            false
        }
    }
}
