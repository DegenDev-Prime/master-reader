package app.masterreader.appupdater

import android.content.ClipData
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.MessageDigest

/**
 * Android bridge for in-app APK updates: reports the device ABI, opens the
 * unknown-source permission screen and verifies a cached APK before handing
 * it to the package installer.
 */
class AppUpdaterModule : Module() {
  private val expectedAuthoritySuffix = ".FileSystemFileProvider"
  private val updateDirectoryName = "app-updates"

  private fun sha256Hex(bytes: ByteArray): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
    return digest.joinToString("") { byte -> (byte.toInt() and 0xff).toString(16).padStart(2, '0') }
  }

  private fun sha256Hex(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buffer = ByteArray(64 * 1024)
      while (true) {
        val read = input.read(buffer)
        if (read < 0) break
        digest.update(buffer, 0, read)
      }
    }
    return digest.digest().joinToString("") { byte ->
      (byte.toInt() and 0xff).toString(16).padStart(2, '0')
    }
  }

  private fun packageFlags(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      PackageManager.GET_SIGNING_CERTIFICATES
    } else {
      @Suppress("DEPRECATION")
      PackageManager.GET_SIGNATURES
    }

  private fun versionCode(info: PackageInfo): Long =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      info.longVersionCode
    } else {
      @Suppress("DEPRECATION")
      info.versionCode.toLong()
    }

  private fun signerDigests(info: PackageInfo): Set<String> {
    val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val signingInfo = info.signingInfo ?: return emptySet()
      if (signingInfo.hasMultipleSigners()) {
        signingInfo.apkContentsSigners
      } else {
        signingInfo.signingCertificateHistory
      }
    } else {
      @Suppress("DEPRECATION")
      info.signatures
    }
    return signatures?.map { sha256Hex(it.toByteArray()) }?.toSet() ?: emptySet()
  }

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

    AsyncFunction("installApk") { contentUri: String, expectedSha256: String, promise: Promise ->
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

      val uri = try {
        Uri.parse(contentUri)
      } catch (_: Exception) {
        null
      }
      val segments = uri?.pathSegments
      val fileName = segments?.getOrNull(2)
      if (
        uri == null ||
          uri.scheme != "content" ||
          uri.authority != "${context.packageName}$expectedAuthoritySuffix" ||
          segments == null ||
          segments.size != 3 ||
          segments[0] != "cached_expo_files" ||
          segments[1] != updateDirectoryName ||
          fileName == null ||
          !Regex("^[A-Za-z0-9_-][A-Za-z0-9._-]*\\.apk$").matches(fileName)
      ) {
        promise.reject("INVALID_URI", "The update file is not in the app update cache.", null)
        return@AsyncFunction
      }

      if (!Regex("^[0-9a-f]{64}$").matches(expectedSha256)) {
        promise.reject("INVALID_CHECKSUM", "The update checksum is missing.", null)
        return@AsyncFunction
      }

      val updateDirectory = File(context.cacheDir, updateDirectoryName)
      val apkFile = File(updateDirectory, fileName)
      val canonicalDirectory = try {
        updateDirectory.canonicalFile
      } catch (_: Exception) {
        null
      }
      val canonicalFile = try {
        apkFile.canonicalFile
      } catch (_: Exception) {
        null
      }
      if (
        canonicalDirectory == null ||
          canonicalFile == null ||
          canonicalFile.parentFile != canonicalDirectory ||
          !canonicalFile.isFile
      ) {
        promise.reject("MISSING_APK", "The update file is no longer available.", null)
        return@AsyncFunction
      }

      try {
        if (sha256Hex(canonicalFile) != expectedSha256) {
          promise.reject("CHECKSUM_MISMATCH", "The update file failed its integrity check.", null)
          return@AsyncFunction
        }

        val packageManager = context.packageManager
        val flags = packageFlags()
        val archiveInfo = packageManager.getPackageArchiveInfo(canonicalFile.absolutePath, flags)
        if (archiveInfo == null || archiveInfo.packageName != context.packageName) {
          promise.reject("PACKAGE_MISMATCH", "The update is not for this app.", null)
          return@AsyncFunction
        }
        val installedInfo = packageManager.getPackageInfo(context.packageName, flags)
        if (versionCode(archiveInfo) <= versionCode(installedInfo)) {
          promise.reject("VERSION_MISMATCH", "The update is not newer than the installed app.", null)
          return@AsyncFunction
        }
        val installedSigners = signerDigests(installedInfo)
        val archiveSigners = signerDigests(archiveInfo)
        if (installedSigners.isEmpty() || archiveSigners != installedSigners) {
          promise.reject("SIGNATURE_MISMATCH", "The update is not signed by the same key.", null)
          return@AsyncFunction
        }

        val intent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(uri, "application/vnd.android.package-archive")
          clipData = ClipData.newRawUri("apk", uri)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        if (intent.resolveActivity(packageManager) == null) {
          promise.reject("NO_INSTALLER", "No package installer is available.", null)
          return@AsyncFunction
        }
        context.startActivity(intent)
        promise.resolve(null)
      } catch (error: Exception) {
        promise.reject("INSTALL_FAILED", error.message ?: "Could not open the installer.", error)
      }
    }
  }
}
