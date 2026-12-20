package app.steamdrop.data.repository

import android.content.Context
import app.steamdrop.core.config.AppConfig
import app.steamdrop.domain.model.UserPlan
import app.steamdrop.domain.model.UserProfile
import app.steamdrop.domain.repository.AuthRepository
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import java.time.LocalDate
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class FirebaseAuthRepository @Inject constructor(
    @ApplicationContext private val context: Context
) : AuthRepository {

    private val notConfiguredError = IllegalStateException(
        "Firebase is not configured yet. Add google-services.json and follow SETUP.md."
    )

    override val currentUser: Flow<UserProfile?> = callbackFlow {
        if (!AppConfig.isFirebaseConfigured(context)) {
            trySend(null)
            awaitClose { }
            return@callbackFlow
        }
        val auth = FirebaseAuth.getInstance()
        val db = FirebaseFirestore.getInstance()
        val listener = FirebaseAuth.AuthStateListener { firebaseAuth ->
            val u = firebaseAuth.currentUser
            if (u == null) {
                trySend(null)
            } else {
                // Hydrate profile + dual admin check (token claim + /admins/{uid} read)
                u.getIdToken(false).addOnCompleteListener { tokenTask ->
                    val hasClaim = tokenTask.result?.claims?.get("admin") == true
                    db.collection("users").document(u.uid).get()
                        .addOnSuccessListener { snap ->
                            val plan = if (snap.getString("plan") == "vip") UserPlan.VIP else UserPlan.FREE
                            val vipUntil = snap.getTimestamp("vipUntil")?.toDate()?.time
                            val profile = UserProfile(
                                uid = u.uid,
                                email = u.email.orEmpty(),
                                username = snap.getString("username") ?: u.displayName.orEmpty(),
                                photoUrl = snap.getString("photoUrl"),
                                emailVerified = u.isEmailVerified,
                                level = (snap.getLong("level") ?: 1L).toInt(),
                                xp = snap.getLong("xp") ?: 0L,
                                plan = plan,
                                vipUntilMillis = vipUntil,
                                disabled = snap.getBoolean("disabled") == true,
                                unlocksToday = (snap.getLong("unlocksToday") ?: 0L).toInt(),
                                isAdmin = false
                            )
                            if (hasClaim) {
                                db.collection("admins").document(u.uid).get()
                                    .addOnSuccessListener { adminDoc ->
                                        trySend(profile.copy(isAdmin = adminDoc.exists()))
                                    }
                                    .addOnFailureListener {
                                        trySend(profile)
                                    }
                            } else {
                                trySend(profile)
                            }
                        }
                        .addOnFailureListener {
                            trySend(
                                UserProfile(
                                    uid = u.uid,
                                    email = u.email.orEmpty(),
                                    username = u.displayName.orEmpty(),
                                    emailVerified = u.isEmailVerified
                                )
                            )
                        }
                }
            }
        }
        auth.addAuthStateListener(listener)
        awaitClose { auth.removeAuthStateListener(listener) }
    }

    override suspend fun signIn(email: String, password: String): Result<UserProfile> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfiguredError
        val auth = FirebaseAuth.getInstance()
        val result = auth.signInWithEmailAndPassword(email.trim(), password).await()
        val user = result.user ?: error("Sign in failed.")
        val snap = FirebaseFirestore.getInstance().collection("users").document(user.uid).get().await()
        UserProfile(
            uid = user.uid,
            email = user.email.orEmpty(),
            username = snap.getString("username") ?: user.displayName.orEmpty(),
            emailVerified = user.isEmailVerified,
            level = (snap.getLong("level") ?: 1L).toInt(),
            xp = snap.getLong("xp") ?: 0L,
            plan = if (snap.getString("plan") == "vip") UserPlan.VIP else UserPlan.FREE,
            vipUntilMillis = snap.getTimestamp("vipUntil")?.toDate()?.time,
            disabled = snap.getBoolean("disabled") == true,
            unlocksToday = (snap.getLong("unlocksToday") ?: 0L).toInt()
        )
    }

    override suspend fun register(email: String, password: String, username: String): Result<UserProfile> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfiguredError
        val auth = FirebaseAuth.getInstance()
        val result = auth.createUserWithEmailAndPassword(email.trim(), password).await()
        val user = result.user ?: error("Registration failed.")
        val doc = mapOf(
            "email" to email.trim(),
            "username" to username.trim(),
            "photoUrl" to null,
            "level" to 1,
            "xp" to 0,
            "plan" to "free",
            "vipUntil" to null,
            "createdAt" to com.google.firebase.Timestamp.now(),
            "disabled" to false,
            "unlocksToday" to 0,
            "unlocksDate" to LocalDate.now().toString(),
            "deviceHash" to "android"
        )
        FirebaseFirestore.getInstance().collection("users").document(user.uid).set(doc).await()
        user.sendEmailVerification().await()
        UserProfile(
            uid = user.uid,
            email = email.trim(),
            username = username.trim(),
            emailVerified = false
        )
    }

    override suspend fun sendPasswordReset(email: String): Result<Unit> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfiguredError
        FirebaseAuth.getInstance().sendPasswordResetEmail(email.trim()).await()
    }

    override suspend fun sendEmailVerification(): Result<Unit> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfiguredError
        val user = FirebaseAuth.getInstance().currentUser ?: error("Not signed in.")
        user.sendEmailVerification().await()
    }

    override suspend fun updateUsername(username: String): Result<Unit> = runCatching {
        if (!AppConfig.isFirebaseConfigured(context)) throw notConfiguredError
        val user = FirebaseAuth.getInstance().currentUser ?: error("Not signed in.")
        FirebaseFirestore.getInstance().collection("users").document(user.uid)
            .update("username", username.trim()).await()
    }

    override suspend fun signOut() {
        if (AppConfig.isFirebaseConfigured(context)) {
            FirebaseAuth.getInstance().signOut()
        }
    }
}
