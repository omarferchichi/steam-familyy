package app.steamdrop.ui.screens.home

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.WorkspacePremium
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import app.steamdrop.core.config.AppConfig
import app.steamdrop.core.ui.components.AdBannerSlot
import app.steamdrop.core.ui.components.DropCard
import app.steamdrop.core.ui.theme.GoldVip
import app.steamdrop.core.ui.theme.Navy950
import app.steamdrop.core.ui.theme.TealPrimary
import app.steamdrop.domain.model.Drop
import app.steamdrop.domain.model.UserProfile

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    drops: List<Drop>,
    user: UserProfile?,
    memberCount: Int,
    darkTheme: Boolean,
    onToggleTheme: () -> Unit,
    onOpenDrop: (String) -> Unit,
    onOpenVip: () -> Unit,
    onOpenAuth: () -> Unit,
    onOpenProfile: () -> Unit,
    onOpenAdmin: () -> Unit
) {
    val context = LocalContext.current
    val firebaseReady = AppConfig.isFirebaseConfigured(context)
    var search by rememberSaveable { mutableStateOf("") }
    val filtered = if (search.isBlank()) drops else drops.filter {
        it.title.contains(search, ignoreCase = true) ||
            it.games.any { g -> g.name.contains(search, ignoreCase = true) }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                navigationIcon = {
                    IconButton(onClick = { if (user?.isAdmin == true) onOpenAdmin() else onOpenProfile() }) {
                        Icon(Icons.Default.Menu, contentDescription = "Menu")
                    }
                },
                title = { Text("SteamDrop", fontWeight = FontWeight.ExtraBold) },
                actions = {
                    IconButton(onClick = onOpenVip) {
                        Icon(Icons.Default.WorkspacePremium, contentDescription = "VIP", tint = GoldVip)
                    }
                    IconButton(onClick = onToggleTheme) {
                        Icon(
                            if (darkTheme) Icons.Default.LightMode else Icons.Default.DarkMode,
                            contentDescription = "Theme"
                        )
                    }
                    if (user == null) {
                        TextButton(onClick = onOpenAuth) {
                            Text("Login", color = TealPrimary, fontWeight = FontWeight.Bold)
                        }
                    } else {
                        IconButton(onClick = onOpenProfile) {
                            Icon(Icons.Default.Person, contentDescription = "Profile", tint = TealPrimary)
                        }
                    }
                }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            if (!firebaseReady) {
                item {
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = GoldVip.copy(alpha = 0.14f),
                        border = BorderStroke(1.dp, GoldVip.copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "Firebase not configured yet. Add google-services.json and follow SETUP.md to load live drops.",
                            color = GoldVip,
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.padding(12.dp)
                        )
                    }
                }
            }

            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = buildAnnotatedString {
                            append("Welcome to ")
                            withStyle(SpanStyle(color = TealPrimary)) { append("SteamDrop") }
                        },
                        style = MaterialTheme.typography.headlineMedium,
                        fontWeight = FontWeight.ExtraBold
                    )
                    Text(
                        text = "Watch. Unlock. Play. Join ${"%,d".format(memberCount)} members accessing curated game drops.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(
                            onClick = { },
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = TealPrimary, contentColor = Navy950)
                        ) {
                            Text("Explore Drops", fontWeight = FontWeight.Bold)
                        }
                        OutlinedButton(onClick = onOpenVip, shape = RoundedCornerShape(12.dp)) {
                            Icon(Icons.Default.WorkspacePremium, null, tint = GoldVip, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Go VIP")
                        }
                    }
                }
            }

            item {
                OutlinedTextField(
                    value = search,
                    onValueChange = { search = it },
                    placeholder = { Text("Search drops or games...") },
                    leadingIcon = { Icon(Icons.Default.Search, null) },
                    singleLine = true,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            item { AdBannerSlot() }

            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Latest Drops", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    Text("${filtered.size} drops", style = MaterialTheme.typography.labelMedium, color = TealPrimary)
                }
            }

            if (filtered.isEmpty()) {
                item {
                    Surface(
                        shape = RoundedCornerShape(18.dp),
                        color = MaterialTheme.colorScheme.surface,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(24.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text("No drops available yet", fontWeight = FontWeight.Bold)
                            Spacer(Modifier.height(4.dp))
                            Text(
                                "Once Firebase is configured and seeded, active drops appear here.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            } else {
                items(filtered, key = { it.id }) { drop ->
                    DropCard(drop = drop, onClick = { onOpenDrop(drop.id) })
                }
            }
        }
    }
}
