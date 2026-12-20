package app.steamdrop.ui.screens.terms

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.steamdrop.core.ui.theme.Navy950
import app.steamdrop.core.ui.theme.TealPrimary

@Composable
fun TermsScreen(onAccept: () -> Unit) {
    Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(24.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("SteamDrop", color = TealPrimary, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold)
                Text("Terms & Disclaimer", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.ExtraBold)
                Text(
                    "SteamDrop is a community-style game drop platform curated exclusively by its owner. By continuing, you agree:",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text("• SteamDrop is not affiliated with Valve Corporation or Steam.", style = MaterialTheme.typography.bodySmall)
                Text("• All access details are provided solely from owner-managed accounts. Never change passwords or emails.", style = MaterialTheme.typography.bodySmall)
                Text("• Use Offline Mode as instructed on each drop card.", style = MaterialTheme.typography.bodySmall)
                Text("• Rewarded ads are verified server-side via Google AdMob SSV; abusing or spoofing rewards results in account suspension.", style = MaterialTheme.typography.bodySmall)
                Text("• Unlocked credentials are protected with FLAG_SECURE against accidental screenshots.", style = MaterialTheme.typography.bodySmall)
            }
            Column {
                Spacer(Modifier.height(24.dp))
                Button(
                    onClick = onAccept,
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = TealPrimary, contentColor = Navy950),
                    modifier = Modifier.fillMaxWidth().height(52.dp)
                ) {
                    Text("I Understand & Continue", fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}
