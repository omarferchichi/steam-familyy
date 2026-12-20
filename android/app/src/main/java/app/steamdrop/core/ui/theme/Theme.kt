package app.steamdrop.core.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val DarkColors = darkColorScheme(
    primary = TealPrimary,
    onPrimary = Navy950,
    secondary = GoldVip,
    onSecondary = Navy950,
    background = Navy900,
    onBackground = Slate100,
    surface = Navy800,
    onSurface = Slate100,
    surfaceVariant = Navy850,
    onSurfaceVariant = Slate400,
    outline = Navy700,
    error = ReportRed,
    onError = Color.White,
)

private val LightColors = lightColorScheme(
    primary = TealDark,
    onPrimary = Color.White,
    secondary = GoldVip,
    onSecondary = Navy950,
    background = LightBg,
    onBackground = Navy900,
    surface = LightCard,
    onSurface = Navy900,
    surfaceVariant = Color(0xFFF1F5F9),
    onSurfaceVariant = Color(0xFF475569),
    outline = LightBorder,
    error = ReportRed,
    onError = Color.White,
)

@Composable
fun SteamDropTheme(
    darkTheme: Boolean = true,
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        content = content
    )
}
