"""AG343 native Negocio diagnostics on the same guarded x86_64 lab AVD."""
import json
import os
from pathlib import Path
import re
import subprocess
import time
import unicodedata
import xml.etree.ElementTree as ET
from metrics import startup,total_pss_kib,frames,frame_shape

ROOT=Path(os.environ["AG330_ROOT"])
PKG="com.eavlabs.agestyles.businesslab"
ADB=ROOT/"sdk/platform-tools/adb"
RESULT=ROOT/"evidence"/"business"
report={"synthetic":True,"source_sha":os.environ["GITHUB_SHA"],"samples":[],"stages":[]}

def run(*args,raw=False,check=True,timeout=30):
    p=subprocess.run([str(ADB),"-s","emulator-5554",*map(str,args)],
                     capture_output=True,check=check,timeout=timeout)
    return p.stdout if raw else p.stdout.decode().strip()

def sh(*args,**kwargs): return run("shell",*args,**kwargs)
def save():
    (RESULT/"report.json").write_text(json.dumps(report,indent=2))
def step(name, fn):
    started=time.monotonic()
    try:
        result=fn()
    except Exception as exc:
        report["stages"].append({"stage":name,"ok":False,"error":type(exc).__name__})
        save(); raise
    report["stages"].append({"stage":name,"ok":True,"ms":round((time.monotonic()-started)*1000)})
    save(); return result

def guard():
    assert os.environ["RUNNER_ENVIRONMENT"]=="github-hosted"
    assert os.environ["GITHUB_REPOSITORY"]=="ErnestoArtime/monorepo-agestyles"
    assert os.environ["AGESTYLES_CI_DISPOSABLE"]=="true"
    assert re.fullmatch(r"/tmp/ag330\.[A-Za-z0-9]+",str(ROOT))
    subprocess.run(["bash","-c","source tools/performance/android-pilot/preflight.sh && isolated"],
                   capture_output=True,check=True,timeout=45)
    assert sh("pm","path",PKG).startswith("package:")

def norm(value):
    return "".join(c for c in unicodedata.normalize("NFKD",value) if not unicodedata.combining(c)).casefold()
def text(n): return norm(n.get("text","")+" "+n.get("content-desc","")).strip()
def nodes():
    sh("uiautomator","dump","/data/local/tmp/ag343.xml")
    try:
        raw=run("exec-out","cat","/data/local/tmp/ag343.xml",raw=True)
        return [n for n in ET.fromstring(raw).iter("node") if n.get("package")==PKG
                and len(re.findall(r"\d+",n.get("bounds","")))==4]
    finally:
        sh("rm","-f","/data/local/tmp/ag343.xml",check=False)
def wait(fn,seconds=45):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        found=fn(nodes())
        if found: return found
        time.sleep(.2)
    raise AssertionError("expected visible synthetic UI absent")
def matching(ns,label,exact=False):
    target=norm(label)
    return [n for n in ns if (text(n)==target if exact else target in text(n))]
def tap(n):
    x1,y1,x2,y2=map(int,re.findall(r"\d+",n.get("bounds","")))
    assert x2>x1 and y2>y1
    sh("input","tap",(x1+x2)//2,(y1+y2)//2)
def click(label,bottom=False):
    choices=wait(lambda ns:matching(ns,label))
    def y(n): return int(re.findall(r"\d+",n.get("bounds",""))[1])
    tap(max(choices,key=y) if bottom else min(choices,key=y))
def foreground():
    assert sh("pidof",PKG,check=False).isdecimal()
    assert any("mCurrentFocus=" in l and PKG+"/" in l for l in sh("dumpsys","window").splitlines())
def screenshot(name):
    foreground()
    # No screenshots while a credential input is visible (even masked).
    ns=nodes()
    assert not matching(ns,"Correo del equipo") and not matching(ns,"Contraseña")
    png=run("exec-out","screencap","-p",raw=True)
    assert png.startswith(b"\x89PNG") and len(png)>10000
    (RESULT/(name+".png")).write_bytes(png)
def cold(label):
    guard()
    sh("am","force-stop",PKG)
    assert not sh("pidof",PKG,check=False)
    t=time.monotonic()
    stat=startup(sh("am","start","-W","-n",PKG+"/.MainActivity"))
    assert stat["launch_state"] in (None,"COLD")
    wait(lambda ns:matching(ns,"Correo del equipo"))
    elapsed=round((time.monotonic()-t)*1000)
    foreground();time.sleep(2)
    stat.update({"profile":label,"login_screen_upper_bound_ms":elapsed,
                 "pss_kib":total_pss_kib(sh("dumpsys","meminfo",PKG))})
    report["samples"].append(stat);save()
def fill(label, value):
    # Inputs are synthetic safe ASCII only. Never log values or command args.
    assert re.fullmatch(r"[a-zA-Z0-9@._-]+",value)
    field=wait(lambda ns:[n for n in matching(ns,label) if "EditText" in n.get("class","")])[0]
    tap(field);sh("input","text",value)
def login(email,password,store):
    before=time.monotonic()
    fill("Correo del equipo",email)
    fill("Contraseña",password)
    sh("input","keyevent","4")
    choices=wait(lambda ns:matching(ns,"Mantener mi sesión iniciada"))
    checked=[n for n in choices if n.get("checked")=="true"]
    assert checked,"Default remembered checkbox absent"
    tap(checked[0])
    wait(lambda ns:[n for n in matching(ns,"Mantener mi sesión iniciada")
                    if n.get("checked")=="false"])
    click("Continuar")
    end=time.monotonic()+60
    selected=False
    while time.monotonic()<end:
        ns=nodes()
        if not selected and matching(ns,"Elige una tienda"):
            choices=matching(ns,store)
            if choices:
                tap(choices[0]);selected=True
        if matching(ns,"Resumen") and matching(ns,"Inventario") and not matching(ns,"Correo del equipo"):
            foreground();break
        time.sleep(.25)
    else: raise AssertionError("Synthetic store did not initialize")
    report.setdefault("login_ui_bound_ms",[]).append(round((time.monotonic()-before)*1000))
    save()

def visible_names(ns,names):
    return {name for name in names if any(norm(name) in text(n) for n in ns)}
def search_product(names):
    click("Productos",bottom=True)
    wait(lambda ns:visible_names(ns,names))
    assert "Apex Pool Slides" in names and "Cityline Canvas High Top" in names
    fill("Nombre, talla, color o SKU","Apex")
    wait(lambda ns:visible_names(ns,["Apex Pool Slides"])
         and not visible_names(ns,["Cityline Canvas High Top"]))
    # Clear the four letters through the actual editable input, not a state mutation.
    for _ in range(4): sh("input","keyevent","67")
    sh("input","keyevent","4")
    wait(lambda ns:visible_names(ns,names))

def search_role_inventory():
    fill("Buscar en inventario","AGESTYLES-LAB-A2-COMMON-01")
    wait(lambda ns:matching(ns,"AGESTYLES-LAB-A2-COMMON-01")
         and any("EditText" not in n.get("class","")
                 for n in matching(ns,"AGESTYLES-LAB-A2-COMMON-01")))
    sh("input","keyevent","4")

def products(profile,names):
    click("Productos",bottom=True)
    wait(lambda ns:visible_names(ns,names))
    for _ in range(8):
        sh("input","swipe",520,680,520,1820,300)
    time.sleep(1)
    before=wait(lambda ns:visible_names(ns,names))
    screenshot(profile+"-products")
    sh("dumpsys","gfxinfo",PKG,"reset")
    for _ in range(8):
        sh("input","swipe",520,1820,520,680,430)
        time.sleep(.17)
    time.sleep(1)
    dump=sh("dumpsys","gfxinfo",PKG,"framestats")
    report[profile]={"frame_shape":frame_shape(dump)}
    save()
    after=visible_names(nodes(),names)
    assert after and before!=after,"Scroll did not expose different synthetic products"
    screenshot(profile+"-scrolled")
    report[profile].update({"visible_changed":True,"frames":frames(dump)})
    save()
def inventory(profile,markers):
    click("Inventario",bottom=True)
    wait(lambda ns:visible_names(ns,markers))
    screenshot(profile+"-inventory")
def profile(name,scale):
    for key in ("window_animation_scale","transition_animation_scale","animator_duration_scale"):
        sh("settings","put","global",key,scale)
        assert float(sh("settings","get","global",key))==float(scale)

def main():
    guard()
    assert sh("getprop","ro.build.version.sdk")=="36" and "x86_64" in sh("getprop","ro.product.cpu.abilist")
    role=json.loads((ROOT/"role-private.json").read_text())
    names=role["primary_products"]
    marks=role["primary_inventory"]
    assert len(names)>=5 and marks
    sh("cmd","uimode","night","no")
    sh("settings","put","system","font_scale","1.0")
    profile("normal","1")
    assert sh("pm","clear",PKG)=="Success"
    for i in range(4):
        step("unauthenticated-cold-"+str(i),lambda:cold(str(i)))
    step("owner-login",lambda:login("seller@mercur.dev",os.environ["AGESTYLES_LAB_SEEDED_PASSWORD"],"Sole Society"))
    step("owner-products-search",lambda:search_product(names))
    step("owner-product-normal-scroll",lambda:products("normal",names))
    step("owner-inventory-read",lambda:inventory("owner",marks))
    step("reduced-motion",lambda:profile("reduced","0"))
    # Return through the actual bottom tabs; first visible set need not equal the normal trial.
    step("owner-product-reduced-scroll",lambda:products("reduced",names))
    sh("cmd","uimode","night","yes")
    sh("settings","put","system","font_scale","1.3")
    step("owner-dark-font-inventory",lambda:inventory("dark-font130",marks))
    sh("input","keyevent","4")
    step("back-foreground",foreground)
    assert sh("pm","clear",PKG)=="Success"
    step("restricted-role-cold",lambda:cold("restricted"))
    step("restricted-role-login",lambda:login(role["email"],role["password"],"AgeStyles Lab A2"))
    assert not [n for n in matching(nodes(),"Productos")
                if int(re.findall(r"\d+",n.get("bounds",""))[1])>1900],"Restricted role exposes product tab"
    step("restricted-inventory-read",lambda:inventory("restricted",role["a2_inventory"]))
    step("restricted-inventory-search",search_role_inventory)
    guard()
if __name__=="__main__":
    RESULT.mkdir(exist_ok=False)
    try:
        main()
        report["ok"]=True
    except Exception as exc:
        report["ok"]=False;report["error"]=type(exc).__name__
        print("Native Negocio failed:",type(exc).__name__)
    finally:
        try:
            sh("am","force-stop",PKG,check=False)
            sh("pm","clear",PKG,check=False)
            sh("rm","-f","/data/local/tmp/ag343.xml",check=False)
        except Exception:
            report["ok"]=False
        save()
    raise SystemExit(0 if report["ok"] else 1)
