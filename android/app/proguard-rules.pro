# SteamDrop Release R8 Rules
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keep class app.steamdrop.domain.model.** { *; }
-keep class com.google.firebase.** { *; }
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**

# Strip verbose logs in release builds
-assumenosideeffects class android.util.Log {
    public static int d(...);
    public static int v(...);
    public static int i(...);
}
