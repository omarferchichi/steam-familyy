package app.steamdrop.data.ads

import android.app.Activity
import android.content.Context
import app.steamdrop.core.config.AppConfig
import app.steamdrop.domain.model.AdSession
import com.google.android.gms.ads.AdError
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.FullScreenContentCallback
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.rewarded.ServerSideVerificationOptions
import com.google.android.gms.ads.rewardedinterstitial.RewardedInterstitialAd
import com.google.android.gms.ads.rewardedinterstitial.RewardedInterstitialAdLoadCallback
import com.google.android.ump.ConsentRequestParameters
import com.google.android.ump.UserMessagingPlatform
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Manages UMP GDPR consent + AdMob Rewarded Interstitial Ads (matching the user's
 * ca-app-pub-8027990260145053/5433569627 unit) with Server-Side Verification (SSV).
 * Never fakes reward verification locally: always reports failure if ad fails or SSV is unavailable.
 */
@Singleton
class RewardedAdManager @Inject constructor(
    @ApplicationContext private val context: Context
) {
    private var loadedAd: RewardedInterstitialAd? = null
    private var initialized = false

    fun gatherConsentAndInit(activity: Activity, onReady: () -> Unit = {}) {
        val params = ConsentRequestParameters.Builder().build()
        val consentInfo = UserMessagingPlatform.getConsentInformation(activity)
        consentInfo.requestConsentInfoUpdate(
            activity,
            params,
            {
                UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity) {
                    if (consentInfo.canRequestAds() && !initialized) {
                        initialized = true
                        MobileAds.initialize(context)
                    }
                    onReady()
                }
            },
            {
                onReady()
            }
        )
    }

    fun loadRewardedAd(onLoaded: () -> Unit = {}, onError: (String) -> Unit = {}) {
        val adRequest = AdRequest.Builder().build()
        RewardedInterstitialAd.load(
            context,
            AppConfig.rewardedAdUnitId,
            adRequest,
            object : RewardedInterstitialAdLoadCallback() {
                override fun onAdLoaded(ad: RewardedInterstitialAd) {
                    loadedAd = ad
                    onLoaded()
                }

                override fun onAdFailedToLoad(error: LoadAdError) {
                    loadedAd = null
                    onError(error.message)
                }
            }
        )
    }

    fun showWithSsv(
        activity: Activity,
        session: AdSession,
        onEarnedCallbackWaitForSsv: () -> Unit,
        onFailed: (String) -> Unit
    ) {
        val ad = loadedAd
        if (ad == null) {
            onFailed("Rewarded interstitial ad is not ready yet. Please try again.")
            loadRewardedAd()
            return
        }

        // Attach nonce-bound customData for Google AdMob SSV callback verification
        val ssvOptions = ServerSideVerificationOptions.Builder()
            .setCustomData(session.customData)
            .build()
        ad.setServerSideVerificationOptions(ssvOptions)

        var earned = false
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() {
                loadedAd = null
                loadRewardedAd()
                if (earned) {
                    onEarnedCallbackWaitForSsv()
                } else {
                    onFailed("Ad closed before completion.")
                }
            }

            override fun onAdFailedToShowFullScreenContent(error: AdError) {
                loadedAd = null
                onFailed(error.message)
            }
        }

        ad.show(activity) {
            earned = true
        }
    }
}
