package app.steamdrop

import android.app.Application
import app.steamdrop.core.config.AppConfig
import com.google.firebase.appcheck.FirebaseAppCheck
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import dagger.hilt.android.HiltAndroidApp

@HiltAndroidApp
class SteamDropApp : Application() {
    override fun onCreate() {
        super.onCreate()
        if (AppConfig.isFirebaseConfigured(this)) {
            val appCheck = FirebaseAppCheck.getInstance()
            appCheck.installAppCheckProviderFactory(
                PlayIntegrityAppCheckProviderFactory.getInstance()
            )
        }
    }
}
