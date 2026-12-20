package app.steamdrop.ui.screens.detail

import android.app.Activity
import android.view.WindowManager
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.WorkspacePremium
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.steamdrop.core.ui.components.AccessBadge
import app.steamdrop.core.ui.theme.GoldVip
import app.steamdrop.core.ui.theme.Navy950
import app.steamdrop.core.ui.theme.ReportRed
import app.steamdrop.core.ui.theme.TealPrimary
import app.steamdrop.domain.model.Drop
import app.steamdrop.domain.model.UnlockedCredentials
import app.steamdrop.domain.model.UserProfile
import app.steamdrop.domain.usecase.EvaluateUnlockEligibilityUseCase
import app.steamdrop.domain.usecase.UnlockEligibility

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DropDetailScreen(
    drop: Drop,
    user: UserProfile?,
    credentials: UnlockedCredentials?,
    liked: Boolean,
    dailyLimit: Int,
    statusMessage: String?,
    onBack: () -> Unit,
    onLoginClick: () -> Unit,
    onVipClick: () -> Unit,
    onWatchAdUnlock: () -> Unit,
    onInstantVipUnlock: () -> Unit,
    onToggleLike: () -> Unit,
    onReport: () -> Unit
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current

    // Enable FLAG_SECURE whenever unlocked credentials are visible on screen
    DisposableEffect(credentials != null) {
        val window = (context as? Activity)?.window
        if (credentials != null) {
            window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
        onDispose {
            window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    val eligibility = EvaluateUnlockEligibilityUseCase().invoke(user, drop, dailyLimit)

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Drop Details", fontWeight = FontWeight.Bold) },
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
                .padding(16.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                AccessBadge(drop.access, isWatchAd = drop.access == app.steamdrop.domain.model.AccessType.FREE)
                Text("${drop.publisherName} · Lv.${drop.publisherLevel}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(drop.title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
            Text(drop.description, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

            // ACCOUNT ACCESS card
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.Lock, null, tint = TealPrimary, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("ACCOUNT ACCESS", fontWeight = FontWeight.Bold, color = TealPrimary)
                    }

                    if (credentials != null) {
                        CredentialRow(
                            label = "ACCOUNT",
                            value = credentials.accountUsername,
                            onCopy = { clipboard.setText(AnnotatedString(credentials.accountUsername)) }
                        )
                        CredentialRow(
                            label = "PASSWORD",
                            value = credentials.accountPassword,
                            onCopy = { clipboard.setText(AnnotatedString(credentials.accountPassword)) }
                        )
                        if (credentials.instructions.isNotBlank()) {
                            Text(credentials.instructions, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        OutlinedButton(
                            onClick = onReport,
                            border = BorderStroke(1.dp, ReportRed),
                            shape = RoundedCornerShape(12.dp)
                        ) {
                            Icon(Icons.Default.Flag, null, tint = ReportRed, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Report not working", color = ReportRed)
                        }
                    } else {
                        when (eligibility) {
                            UnlockEligibility.LoginRequired -> {
                                Text("Sign in to unlock this drop.", style = MaterialTheme.typography.bodySmall)
                                Button(
                                    onClick = onLoginClick,
                                    colors = ButtonDefaults.buttonColors(containerColor = TealPrimary, contentColor = Navy950),
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) { Text("Sign In", fontWeight = FontWeight.Bold) }
                            }
                            UnlockEligibility.EmailVerificationRequired -> {
                                Text("Verify your email address before unlocking drops.", style = MaterialTheme.typography.bodySmall, color = GoldVip)
                            }
                            UnlockEligibility.VipRequired -> {
                                Text("VIP only drop. Upgrade for instant zero-ad access.", style = MaterialTheme.typography.bodySmall, color = GoldVip)
                                Button(
                                    onClick = onVipClick,
                                    colors = ButtonDefaults.buttonColors(containerColor = GoldVip, contentColor = Navy950),
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Icon(Icons.Default.WorkspacePremium, null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("Upgrade to VIP", fontWeight = FontWeight.Bold)
                                }
                            }
                            UnlockEligibility.InstantVipUnlock -> {
                                Button(
                                    onClick = onInstantVipUnlock,
                                    colors = ButtonDefaults.buttonColors(containerColor = GoldVip, contentColor = Navy950),
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) { Text("Instant VIP Unlock", fontWeight = FontWeight.Bold) }
                            }
                            is UnlockEligibility.DailyLimitReached -> {
                                Text("Daily free limit (${eligibility.limit}) reached. Try tomorrow or upgrade to VIP.", color = ReportRed, style = MaterialTheme.typography.bodySmall)
                            }
                            UnlockEligibility.AccountDisabled -> {
                                Text("Your account is suspended.", color = ReportRed, style = MaterialTheme.typography.bodySmall)
                            }
                            UnlockEligibility.DropDisabled -> {
                                Text("This drop is currently disabled.", color = ReportRed, style = MaterialTheme.typography.bodySmall)
                            }
                            UnlockEligibility.WatchAdRequired -> {
                                Button(
                                    onClick = onWatchAdUnlock,
                                    colors = ButtonDefaults.buttonColors(containerColor = TealPrimary, contentColor = Navy950),
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Icon(Icons.Default.PlayArrow, null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("Watch Ad to Unlock", fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }

                    if (!statusMessage.isNullOrBlank()) {
                        Text(statusMessage, style = MaterialTheme.typography.bodySmall, color = GoldVip)
                    }
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = onToggleLike, shape = RoundedCornerShape(12.dp)) {
                    Icon(
                        if (liked) Icons.Default.Favorite else Icons.Default.FavoriteBorder,
                        null,
                        tint = if (liked) ReportRed else MaterialTheme.colorScheme.onSurface,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(Modifier.width(6.dp))
                    Text("${drop.likes}")
                }
                OutlinedButton(
                    onClick = onReport,
                    border = BorderStroke(1.dp, ReportRed),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Icon(Icons.Default.Flag, null, tint = ReportRed, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Report", color = ReportRed)
                }
            }

            // Games included
            Text("Included Games (${drop.gamesCount})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            drop.games.forEach { game ->
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.surface,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(game.name, modifier = Modifier.padding(12.dp), style = MaterialTheme.typography.bodyMedium)
                }
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}

@Composable
private fun CredentialRow(label: String, value: String, onCopy: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.surfaceVariant,
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(value, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold)
            }
            IconButton(onClick = onCopy) {
                Icon(Icons.Default.ContentCopy, contentDescription = "Copy $label", tint = TealPrimary)
            }
        }
    }
}
