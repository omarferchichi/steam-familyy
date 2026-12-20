package app.steamdrop.domain.usecase

import app.steamdrop.domain.model.AccessType
import app.steamdrop.domain.model.Drop
import app.steamdrop.domain.model.DropStatus
import app.steamdrop.domain.model.UserProfile

sealed class UnlockEligibility {
    data object LoginRequired : UnlockEligibility()
    data object EmailVerificationRequired : UnlockEligibility()
    data object AccountDisabled : UnlockEligibility()
    data object DropDisabled : UnlockEligibility()
    data object VipRequired : UnlockEligibility()
    data class DailyLimitReached(val limit: Int) : UnlockEligibility()
    data object InstantVipUnlock : UnlockEligibility()
    data object WatchAdRequired : UnlockEligibility()
}

/**
 * Pure domain decision engine for drop unlock UI state.
 * Final enforcement ALWAYS happens server-side in unlockDrop Cloud Function.
 */
class EvaluateUnlockEligibilityUseCase {
    operator fun invoke(
        user: UserProfile?,
        drop: Drop,
        dailyFreeLimit: Int,
        nowMillis: Long = System.currentTimeMillis()
    ): UnlockEligibility {
        if (drop.status != DropStatus.ACTIVE) return UnlockEligibility.DropDisabled
        if (user == null) return UnlockEligibility.LoginRequired
        if (user.disabled) return UnlockEligibility.AccountDisabled
        if (!user.emailVerified) return UnlockEligibility.EmailVerificationRequired

        val vipActive = user.isVipActive(nowMillis)
        if (vipActive) return UnlockEligibility.InstantVipUnlock
        if (drop.access == AccessType.VIP) return UnlockEligibility.VipRequired
        if (user.unlocksToday >= dailyFreeLimit) return UnlockEligibility.DailyLimitReached(dailyFreeLimit)
        return UnlockEligibility.WatchAdRequired
    }
}
