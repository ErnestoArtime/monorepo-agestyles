"""Instrument the generated QA app only. A/B differs only by manifest handling of fontScale."""
from pathlib import Path
import re,sys
assert Path.cwd().as_posix().endswith('/apps/buyer-app/android')
manifest=Path('app/src/main/AndroidManifest.xml')
text=manifest.read_text()
assert 'android:networkSecurityConfig="@xml/qa_loopback"' in text
if sys.argv[1]=='control':
    [activity]=Path('app/src/main/java').rglob('MainActivity.kt')
    kt=activity.read_text()
    assert kt.count('super.onCreate(null)')==1 and 'override fun onConfigurationChanged(' not in kt
    kt=kt.replace('super.onCreate(null)', '''super.onCreate(null)
    android.util.Log.i("AG116Activity", "created:" + System.identityHashCode(this) + ":" + resources.configuration.fontScale)''')
    tail=kt.rfind('}')
    assert tail>0
    kt=kt[:tail]+'''
  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
    super.onConfigurationChanged(newConfig)
    android.util.Log.i("AG116Activity", "changed:" + System.identityHashCode(this) + ":" + newConfig.fontScale)
    com.facebook.react.uimanager.DisplayMetricsHolder.initDisplayMetrics(this)
    val context = (application as? com.facebook.react.ReactApplication)?.reactHost?.currentReactContext
    if (context?.hasActiveReactInstance() == true) {
      val metrics = com.facebook.react.uimanager.DisplayMetricsHolder.getDisplayMetricsWritableMap(newConfig.fontScale.toDouble())
      context.emitDeviceEvent("didUpdateDimensions", metrics)
    }
  }
''' +kt[tail:]
    activity.write_text(kt)
    # A test-only, nonvisual accessibility signal; no address or e-mail leaves the device.
    screen=Path('../../../packages/buyer-experience/src/routes/checkout.tsx')
    s=screen.read_text()
    anchor='accessibilityLabel={'+chr(96)+'Paso $'+'{stepIndex + 1} de 3: $'+'{STEP_LABELS[currentStep]}'+chr(96)+'}'
    assert s.count(anchor)==1
    s='import { useWindowDimensions as useLabDimensions } from "react-native";\n'+s
    s=s.replace('export default function CheckoutScreen() {','export default function CheckoutScreen() {\n  const labScale = useLabDimensions().fontScale;')
    screen.write_text(s.replace(anchor,anchor[:-1]+' + " AG116:" + Math.round(labScale*100) + ":" + Number(shippingAddress.address === "Calle QA 116") + ":" + Number(shippingAddress.city === "Playa") + ":" + Number(email === "")}'))
elif sys.argv[1]=='treatment':
    [tag]=[t for t in re.findall(r'<activity\s[^>]+>',text) if 'android:name=".MainActivity"' in t]
    [old]=re.findall(r'android:configChanges="([^"]+)"',tag)
    assert 'fontScale' not in old.split('|')
    manifest.write_text(text.replace(tag,tag.replace(old,old+'|fontScale')))
else:
    raise ValueError('unknown variant')
