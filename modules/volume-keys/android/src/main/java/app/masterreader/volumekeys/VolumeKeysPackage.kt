package app.masterreader.volumekeys

import android.content.Context
import android.view.KeyEvent
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityHandler

/**
 * Autolinked via the `*Package.kt` class scan. Its handler is registered in
 * Expo's ReactActivityDelegateWrapper and receives every activity key event.
 */
class VolumeKeysPackage : Package {
  override fun createReactActivityHandlers(activityContext: Context): List<ReactActivityHandler> =
    listOf(
      object : ReactActivityHandler {
        override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean =
          VolumeKeysModule.instance?.handleKeyEvent(keyCode, event) ?: false

        override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean =
          VolumeKeysModule.instance?.handleKeyEvent(keyCode, event) ?: false
      },
    )
}
