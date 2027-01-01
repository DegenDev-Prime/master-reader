package app.masterreader.volumekeys

import android.view.KeyEvent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Forwards volume-up/down presses to JavaScript so the reader can turn
 * chapters. The key events reach this module through the Package's
 * ReactActivityHandler, which Expo's ReactActivityDelegateWrapper calls
 * before the default volume behaviour runs.
 *
 * `setEnabled(false)` (the default) leaves the keys to the system, so volume
 * only changes inside the reader when the user opts in via Settings.
 */
class VolumeKeysModule : Module() {
  companion object {
    private const val EVENT_NAME = "onVolumeKey"

    /** One instance shared with the Package's activity handler. */
    @JvmStatic
    var instance: VolumeKeysModule? = null
      private set
  }

  private val enabled = AtomicBoolean(false)
  private val keyDownSeen = AtomicBoolean(false)

  init {
    instance = this
  }

  override fun definition() = ModuleDefinition {
    Name("VolumeKeys")

    Events(EVENT_NAME)

    Function("setEnabled") { value: Boolean ->
      enabled.set(value)
    }

    Function("isEnabled") {
      enabled.get()
    }
  }

  /**
   * Called for every key event while the activity is alive. Consumes volume
   * keys (returns true) only while enabled, and only once per physical press:
   * Android sends repeated ACTION_DOWN events while held.
   */
  fun handleKeyEvent(keyCode: Int, event: KeyEvent?): Boolean {
    if (!enabled.get()) return false
    if (keyCode != KeyEvent.KEYCODE_VOLUME_UP && keyCode != KeyEvent.KEYCODE_VOLUME_DOWN) return false

    return when (event?.action) {
      KeyEvent.ACTION_DOWN -> {
        if (event.repeatCount == 0) {
          keyDownSeen.set(true)
        }
        // Consume every event while enabled so holding a key never changes
        // system volume; only the first press of each stroke is reported.
        true
      }
      KeyEvent.ACTION_UP -> {
        val wasPress = keyDownSeen.compareAndSet(true, false)
        if (wasPress) {
          sendEvent(
            EVENT_NAME,
            mapOf("direction" to if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) "up" else "down"),
          )
        }
        true
      }
      else -> true
    }
  }
}
