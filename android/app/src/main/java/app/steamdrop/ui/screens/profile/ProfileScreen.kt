package app.steamdrop.ui.screens.profile

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.steamdrop.core.ui.theme.GoldVip
import app.steamdrop.core.ui.theme.TealPrimary
import app.steamdrop.domain.model.UserProfile

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileScreen(
    user: UserProfile?,
    onBack: () -> Unit,
    onOpenAuth: () -> Unit,
    onOpenAdmin: () -> Unit,
    onSignOut: () -> Unit
) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Profile", fontWeight = FontWeight.Bold) },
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
            if (user == null) {
                Text("Sign in to view your level, plan, and unlock history.")
                Button(onClick = onOpenAuth, modifier = Modifier.fillMaxWidth()) {
                    Text("Sign In / Register")
                }
            } else {
                Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(user.username.ifBlank { "Member" }, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        Text(user.email, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text("Level ${user.level} · ${user.xp} XP", color = TealPrimary, fontWeight = FontWeight.SemiBold)
                        Text(
                            if (user.isVipActive()) "Plan: VIP" else "Plan: Free",
                            color = if (user.isVipActive()) GoldVip else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Text("Email verified: ${if (user.emailVerified) "Yes" else "No"}", style = MaterialTheme.typography.bodySmall)
                    }
                }
                if (user.isAdmin) {
                    Button(onClick = onOpenAdmin, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                        Text("Open Owner Admin Dashboard")
                    }
                }
                OutlinedButton(onClick = onSignOut, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                    Text("Sign Out")
                }
            }
        }
    }
}
