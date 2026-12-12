# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# Add any project specific keep options here:

# OrangePOS printer Expo module and its native transport implementation.
-keep class com.orangepos.printer.** { *; }

# Android platform transport APIs are listed explicitly for the printer whitelist.
-keep class android.bluetooth.** { *; }
-keep class android.hardware.usb.** { *; }
-keep class java.net.Socket { *; }

# Native double-tone alert module, resolved by Expo module metadata.
-keep class com.orangepos.tone.** { *; }

# Mail implementations used by native/plugin integrations must remain intact.
-keep class javax.mail.** { *; }
-keep class com.sun.mail.** { *; }
