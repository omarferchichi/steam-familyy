package app.steamdrop.ui.navigation

import android.app.Activity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalContext
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import app.steamdrop.ui.screens.admin.AdminDashboardScreen
import app.steamdrop.ui.screens.auth.AuthScreen
import app.steamdrop.ui.screens.detail.DropDetailScreen
import app.steamdrop.ui.screens.home.HomeScreen
import app.steamdrop.ui.screens.profile.ProfileScreen
import app.steamdrop.ui.screens.terms.TermsScreen
import app.steamdrop.ui.screens.vip.VipScreen

@Composable
fun SteamDropNavHost(
    darkTheme: Boolean,
    onToggleTheme: () -> Unit,
    vm: MainViewModel = hiltViewModel()
) {
    val nav = rememberNavController()
    val context = LocalContext.current
    val activity = context as? Activity

    val user by vm.user.collectAsState()
    val drops by vm.drops.collectAsState()
    val config by vm.config.collectAsState()
    val authError by vm.authError.collectAsState()
    val detailStatus by vm.detailStatus.collectAsState()
    val unlockedMap by vm.unlockedCredentials.collectAsState()

    NavHost(navController = nav, startDestination = "home") {
        composable("terms") {
            TermsScreen(onAccept = { nav.popBackStack() })
        }
        composable("home") {
            HomeScreen(
                drops = drops,
                user = user,
                memberCount = config.memberCountOffset,
                darkTheme = darkTheme,
                onToggleTheme = onToggleTheme,
                onOpenDrop = { id -> nav.navigate("detail/$id") },
                onOpenVip = { nav.navigate("vip") },
                onOpenAuth = { nav.navigate("auth") },
                onOpenProfile = { nav.navigate("profile") },
                onOpenAdmin = { nav.navigate("admin") }
            )
        }
        composable(
            route = "detail/{dropId}",
            arguments = listOf(navArgument("dropId") { type = NavType.StringType })
        ) { entry ->
            val dropId = entry.arguments?.getString("dropId").orEmpty()
            val drop = drops.firstOrNull { it.id == dropId }
            if (drop != null) {
                DropDetailScreen(
                    drop = drop,
                    user = user,
                    credentials = unlockedMap[dropId],
                    liked = false,
                    dailyLimit = config.dailyFreeUnlockLimit,
                    statusMessage = detailStatus,
                    onBack = { nav.popBackStack() },
                    onLoginClick = { nav.navigate("auth") },
                    onVipClick = { nav.navigate("vip") },
                    onWatchAdUnlock = { activity?.let { vm.startAdUnlock(it, dropId) } },
                    onInstantVipUnlock = { vm.instantVipUnlock(dropId) },
                    onToggleLike = { vm.toggleLike(dropId) },
                    onReport = { vm.reportDrop(dropId, "Account credentials not working") }
                )
            }
        }
        composable("auth") {
            AuthScreen(
                errorMessage = authError,
                onBack = { nav.popBackStack() },
                onLogin = { email, pass -> vm.signIn(email, pass) { nav.popBackStack() } },
                onRegister = { email, pass, usern -> vm.register(email, pass, usern) { nav.popBackStack() } },
                onForgotPassword = { email -> vm.sendPasswordReset(email) }
            )
        }
        composable("vip") {
            VipScreen(
                monthlyPriceUsd = config.vipMonthlyPriceUsd,
                yearlyPriceUsd = config.vipYearlyPriceUsd,
                onBack = { nav.popBackStack() },
                onSubscribeClick = { productId -> activity?.let { vm.subscribeVip(it, productId) } }
            )
        }
        composable("profile") {
            ProfileScreen(
                user = user,
                onBack = { nav.popBackStack() },
                onOpenAuth = { nav.navigate("auth") },
                onOpenAdmin = { nav.navigate("admin") },
                onSignOut = {
                    vm.signOut()
                    nav.popBackStack()
                }
            )
        }
        composable("admin") {
            AdminDashboardScreen(
                user = user,
                totalDrops = drops.size,
                onBack = { nav.popBackStack() }
            )
        }
    }
}
