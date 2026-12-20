package app.steamdrop.domain.repository

import app.steamdrop.domain.model.AccessType
import app.steamdrop.domain.model.AdSession
import app.steamdrop.domain.model.AppRemoteConfig
import app.steamdrop.domain.model.AuditLogEntry
import app.steamdrop.domain.model.CommentItem
import app.steamdrop.domain.model.Drop
import app.steamdrop.domain.model.DropStatus
import app.steamdrop.domain.model.GameItem
import app.steamdrop.domain.model.ReportEntry
import app.steamdrop.domain.model.UnlockedCredentials
import app.steamdrop.domain.model.UserPlan
import app.steamdrop.domain.model.UserProfile
import kotlinx.coroutines.flow.Flow

interface AuthRepository {
    val currentUser: Flow<UserProfile?>
    suspend fun signIn(email: String, password: String): Result<UserProfile>
    suspend fun register(email: String, password: String, username: String): Result<UserProfile>
    suspend fun sendPasswordReset(email: String): Result<Unit>
    suspend fun sendEmailVerification(): Result<Unit>
    suspend fun updateUsername(username: String): Result<Unit>
    suspend fun signOut()
}

interface DropRepository {
    fun observeActiveDrops(): Flow<List<Drop>>
    fun observeComments(dropId: String): Flow<List<CommentItem>>
    fun observeConfig(): Flow<AppRemoteConfig>
    suspend fun getDropById(dropId: String): Result<Drop>
    suspend fun startAdSession(dropId: String): Result<AdSession>
    suspend fun unlockDrop(dropId: String, txId: String?): Result<UnlockedCredentials>
    suspend fun toggleLike(dropId: String): Result<Boolean>
    suspend fun addComment(dropId: String, text: String, parentId: String?): Result<String>
    suspend fun reportDrop(dropId: String, reason: String): Result<Boolean>
}

interface AdminRepository {
    suspend fun saveDrop(
        dropId: String?,
        title: String,
        description: String,
        games: List<GameItem>,
        access: AccessType,
        instructions: String,
        pinned: Boolean,
        status: DropStatus
    ): Result<String>
    suspend fun setDropSecrets(dropId: String, username: String, password: String): Result<Int>
    suspend fun revealDropSecret(dropId: String): Result<Pair<String, String>>
    suspend fun deleteDrop(dropId: String): Result<Unit>
    suspend fun setUserVip(uid: String, plan: UserPlan, days: Int?): Result<Unit>
    suspend fun banUser(uid: String, disabled: Boolean): Result<Unit>
    suspend fun updateConfig(config: AppRemoteConfig): Result<Unit>
    suspend fun fetchReports(): Result<List<ReportEntry>>
    suspend fun fetchAuditLog(): Result<List<AuditLogEntry>>
}
