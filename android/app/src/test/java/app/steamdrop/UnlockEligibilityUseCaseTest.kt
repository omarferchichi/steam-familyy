package app.steamdrop

import app.steamdrop.domain.model.AccessType
import app.steamdrop.domain.model.Drop
import app.steamdrop.domain.model.DropStatus
import app.steamdrop.domain.model.UserPlan
import app.steamdrop.domain.model.UserProfile
import app.steamdrop.domain.usecase.EvaluateUnlockEligibilityUseCase
import app.steamdrop.domain.usecase.UnlockEligibility
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class UnlockEligibilityUseCaseTest {

    private val useCase = EvaluateUnlockEligibilityUseCase()
    private val freeDrop = Drop(id = "d1", title = "Free Pack", access = AccessType.FREE, status = DropStatus.ACTIVE)
    private val vipDrop = Drop(id = "d2", title = "VIP Pack", access = AccessType.VIP, status = DropStatus.ACTIVE)
    private val now = 1_700_000_000_000L

    @Test
    fun anonymousUser_requiresLogin() {
        assertEquals(UnlockEligibility.LoginRequired, useCase(null, freeDrop, 5, now))
    }

    @Test
    fun unverifiedUser_requiresEmailVerification() {
        val user = UserProfile(uid = "u1", emailVerified = false, plan = UserPlan.FREE)
        assertEquals(UnlockEligibility.EmailVerificationRequired, useCase(user, freeDrop, 5, now))
    }

    @Test
    fun freeVerifiedUser_onFreeDrop_requiresRewardedAd() {
        val user = UserProfile(uid = "u1", emailVerified = true, plan = UserPlan.FREE, unlocksToday = 2)
        assertEquals(UnlockEligibility.WatchAdRequired, useCase(user, freeDrop, 5, now))
    }

    @Test
    fun freeVerifiedUser_atDailyLimit_isBlocked() {
        val user = UserProfile(uid = "u1", emailVerified = true, plan = UserPlan.FREE, unlocksToday = 5)
        val result = useCase(user, freeDrop, 5, now)
        assertTrue(result is UnlockEligibility.DailyLimitReached)
    }

    @Test
    fun freeVerifiedUser_onVipDrop_requiresVip() {
        val user = UserProfile(uid = "u1", emailVerified = true, plan = UserPlan.FREE)
        assertEquals(UnlockEligibility.VipRequired, useCase(user, vipDrop, 5, now))
    }

    @Test
    fun activeVipUser_unlocksVipDropInstantly() {
        val user = UserProfile(uid = "u1", emailVerified = true, plan = UserPlan.VIP, vipUntilMillis = now + 86_400_000L)
        assertEquals(UnlockEligibility.InstantVipUnlock, useCase(user, vipDrop, 5, now))
    }

    @Test
    fun expiredVipUser_isTreatedAsFree() {
        val user = UserProfile(uid = "u1", emailVerified = true, plan = UserPlan.VIP, vipUntilMillis = now - 1000L)
        assertEquals(UnlockEligibility.VipRequired, useCase(user, vipDrop, 5, now))
    }

    @Test
    fun disabledUser_isBlocked() {
        val user = UserProfile(uid = "u1", emailVerified = true, disabled = true)
        assertEquals(UnlockEligibility.AccountDisabled, useCase(user, freeDrop, 5, now))
    }
}
