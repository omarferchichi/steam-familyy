package app.steamdrop.data.repository

import android.content.Context
import app.steamdrop.core.config.AppConfig
import app.steamdrop.domain.model.AccessType
import app.steamdrop.domain.model.AppRemoteConfig
import app.steamdrop.domain.model.AuditLogEntry
import app.steamdrop.domain.model.DropStatus
import app.steamdrop.domain.model.GameItem
import app.steamdrop.domain.model.ReportEntry
import app.steamdrop.domain.model.UserPlan
import app.steamdrop.domain.repository.AdminRepository
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.functions.FirebaseFunctions
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class FirebaseAdminRepository @Inject constructor(
    @ApplicationContext private val context: Context
) : AdminRepository {

    private val notConfigured = IllegalStateException(
        "Firebase is not configured yet. Add google-services.json and follow SETUP.md."
    )

    override suspend fun saveDrop(
        dropId: String?,
        title: String,
        description: String,
        games: List<GameItem>,
        access: AccessType,
        instructions: String,
        pinned: Boolean,
        status: DropStatus
    ): Result<String> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        val payload = mutableMapOf<String, Any>(
            "title" to title,
            "description" to description,
            "games" to games.map { mapOf("name" to it.name, "coverUrl" to it.coverUrl) },
            "access" to if (access == AccessType.VIP) "vip" else "free",
            "instructions" to instructions,
            "pinned" to pinned,
            "status" to if (status == DropStatus.DISABLED) "disabled" else "active"
        )
        if (dropId != null) payload["dropId"] = dropId
        val res = FirebaseFunctions.getInstance().getHttpsCallable("adminSaveDrop").call(payload).await()
        val data = res.data as? Map<*, *> ?: error("Invalid response")
        data["dropId"] as String
    }

    override suspend fun setDropSecrets(dropId: String, username: String, password: String): Result<Int> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        val res = FirebaseFunctions.getInstance().getHttpsCallable("adminSetSecrets").call(
            mapOf("dropId" to dropId, "accountUsername" to username, "accountPassword" to password)
        ).await()
        val data = res.data as? Map<*, *> ?: error("Invalid response")
        ((data["version"] as? Number) ?: 1).toInt()
    }

    override suspend fun revealDropSecret(dropId: String): Result<Pair<String, String>> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        val res = FirebaseFunctions.getInstance().getHttpsCallable("adminRevealSecret")
            .call(mapOf("dropId" to dropId)).await()
        val data = res.data as? Map<*, *> ?: error("Invalid response")
        (data["accountUsername"] as String) to (data["accountPassword"] as String)
    }

    override suspend fun deleteDrop(dropId: String): Result<Unit> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        FirebaseFunctions.getInstance().getHttpsCallable("adminDeleteDrop")
            .call(mapOf("dropId" to dropId)).await()
    }

    override suspend fun setUserVip(uid: String, plan: UserPlan, days: Int?): Result<Unit> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        val payload = mutableMapOf<String, Any>("uid" to uid, "plan" to if (plan == UserPlan.VIP) "vip" else "free")
        if (days != null) payload["days"] = days
        FirebaseFunctions.getInstance().getHttpsCallable("adminSetVip").call(payload).await()
    }

    override suspend fun banUser(uid: String, disabled: Boolean): Result<Unit> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        FirebaseFunctions.getInstance().getHttpsCallable("adminBanUser")
            .call(mapOf("uid" to uid, "disabled" to disabled)).await()
    }

    override suspend fun updateConfig(config: AppRemoteConfig): Result<Unit> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        FirebaseFunctions.getInstance().getHttpsCallable("adminUpdateConfig").call(
            mapOf(
                "dailyFreeUnlockLimit" to config.dailyFreeUnlockLimit,
                "autoDisableReportThreshold" to config.autoDisableReportThreshold,
                "maintenanceMode" to config.maintenanceMode,
                "donateUrl" to config.donateUrl,
                "vipMonthlyPriceUsd" to config.vipMonthlyPriceUsd,
                "vipYearlyPriceUsd" to config.vipYearlyPriceUsd,
                "bannerSlotsEnabled" to config.bannerSlotsEnabled
            )
        ).await()
    }

    override suspend fun fetchReports(): Result<List<ReportEntry>> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        val snap = FirebaseFirestore.getInstance().collection("reports")
            .orderBy("createdAt", Query.Direction.DESCENDING)
            .limit(100)
            .get().await()
        snap.documents.map { d ->
            ReportEntry(
                id = d.id,
                uid = d.getString("uid").orEmpty(),
                dropId = d.getString("dropId").orEmpty(),
                reason = d.getString("reason").orEmpty(),
                resolved = d.getBoolean("resolved") == true,
                createdAtMillis = d.getTimestamp("createdAt")?.toDate()?.time ?: 0L
            )
        }
    }

    override suspend fun fetchAuditLog(): Result<List<AuditLogEntry>> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        val snap = FirebaseFirestore.getInstance().collection("auditLog")
            .orderBy("createdAt", Query.Direction.DESCENDING)
            .limit(100)
            .get().await()
        snap.documents.map { d ->
            AuditLogEntry(
                id = d.id,
                adminUid = d.getString("adminUid").orEmpty(),
                action = d.getString("action").orEmpty(),
                targetId = d.getString("targetId").orEmpty(),
                createdAtMillis = d.getTimestamp("createdAt")?.toDate()?.time ?: 0L
            )
        }
    }
}
