"""AG-116: only a new Android AVD with airplane mode and a private adb reverse."""
import sys, json, re, subprocess, time, unicodedata, urllib.request, xml.etree.ElementTree as ET
from pathlib import Path
mode=sys.argv[1]
assert mode in ['control','treatment','checkout']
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
            bounds(n)[3]>bounds(n)[1] and (not edit or n.get('class')=='android.widget.EditText')]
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
        # Locate the actual combobox even when the checkout header changes height.
        for _ in range(3):
            candidates=[n for n in tree() if 'municipio' in label(n)
                        and n.get('class') in ('android.view.View','android.widget.EditText')]
            assert candidates, 'Falta el selector de municipio'
            field=max(candidates,key=lambda n: bounds(n)[1])
            # The keyboard and pinned footer can clip the accessibility bounds.
            # Scroll the form first instead of touching a different field underneath.
            if bounds(field)[1]>1350 or bounds(field)[3]<=bounds(field)[1]:
                sh('input','swipe','480','1380','480','762','550')
                time.sleep(1)
                continue
            tap(field)
            if any('sugerencias' in label(n) or ('municipio' in label(n) and n.get('focused')=='true') for n in tree()):
                break
        else:
            capture('municipio-foco-tactil')
            print("Foco táctil no confirmado. Probando Tab desde la calle.",flush=True)
            tap(locate('calle qa 116',True))
            sh('input','keyevent','KEYCODE_TAB')
            time.sleep(1)
            capture('municipio-foco-tab')
            focused=[(n.get('class'),bounds(n)) for n in tree() if n.get('focused')=='true']
            print("Foco tras Tab:",focused,flush=True)
            assert any('sugerencias' in label(n) or ('municipio' in label(n) and n.get('focused')=='true') for n in tree()), 'No se abrió el selector de municipios con Tab'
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
    Path('capturas',mode+'-'+name+'.png').write_bytes(png)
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
    expected='ag116:'+str(round(float(value)*100))+':1:1:1'
    if not any(expected in label(n) for n in ns):
        failures.append('No coincide '+expected+' con '+str([label(n) for n in ns if 'ag116:' in label(n)]))
        print('FAIL',failures[-1],flush=True)
    assert counts()["cart"]==1 and counts()["rejected_writes"]==0, 'Se recreó la cesta o hubo un envío'
    if not failures: print('PASS: dirección y municipio editables intactos a '+value+'; sin envío',flush=True)
assert sh('getprop','ro.kernel.qemu')=='1'
assert sh('settings','get','global','airplane_mode_on')=='1'
assert sh('pm','path',PKG).startswith('package:')
assert counts()==dict(cart=0,catalog=0,rejected_writes=0)
Path('capturas').mkdir(exist_ok=True)
def events():
    data=adb('logcat','-d','-v','raw','--pid='+pid,'AG116Activity:I','*:S')
    rows=[line for line in data.splitlines() if re.fullmatch(r'(created|changed):[0-9]+:[.0-9]+',line.strip())]
    print(mode, 'lifecycle:',rows,flush=True)
    return rows
failures=[]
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
    time.sleep(3)
    capture('04-entrega')
    if mode=='checkout':
        def press(pattern):
            for _ in range(6):
                try:
                    node=locate(pattern,attempts=1)
                except AssertionError:
                    sh('input','swipe','510','1660','510','750','480')
                    continue
                tap(node)
                return
            raise AssertionError('No se encontró '+pattern)
        locate('calle qa 116')
        press('continuar')
        time.sleep(2)
        press('envio a2')
        press('envio b2')
        capture('05-dos-envios')
        press('ir al pago')
        time.sleep(2)
        press('pago manual')
        capture('06-pago-manual')
        press('realizar pedido')
        locate('pedido confirmado',attempts=6)
        capture('07-confirmacion')
        with urllib.request.urlopen('http://127.0.0.1:19081/__sequence',timeout=3) as r:
            steps=json.load(r)
        assert steps[:1]==['address'] and set(steps[1:3])=={'so_A2','so_B2'}
        assert steps[3:]==['collection','manual','complete'] and counts()['rejected_writes']==0
        print('PASS: Android 3+1, dos envíos, pago manual y confirmación simulados, 212 USD')
        sys.exit(0)
    enter('direccion|calle, numero','Calle QA 116')
    enter('municipio','Playa')
    capture('municipio-entrada')
    # The strict picker accepts an exact municipality on blur.
    tap(locate('direccion|calle qa 116',True))
    if 'mInputShown=true' in sh('dumpsys','input_method'): sh('input','keyevent','KEYCODE_BACK')
    time.sleep(2)
    before=counts()
    assert before['cart']==1 and before['catalog']>=1 and before['rejected_writes']==0, before
    check_form('1.0')
    first=events()
    assert len([x for x in first if x.startswith('created:')])==1
    for value in ['1.15','1.30','1.50','1.00']:
        scale(value)
        trail=events()
        if mode=='control':
            capture('entrega-'+value)
            print('CONTROL: Activity recreada=',len([x for x in trail if x.startswith('created:')])>1,'catalogo visible=',any('meridian' in label(n) for n in tree()),flush=True)
            assert not failures, failures
            sys.exit(0)
        check_form(value)
        assert len([x for x in trail if x.startswith('created:')])==1, 'Activity recreada'
        assert any(x.startswith('changed:') and float(x.split(':')[2])==float(value) for x in trail)
    sh('input','keyevent','KEYCODE_BACK')
    time.sleep(2)
    locate('meridian a2')
    locate('meridian b2')
    locate('4 articulos')
    capture('05-carrito-final')
    assert counts()['cart']==1 and counts()['rejected_writes']==0
    assert not failures, failures
    print('PASS: carrito sintético Meridian 3+1 conservado, sin checkout enviado')
finally:
    if 'pid' in globals() and sh('pidof',PKG)==pid:
        print('Tráfico de la sesión sintética:',counts(),flush=True)
        print('Clases y posiciones de los controles de prueba:',[(n.get('class'),bounds(n),n.get('focused')) for n in tree() if 'municipio' in label(n) or 'playa' in label(n) or 'calle qa' in label(n)],flush=True)
        capture('ultimo-estado')
    if initial=='null': sh('settings','delete','system','font_scale')
    else: sh('settings','put','system','font_scale',initial)
