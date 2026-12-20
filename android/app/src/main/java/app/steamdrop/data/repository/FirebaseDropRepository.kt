package app.steamdrop.data.repository

import android.content.Context
import app.steamdrop.core.config.AppConfig
import app.steamdrop.domain.model.AccessType
import app.steamdrop.domain.model.AdSession
import app.steamdrop.domain.model.AppRemoteConfig
import app.steamdrop.domain.model.CommentItem
import app.steamdrop.domain.model.Drop
import app.steamdrop.domain.model.DropStatus
import app.steamdrop.domain.model.GameItem
import app.steamdrop.domain.model.UnlockMethod
import app.steamdrop.domain.model.UnlockedCredentials
import app.steamdrop.domain.repository.DropRepository
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.functions.FirebaseFunctions
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class FirebaseDropRepository @Inject constructor(
    @ApplicationContext private val context: Context
) : DropRepository {

    private val notConfigured = IllegalStateException(
        "Firebase is not configured yet. Add google-services.json and follow SETUP.md."
    )

    private fun mapDrop(doc: DocumentSnapshot): Drop {
        val rawGames = doc.get("games") as? List<*> ?: emptyList<Any>()
        val games = rawGames.mapNotNull { item ->
            val m = item as? Map<*, *> ?: return@mapNotNull null
            GameItem(
                name = m["name"] as? String ?: "",
                coverUrl = m["coverUrl"] as? String ?: ""
            )
        }
        return Drop(
            id = doc.id,
            title = doc.getString("title").orEmpty(),
            description = doc.getString("description").orEmpty(),
            games = games,
            gamesCount = (doc.getLong("gamesCount") ?: games.size.toLong()).toInt(),
            access = if (doc.getString("access") == "vip") AccessType.VIP else AccessType.FREE,
            instructions = doc.getString("instructions").orEmpty(),
            pinned = doc.getBoolean("pinned") == true,
            status = if (doc.getString("status") == "disabled") DropStatus.DISABLED else DropStatus.ACTIVE,
            views = doc.getLong("views") ?: 0L,
            likes = doc.getLong("likes") ?: 0L,
            reportsCount = doc.getLong("reportsCount") ?: 0L,
            publisherName = doc.getString("publisherName") ?: "SteamDrop Owner",
            publisherLevel = (doc.getLong("publisherLevel") ?: 10L).toInt(),
            createdAtMillis = doc.getTimestamp("createdAt")?.toDate()?.time ?: 0L
        )
    }

    override fun observeActiveDrops(): Flow<List<Drop>> = callbackFlow {
        if (!AppConfig.isFirebaseConfigured(context)) {
            trySend(emptyList())
            awaitClose { }
            return@callbackFlow
        }
        val reg = FirebaseFirestore.getInstance().collection("drops")
            .whereEqualTo("status", "active")
            .orderBy("pinned", Query.Direction.DESCENDING)
            .orderBy("createdAt", Query.Direction.DESCENDING)
            .addSnapshotListener { snap, err ->
                if (err != null) {
                    trySend(emptyList())
                    return@addSnapshotListener
                }
                val list = snap?.documents?.map(::mapDrop).orEmpty()
                trySend(list)
            }
        awaitClose { reg.remove() }
    }

    override fun observeComments(dropId: String): Flow<List<CommentItem>> = callbackFlow {
        if (!AppConfig.isFirebaseConfigured(context)) {
            trySend(emptyList())
            awaitClose { }
            return@callbackFlow
        }
        val reg = FirebaseFirestore.getInstance()
            .collection("comments").document(dropId).collection("items")
            .orderBy("createdAt", Query.Direction.DESCENDING)
            .addSnapshotListener { snap, err ->
                if (err != null) {
                    trySend(emptyList())
                    return@addSnapshotListener
                }
                val items = snap?.documents?.map { doc ->
                    CommentItem(
                        id = doc.id,
                        uid = doc.getString("uid").orEmpty(),
                        username = doc.getString("username").orEmpty(),
                        userLevel = (doc.getLong("userLevel") ?: 1L).toInt(),
                        text = doc.getString("text").orEmpty(),
                        parentId = doc.getString("parentId"),
                        likes = doc.getLong("likes") ?: 0L,
                        createdAtMillis = doc.getTimestamp("createdAt")?.toDate()?.time ?: 0L
                    )
                }.orEmpty()
                trySend(items)
            }
        awaitClose { reg.remove() }
    }

    override fun observeConfig(): Flow<AppRemoteConfig> = callbackFlow {
        if (!AppConfig.isFirebaseConfigured(context)) {
            trySend(AppRemoteConfig())
            awaitClose { }
            return@callbackFlow
        }
        val reg = FirebaseFirestore.getInstance().collection("config").document("app")
            .addSnapshotListener { doc, _ ->
                if (doc != null && doc.exists()) {
                    trySend(
                        AppRemoteConfig(
                            dailyFreeUnlockLimit = (doc.getLong("dailyFreeUnlockLimit") ?: 5L).toInt(),
                            autoDisableReportThreshold = (doc.getLong("autoDisableReportThreshold") ?: 5L).toInt(),
                            maintenanceMode = doc.getBoolean("maintenanceMode") == true,
                            donateUrl = doc.getString("donateUrl").orEmpty(),
                            vipMonthlyPriceUsd = doc.getDouble("vipMonthlyPriceUsd") ?: 4.99,
                            vipYearlyPriceUsd = doc.getDouble("vipYearlyPriceUsd") ?: 39.99,
                            bannerSlotsEnabled = doc.getBoolean("bannerSlotsEnabled") ?: true,
                            memberCountOffset = (doc.getLong("memberCountOffset") ?: 30140L).toInt()
                        )
                    )
                }
            }
        awaitClose { reg.remove() }
    }

    override suspend fun getDropById(dropId: String): Result<Drop> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        val doc = FirebaseFirestore.getInstance().collection("drops").document(dropId).get().await()
        if (!doc.exists()) error("Drop not found.")
        mapDrop(doc)
    }

    override suspend fun startAdSession(dropId: String): Result<AdSession> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        val res = FirebaseFunctions.getInstance().getHttpsCallable("startAdSession")
            .call(mapOf("dropId" to dropId)).await()
        val data = res.data as? Map<*, *> ?: error("Invalid startAdSession response.")
        AdSession(
            txId = data["txId"] as String,
            nonce = data["nonce"] as String,
            customData = data["customData"] as String
        )
    }

    override suspend fun unlockDrop(dropId: String, txId: String?): Result<UnlockedCredentials> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        val payload = mutableMapOf<String, Any>("dropId" to dropId)
        if (txId != null) payload["txId"] = txId
        val res = FirebaseFunctions.getInstance().getHttpsCallable("unlockDrop")
            .call(payload).await()
        val data = res.data as? Map<*, *> ?: error("Invalid unlock response.")
        UnlockedCredentials(
            dropId = dropId,
            accountUsername = data["accountUsername"] as String,
            accountPassword = data["accountPassword"] as String,
            instructions = data["instructions"] as? String ?: "",
            method = if (data["method"] == "vip") UnlockMethod.VIP else UnlockMethod.AD,
            secretVersion = ((data["secretVersion"] as? Number) ?: 1).toInt()
        )
    }

    override suspend fun toggleLike(dropId: String): Result<Boolean> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        val res = FirebaseFunctions.getInstance().getHttpsCallable("likeDrop")
            .call(mapOf("dropId" to dropId)).await()
        val data = res.data as? Map<*, *> ?: emptyMap<String, Any>()
        data["liked"] == true
    }

    override suspend fun addComment(dropId: String, text: String, parentId: String?): Result<String> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        val payload = mapOf("dropId" to dropId, "text" to text, "parentId" to parentId)
        val res = FirebaseFunctions.getInstance().getHttpsCallable("addComment").call(payload).await()
        val data = res.data as? Map<*, *> ?: error("Invalid comment response.")
        data["commentId"] as String
    }

    override suspend fun reportDrop(dropId: String, reason: String): Result<Boolean> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfigured
        val res = FirebaseFunctions.getInstance().getHttpsCallable("reportDrop")
            .call(mapOf("dropId" to dropId, "reason" to reason)).await()
        val data = res.data as? Map<*, *> ?: emptyMap<String, Any>()
        data["reported"] == true
    }
}
