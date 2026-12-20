package app.steamdrop.ui.screens.vip

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.WorkspacePremium
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.steamdrop.core.config.AppConfig
import app.steamdrop.core.ui.theme.GoldVip
import app.steamdrop.core.ui.theme.Navy950

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VipScreen(
    monthlyPriceUsd: Double,
    yearlyPriceUsd: Double,
    onBack: () -> Unit,
    onSubscribeClick: (productId: String) -> Unit
) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("SteamDrop VIP", fontWeight = FontWeight.Bold) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Default.WorkspacePremium, null, tint = GoldVip)
                Text("Unlock instantly with zero ads", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
            }
            Text("• Instant unlock on Free & VIP drops\n• No daily unlock cap\n• Gold VIP badge across comments")

            if (!AppConfig.isPlayBillingConfigured) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = GoldVip.copy(alpha = 0.14f),
                    border = BorderStroke(1.dp, GoldVip.copy(alpha = 0.4f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        "Google Play Billing is not configured yet. Follow SETUP.md to link Play Console subscriptions.",
                        color = GoldVip,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }

            PlanCard("Monthly VIP", "$${"%.2f".format(monthlyPriceUsd)} / month") {
                onSubscribeClick("vip_monthly")
            }
            PlanCard("Yearly VIP", "$${"%.2f".format(yearlyPriceUsd)} / year") {
                onSubscribeClick("vip_yearly")
            }
        }
    }
}

@Composable
private fun PlanCard(title: String, price: String, onClick: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, GoldVip.copy(alpha = 0.45f)),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(title, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(4.dp))
            Text(price, color = GoldVip, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.ExtraBold)
            Spacer(Modifier.height(10.dp))
            Button(
                onClick = onClick,
                colors = ButtonDefaults.buttonColors(containerColor = GoldVip, contentColor = Navy950),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Select Plan", fontWeight = FontWeight.Bold)
            }
        }
    }
}
