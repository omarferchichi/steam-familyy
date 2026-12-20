package app.steamdrop.domain.model

enum class AccessType { FREE, VIP }
enum class DropStatus { ACTIVE, DISABLED }
enum class UserPlan { FREE, VIP }
enum class UnlockMethod { AD, VIP }

data class GameItem(
    val name: String = "",
    val coverUrl: String = ""
)

data class Drop(
    val id: String = "",
    val title: String = "",
    val description: String = "",
    val games: List<GameItem> = emptyList(),
    val gamesCount: Int = 0,
    val access: AccessType = AccessType.FREE,
    val instructions: String = "",
    val pinned: Boolean = false,
    val status: DropStatus = DropStatus.ACTIVE,
    val views: Long = 0,
    val likes: Long = 0,
    val reportsCount: Long = 0,
    val publisherName: String = "SteamDrop Owner",
    val publisherLevel: Int = 10,
    val createdAtMillis: Long = 0
)

data class UnlockedCredentials(
    val dropId: String,
    val accountUsername: String,
    val accountPassword: String,
    val instructions: String,
    val method: UnlockMethod,
    val secretVersion: Int = 1
)

data class UserProfile(
    val uid: String = "",
    val email: String = "",
    val username: String = "",
    val photoUrl: String? = null,
    val emailVerified: Boolean = false,
    val level: Int = 1,
    val xp: Long = 0,
    val plan: UserPlan = UserPlan.FREE,
    val vipUntilMillis: Long? = null,
    val disabled: Boolean = false,
    val unlocksToday: Int = 0,
    val isAdmin: Boolean = false
) {
    fun isVipActive(nowMillis: Long = System.currentTimeMillis()): Boolean {
        return plan == UserPlan.VIP && vipUntilMillis != null && vipUntilMillis > nowMillis
    }
}

data class CommentItem(
    val id: String = "",
    val uid: String = "",
    val username: String = "",
    val userLevel: Int = 1,
    val text: String = "",
    val parentId: String? = null,
    val likes: Long = 0,
    val createdAtMillis: Long = 0
)

data class AdSession(
    val txId: String,
    val nonce: String,
    val customData: String
)

data class ReportEntry(
    val id: String = "",
    val uid: String = "",
    val dropId: String = "",
    val reason: String = "",
    val resolved: Boolean = false,
    val createdAtMillis: Long = 0
)

data class AuditLogEntry(
    val id: String = "",
    val adminUid: String = "",
    val action: String = "",
    val targetId: String = "",
    val createdAtMillis: Long = 0
)

data class AppRemoteConfig(
    val dailyFreeUnlockLimit: Int = 5,
    val autoDisableReportThreshold: Int = 5,
    val maintenanceMode: Boolean = false,
    val donateUrl: String = "",
    val vipMonthlyPriceUsd: Double = 4.99,
    val vipYearlyPriceUsd: Double = 39.99,
    val bannerSlotsEnabled: Boolean = true,
    val memberCountOffset: Int = 30140
)
