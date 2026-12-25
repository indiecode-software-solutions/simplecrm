# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Preserve stack trace line numbers and annotations required by Capacitor reflection
-keepattributes SourceFile,LineNumberTable,*Annotation*,Signature,InnerClasses,EnclosingMethod

# Keep all app classes and custom Capacitor plugins
-keep class com.capoasis.crm.** { *; }

# Keep Capacitor core, official plugins, and Cordova compatibility layer
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.** { *; }
-keep class org.apache.cordova.** { *; }

# Keep any @CapacitorPlugin / Plugin subclass and reflected callback methods
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
    @android.webkit.JavascriptInterface <methods>;
}

# Keep Play In-App Updates and Firebase Messaging runtime classes
-keep class com.google.android.play.core.** { *; }
-keep class com.google.firebase.** { *; }
-dontwarn com.google.firebase.ktx.Firebase
