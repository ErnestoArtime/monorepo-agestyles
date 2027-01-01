package com.agestyles.priceshare

import android.content.ClipData
import android.content.Intent
import androidx.core.content.FileProvider
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class PriceShareModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AgeStylesPriceShare")

    AsyncFunction("share") { names: List<String>, text: String ->
      val activity = appContext.throwingActivity
      require(names.size in 1..30)
      val uris = ArrayList(names.map { name ->
        require(name.matches(Regex("age-photo-[0-9-]+[.]jpg")))
        val file = File(activity.cacheDir, name)
        require(file.isFile && file.canonicalFile.parentFile == activity.cacheDir.canonicalFile)
        FileProvider.getUriForFile(activity, activity.packageName + ".SharingFileProvider", file)
      })
      val streams = ClipData.newUri(activity.contentResolver, "Fotos", uris.first())
      uris.drop(1).forEach { streams.addItem(ClipData.Item(it)) }
      val intent = Intent(if (uris.size == 1) Intent.ACTION_SEND else Intent.ACTION_SEND_MULTIPLE).apply {
        type = "image/jpeg"
        clipData = streams
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (uris.size == 1) putExtra(Intent.EXTRA_STREAM, uris.first())
        else putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
        putExtra(Intent.EXTRA_TEXT, text)
      }
      activity.startActivity(Intent.createChooser(intent, "Compartir fotos y enlace"))
    }
  }
}
