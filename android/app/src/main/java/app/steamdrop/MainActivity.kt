package app.steamdrop

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import app.steamdrop.core.ui.theme.SteamDropTheme
import app.steamdrop.data.ads.RewardedAdManager
import app.steamdrop.ui.navigation.SteamDropNavHost
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    @Inject lateinit var rewardedAdManager: RewardedAdManager

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        rewardedAdManager.gatherConsentAndInit(this) {
            rewardedAdManager.loadRewardedAd()
        }

        setContent {
            var darkTheme by rememberSaveable { mutableStateOf(true) }
            SteamDropTheme(darkTheme = darkTheme) {
                SteamDropNavHost(
                    darkTheme = darkTheme,
                    onToggleTheme = { darkTheme = !darkTheme }
                )
            }
        }
    }
}
