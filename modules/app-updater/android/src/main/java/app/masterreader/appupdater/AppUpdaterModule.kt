package app.masterreader.appupdater

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Android bridge for in-app APK updates: reports the device ABI, opens the
 * unknown-source permission screen and hands a cached APK to the package
 * installer through the content URI supplied by expo-file-system.
 */
class AppUpdaterModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AppUpdater")

    Function("getSupportedAbis") { Build.SUPPORTED_ABIS.toList() }

    Function("canRequestPackageInstalls") {
      val context = appContext.reactContext ?: return@Function false
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.packageManager.canRequestPackageInstalls()
      } else {
        true
      }
    }

    Function("openInstallSettings") {
      val context = appContext.reactContext ?: return@Function false
      try {
        val intent = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:${context.packageName}"),
        ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        context.startActivity(intent)
        true
      } catch (_: Exception) {
        false
      }
    }

    AsyncFunction("installApk") { contentUri: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("NO_CONTEXT", "No Android context.", null)
        return@AsyncFunction
      }
      if (
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
          !context.packageManager.canRequestPackageInstalls()
      ) {
        promise.reject("INSTALL_PERMISSION", "Allow installs from this app first.", null)
        return@AsyncFunction
      }
      try {
        val intent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(Uri.parse(contentUri), "application/vnd.android.package-archive")
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        promise.resolve(null)
      } catch (error: Exception) {
        promise.reject("INSTALL_FAILED", error.message ?: "Could not open the installer.", error)
      }
    }
  }
}
