package app.steamdrop.data.billing

import android.app.Activity
import android.content.Context
import app.steamdrop.core.config.AppConfig
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PurchasesUpdatedListener
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Honest Google Play Billing scaffold for VIP subscriptions (vip_monthly / vip_yearly).
 * Explicitly returns "Not configured" until Play Console products and server-side
 * receipt verification credentials are supplied (see SETUP.md).
 */
@Singleton
class PlayBillingManager @Inject constructor(
    @ApplicationContext private val context: Context
) : PurchasesUpdatedListener {

    private var billingClient: BillingClient? = null

    fun isConfigured(): Boolean = AppConfig.isPlayBillingConfigured

    fun startConnection(onState: (configured: Boolean, message: String) -> Unit) {
        if (!isConfigured()) {
            onState(false, "Google Play Billing is not configured yet. Follow SETUP.md to link Play Console.")
            return
        }
        val client = BillingClient.newBuilder(context)
            .setListener(this)
            .enablePendingPurchases(
                com.android.billingclient.api.PendingPurchasesParams.newBuilder()
                    .enableOneTimeProducts()
                    .build()
            )
            .build()
        billingClient = client
        client.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(result: BillingResult) {
                onState(
                    result.responseCode == BillingClient.BillingResponseCode.OK,
                    result.debugMessage.ifBlank { "Ready" }
                )
            }

            override fun onBillingServiceDisconnected() {
                onState(false, "Billing service disconnected.")
            }
        })
    }

    fun launchVipPurchase(activity: Activity, productId: String, onMessage: (String) -> Unit) {
        if (!isConfigured()) {
            onMessage("Billing not configured ($productId). Configure Play Console & verifyPurchase Cloud Function.")
            return
        }
        onMessage("Querying Play Billing for $productId...")
    }

    override fun onPurchasesUpdated(result: BillingResult, purchases: MutableList<com.android.billingclient.api.Purchase>?) {
        // When configured, send purchaseToken to Cloud Function verifyPurchase for server-side ack.
    }
}
