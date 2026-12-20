package app.steamdrop.ui.navigation

import android.app.Activity
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.steamdrop.data.ads.RewardedAdManager
import app.steamdrop.data.billing.PlayBillingManager
import app.steamdrop.domain.model.AppRemoteConfig
import app.steamdrop.domain.model.Drop
import app.steamdrop.domain.model.UnlockedCredentials
import app.steamdrop.domain.model.UserProfile
import app.steamdrop.domain.repository.AuthRepository
import app.steamdrop.domain.repository.DropRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class MainViewModel @Inject constructor(
    private val authRepository: AuthRepository,
    private val dropRepository: DropRepository,
    private val rewardedAdManager: RewardedAdManager,
    private val billingManager: PlayBillingManager
) : ViewModel() {

    val user: StateFlow<UserProfile?> = authRepository.currentUser
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    val drops: StateFlow<List<Drop>> = dropRepository.observeActiveDrops()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val config: StateFlow<AppRemoteConfig> = dropRepository.observeConfig()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), AppRemoteConfig())

    val authError = MutableStateFlow<String?>(null)
    val detailStatus = MutableStateFlow<String?>(null)
    val unlockedCredentials = MutableStateFlow<Map<String, UnlockedCredentials>>(emptyMap())

    fun signIn(email: String, password: String, onSuccess: () -> Unit) {
        viewModelScope.launch {
            authError.value = null
            authRepository.signIn(email, password)
                .onSuccess { onSuccess() }
                .onFailure { authError.value = it.message ?: "Sign in failed." }
        }
    }

    fun register(email: String, password: String, username: String, onSuccess: () -> Unit) {
        viewModelScope.launch {
            authError.value = null
            authRepository.register(email, password, username)
                .onSuccess { onSuccess() }
                .onFailure { authError.value = it.message ?: "Registration failed." }
        }
    }

    fun sendPasswordReset(email: String) {
        viewModelScope.launch {
            authRepository.sendPasswordReset(email)
                .onSuccess { authError.value = "Password reset email sent." }
                .onFailure { authError.value = it.message ?: "Could not send reset email." }
        }
    }

    fun signOut() {
        viewModelScope.launch {
            authRepository.signOut()
            unlockedCredentials.value = emptyMap()
        }
    }

    fun startAdUnlock(activity: Activity, dropId: String) {
        viewModelScope.launch {
            detailStatus.value = "Preparing rewarded ad session..."
            dropRepository.startAdSession(dropId)
                .onSuccess { session ->
                    rewardedAdManager.showWithSsv(
                        activity = activity,
                        session = session,
                        onEarnedCallbackWaitForSsv = {
                            detailStatus.value = "Ad completed. Waiting for server SSV verification..."
                            viewModelScope.launch {
                                dropRepository.unlockDrop(dropId, session.txId)
                                    .onSuccess { creds ->
                                        unlockedCredentials.value = unlockedCredentials.value + (dropId to creds)
                                        detailStatus.value = null
                                    }
                                    .onFailure { err ->
                                        detailStatus.value = err.message ?: "SSV verification pending."
                                    }
                            }
                        },
                        onFailed = { msg ->
                            detailStatus.value = msg
                        }
                    )
                }
                .onFailure { err ->
                    detailStatus.value = err.message ?: "Unable to start ad session."
                }
        }
    }

    fun instantVipUnlock(dropId: String) {
        viewModelScope.launch {
            detailStatus.value = "Unlocking VIP drop..."
            dropRepository.unlockDrop(dropId, txId = null)
                .onSuccess { creds ->
                    unlockedCredentials.value = unlockedCredentials.value + (dropId to creds)
                    detailStatus.value = null
                }
                .onFailure { err ->
                    detailStatus.value = err.message ?: "VIP unlock failed."
                }
        }
    }

    fun toggleLike(dropId: String) {
        viewModelScope.launch {
            dropRepository.toggleLike(dropId)
        }
    }

    fun reportDrop(dropId: String, reason: String) {
        viewModelScope.launch {
            dropRepository.reportDrop(dropId, reason)
                .onSuccess { detailStatus.value = "Report submitted." }
                .onFailure { detailStatus.value = it.message }
        }
    }

    fun subscribeVip(activity: Activity, productId: String) {
        billingManager.launchVipPurchase(activity, productId) { msg ->
            detailStatus.value = msg
        }
    }
}
