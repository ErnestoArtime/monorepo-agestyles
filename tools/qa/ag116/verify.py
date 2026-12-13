"""AG-116: only a new Android AVD with airplane mode and a private adb reverse."""
import json, re, subprocess, time, unicodedata, urllib.request, xml.etree.ElementTree as ET
from pathlib import Path
SERIAL='emulator-5554'
PKG='com.eavlabs.agestyles.buyerlab'
def adb(*args, raw=False):
    data=subprocess.check_output(['adb','-s',SERIAL,*map(str,args)], timeout=25)
    return data if raw else data.decode().strip()
def sh(*args): return adb('shell',*args)
def norm(s):
    return ''.join(ch for ch in unicodedata.normalize('NFKD',s.lower()) if not unicodedata.combining(ch))
def counts():
    with urllib.request.urlopen('http://127.0.0.1:19081/__counts',timeout=3) as r: return json.load(r)
def bounds(n): return list(map(int,re.findall(r'\d+',n.get('bounds',''))))
def tree():
    for _ in range(3):
        try:
            sh('uiautomator','dump','/data/local/tmp/ag116.xml')
            nodes=ET.fromstring(adb('exec-out','cat','/data/local/tmp/ag116.xml',raw=True)).iter('node')
            return [n for n in nodes if n.get('package')==PKG and len(bounds(n))==4]
        except (ET.ParseError,subprocess.CalledProcessError): time.sleep(1)
    raise RuntimeError('No valid UI tree')
def label(n): return norm(n.get('text','')+' '+n.get('content-desc',''))
def locate(pattern,edit=False,attempts=4):
    for _ in range(attempts):
        nodes=tree()
        ns=[n for n in nodes if re.search(pattern,label(n)) and
            (not edit or n.get('class')=='android.widget.EditText')]
        if ns:
            return max(ns,key=lambda n: (n.get('clickable')=='true',bounds(n)[1]))
        time.sleep(1)
    raise AssertionError('No se encontró '+pattern)
def tap(n):
    l,t,r,b=bounds(n)
    assert r>l and b>t
    sh('input','tap',(l+r)//2,(t+b)//2)
    time.sleep(1)
def enter(pattern,value):
    if pattern=='municipio':
        # React Native marks its TextInput as role=combobox on Android.
        targets=[n for n in tree() if 'municipio' in label(n) and n.get('class')!='android.widget.TextView']
        if targets:
            tap(max(targets,key=lambda n:bounds(n)[1]))
        else:
            # On the fixed Pixel 6 1080x2340, locate the visible field under its label.
            l,t,r,b=bounds(locate('municipio de la habana'))
            assert 990<b<1650
            sh('input','tap','470',b+70)
            time.sleep(1)
    else:
        tap(locate(pattern,True))
    sh('input','text',value.replace(' ','%s'))
    time.sleep(0.7)
    if 'mInputShown=true' in sh('dumpsys','input_method'):
        sh('input','keyevent','KEYCODE_BACK')
        time.sleep(1)
def verify_process():
    assert sh('pidof',PKG)==pid
    assert any('mCurrentFocus=' in l and PKG+'/' in l for l in sh('dumpsys','window').splitlines())
    assert sh('settings','get','global','airplane_mode_on')=='1'
def capture(name):
    verify_process()
    png=adb('exec-out','screencap','-p',raw=True)
    assert png.startswith(b'\x89PNG') and len(png)>10000
    Path('capturas',name+'.png').write_bytes(png)
def scale(value):
    sh('settings','put','system','font_scale',value)
    time.sleep(4)
    assert float(sh('settings','get','system','font_scale'))==float(value)
def check_form(value):
    verify_process()
    capture('entrega-'+value)
    ns=tree()
    editable=[norm(n.get('text','')).strip() for n in ns if n.get('class')=='android.widget.EditText']
    assert 'calle qa 116' in editable, 'Calle de prueba ausente a '+value
    assert not any('sugerencias' in label(n) for n in ns), 'Cerrar sugerencias del municipio'
    # The combobox can map to a generic View or Button, not only EditText.
    assert any(re.search(r'\bplaya\b',label(n)) for n in ns), 'Municipio ausente a '+value
    assert counts()["cart"]==1 and counts()["rejected_writes"]==0, 'Se recreó la cesta o hubo un envío'
    print('PASS: dirección y municipio editables intactos a '+value+'; sin envío',flush=True)
assert sh('getprop','ro.kernel.qemu')=='1'
assert sh('settings','get','global','airplane_mode_on')=='1'
assert sh('pm','path',PKG).startswith('package:')
assert counts()==dict(cart=0,catalog=0,rejected_writes=0)
Path('capturas').mkdir()
initial=sh('settings','get','system','font_scale')
try:
    scale('1.0')
    sh('settings','put','secure','show_ime_with_hard_keyboard','0')
    sh('am','start','-W','-n',PKG+'/.MainActivity')
    time.sleep(8)
    pid=sh('pidof',PKG)
    assert pid.isnumeric()
    capture('01-catalogo')
    print('Tráfico de Tienda a la API de prueba:',counts(),flush=True)
    assert counts()['catalog']>=1 and counts()['cart']==1, 'Sin conexión real de la app al fixture'
    for attempt in range(4):
        if any('meridian' in label(n) for n in tree()): break
        sh('input','swipe','505','1540','505','850','500')
    locate('meridian')
    capture('02-meridian')
    tap(locate(r'\bcarrito\b'))
    locate('meridian a2')
    locate('meridian b2')
    locate('4 articulos')
    capture('03-carrito')
    tap(locate('ir a pagar'))
    capture('04-entrega')
    enter('direccion|calle, numero','Calle QA 116')
    enter('municipio','Playa')
    capture('municipio-entrada')
    # The strict picker accepts an exact municipality on blur.
    tap(locate('direccion|calle qa 116',True))
    if 'mInputShown=true' in sh('dumpsys','input_method'): sh('input','keyevent','KEYCODE_BACK')
    time.sleep(2)
    before=counts()
    assert before['cart']==1 and before['catalog']>=1 and before['rejected_writes']==0, before
    for value in ['1.0','1.15','1.30','1.50','1.00']:
        scale(value)
        check_form(value)
    sh('input','keyevent','KEYCODE_BACK')
    time.sleep(2)
    locate('meridian a2')
    locate('meridian b2')
    locate('4 articulos')
    capture('05-carrito-final')
    assert counts()['cart']==1 and counts()['rejected_writes']==0
    print('PASS: carrito sintético Meridian 3+1 conservado, sin checkout enviado')
finally:
    if 'pid' in globals() and sh('pidof',PKG)==pid:
        print('Tráfico de la sesión sintética:',counts(),flush=True)
        print('Clases y posiciones de los controles de prueba:',[(n.get('class'),bounds(n),n.get('focused')) for n in tree() if 'municipio' in label(n) or 'playa' in label(n) or 'calle qa' in label(n)],flush=True)
        capture('ultimo-estado')
    if initial=='null': sh('settings','delete','system','font_scale')
    else: sh('settings','put','system','font_scale',initial)
