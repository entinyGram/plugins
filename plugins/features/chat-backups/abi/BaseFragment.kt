// Compile only. The host provides this class. Never include it in the DEX.
package org.telegram.ui.ActionBar
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.view.View

open class BaseFragment {
    @JvmField var fragmentView: View? = null
    open fun createView(context: Context): View = error("stub")
    open fun onActivityResultFragment(requestCode: Int, resultCode: Int, data: Intent?) {}
    open fun onFragmentDestroy() {}
    open fun onResume() {}
    fun finishFragment() {}
    fun getCurrentAccount(): Int = error("stub")
    fun getParentActivity(): Activity? = error("stub")
    fun presentFragment(fragment: BaseFragment): Boolean = error("stub")
    fun startActivityForResult(intent: Intent, requestCode: Int) {}
}
