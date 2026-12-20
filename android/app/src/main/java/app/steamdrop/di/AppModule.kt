package app.steamdrop.di

import app.steamdrop.data.repository.FirebaseAdminRepository
import app.steamdrop.data.repository.FirebaseAuthRepository
import app.steamdrop.data.repository.FirebaseDropRepository
import app.steamdrop.domain.repository.AdminRepository
import app.steamdrop.domain.repository.AuthRepository
import app.steamdrop.domain.repository.DropRepository
import app.steamdrop.domain.usecase.EvaluateUnlockEligibilityUseCase
import dagger.Binds
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
abstract class RepositoryModule {
    @Binds
    @Singleton
    abstract fun bindAuthRepository(impl: FirebaseAuthRepository): AuthRepository

    @Binds
    @Singleton
    abstract fun bindDropRepository(impl: FirebaseDropRepository): DropRepository

    @Binds
    @Singleton
    abstract fun bindAdminRepository(impl: FirebaseAdminRepository): AdminRepository
}

@Module
@InstallIn(SingletonComponent::class)
object UseCaseModule {
    @Provides
    @Singleton
    fun provideEvaluateUnlockEligibilityUseCase(): EvaluateUnlockEligibilityUseCase {
        return EvaluateUnlockEligibilityUseCase()
    }
}
