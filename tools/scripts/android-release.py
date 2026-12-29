#!/usr/bin/env python3
"""APK y OTA de producción de Tienda (buyer) y Negocio (business).

  android-release.py apk buyer|business
  android-release.py ota stage|verify|promote buyer|business [ID]
  android-release.py require buyer|business

Se ejecuta en el VPS, desde un checkout limpio con dependencias. Toda APK sale con OTA en el canal
de producción: la herramienta falla si no lo comprueba dentro del archivo firmado. Las claves viven
fuera del repositorio. Guía: docs/runbooks/AG-155-apk-y-ota.md
"""
import hashlib, json, os, pathlib, re, shutil, signal, subprocess, sys, time, urllib.request, zipfile

HOME = pathlib.Path.home()
REPO = pathlib.Path(__file__).resolve().parents[2]
UPDATES = pathlib.Path(os.environ.get("AGESTYLES_UPDATES_HOME", HOME / ".local/share/ag95-pilot.ML6BJcLz"))
OUTPUT = pathlib.Path(os.environ.get("AGESTYLES_ANDROID_OUTPUT", HOME / ".local/share/agestyles-android"))
SDK = pathlib.Path(os.environ.get("AGESTYLES_ANDROID_SDK", UPDATES / "sdk")).resolve()
ORIGIN = "https://updates.eav-labs.com"
API = "https://agestyles-api.eav-labs.com"
# Published certificates: another one could not be installed over the current app.
SIGNERS = {
    "business": "96ae756d4d3effe61d2c63109c3eceb7db7d7866d56b512711ffebd3bca33ccb",
    "buyer": "a58cfbf45b1ab1eac67ebef02c3cfba31830870681f8bf0f81f81c04cd119cba",
}

args = sys.argv[1:]
if len(args) == 2 and args[0] == "apk":
    action, app = args
elif len(args) in (3, 4) and args[0] == "ota" and args[1] in ("stage", "verify", "promote"):
    action, app = args[1:3]
elif len(args) == 2 and args[0] == "require":
    action, app = args
else:
    sys.exit(__doc__)
if app not in SIGNERS or (action in ("verify", "promote")) != (len(args) == 4):
    sys.exit(__doc__)

cwd = REPO / "apps" / f"{app}-app"
expo = json.loads((cwd / "app.json").read_text())["expo"]
version, code = expo["version"], expo["android"]["versionCode"]
name = f"AgeStyles-Negocio-{version}" if app == "business" else f"AgeStyles-{version}"
work = OUTPUT / name
work.mkdir(parents=True, exist_ok=True, mode=0o700)


def shell_env(path):
    out = subprocess.run(["bash", "-c", 'set -a; source "$1"; env -0', "_", path], check=True, capture_output=True, env={"HOME": str(HOME), "PATH": os.environ["PATH"]}).stdout
    pairs = (item.split("=", 1) for item in out.decode().split("\0") if "=" in item)
    return {k: v for k, v in pairs if k.startswith("AGESTYLES_")}


push = shell_env(HOME / f".config/agestyles-android-push/{app}-build.env")
key = next(
    line.partition("=")[2].strip().strip("\"'")
    for line in (HOME / "proyectos/monorepo-agestyles/.env.buyer-web").read_text().splitlines()
    if line.startswith("BUYER_WEB_MEDUSA_PUBLISHABLE_API_KEY=")
)
assert key.startswith("pk_")
env = {k: v for k, v in os.environ.items() if not k.startswith(("AG95_", "EXPO_PUBLIC_"))}
env.update(
    push,
    EXPO_NO_DOTENV="1", EXPO_NO_TELEMETRY="1", CI="1", NODE_ENV="production",
    ANDROID_HOME=str(SDK), ANDROID_SDK_ROOT=str(SDK),
    EXPO_PUBLIC_MEDUSA_URL=API + ("/negocio" if app == "business" else ""),
    EXPO_PUBLIC_BUYER_MEDUSA_URL=API,
    EXPO_PUBLIC_ADMIN_MEDUSA_URL=API + "/admin-app",
    EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY=key,
    EXPO_PUBLIC_MOBILE_CONFIG_URL=f"{ORIGIN}/{app}/config",
    AG95_CHANNEL="production", AG95_UPDATES_ORIGIN=ORIGIN,
)
env[f"AG95_{app.upper()}_CERTIFICATE"] = str(cwd / "ota-certificate.pem")


def run(command, where=cwd, capture=False, extra=None):
    return subprocess.run([str(c) for c in command], cwd=where, env={**env, **(extra or {})}, check=True, text=True, capture_output=capture).stdout


def source_runtime():
    out = run([cwd / "node_modules/.bin/expo-updates", "runtimeversion:resolve", "--platform", "android", "--workflow", "managed"], capture=True)
    return json.loads(out)["runtimeVersion"]


if action == "require":
    # The last step of every APK: those with an older one are asked to install it on opening the app.
    file = f"{name}-arm64-v8a.apk"
    url = f"https://descargas.eav-labs.com/releases/{file}"
    local = hashlib.sha256((work / file).read_bytes()).hexdigest()
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "agestyles-release"})) as served:
        assert hashlib.sha256(served.read()).hexdigest() == local, f"{url} no sirve la APK compilada"
    env["UPDATES_ROOT"] = str(UPDATES / "data")
    run(["node", "tools/scripts/updates-required.mjs", app, "apk", code, url, "--apply"], REPO)
    sys.exit()

if action != "apk":
    env.update(AG95_APK_RUNTIME=(work / "runtime").read_text().strip(), UPDATES_ROOT=str(UPDATES / "data"), AG95_PRIVATE_KEY=str(UPDATES / f"{app}.pem"))
    runtime = env["AG95_APK_RUNTIME"]
    if action == "stage":
        run(["node", "tools/scripts/updates-preview.mjs", app], REPO)
    else:
        if action == "promote":
            run(["node", "tools/scripts/updates-channel.mjs", "promote", app, runtime, args[3]], REPO)
        run(["node", "tools/scripts/updates-verify.mjs", app, runtime, args[3]], REPO)
    sys.exit()

signed = work / f"{name}-arm64-v8a.apk"
assert not signed.exists(), f"Ya existe {signed}: sube la versión en app.json"
android = cwd / "android"
assert not android.exists(), "Hay un proyecto nativo previo: consérvalo aparte antes de compilar"
runtime = source_runtime()
helpers = REPO / "tools/scripts/android"
try:
    run(["corepack", "pnpm", "exec", "expo", "prebuild", "--platform", "android", "--no-install"], extra={"NODE_OPTIONS": f"--require={helpers / 'expo-tar8.cjs'}"})
    firebase = json.loads((android / "app/google-services.json").read_text())
    package = f"com.eavlabs.agestyles.{app}lab"
    firebase_id = next(c["client_info"]["mobilesdk_app_id"] for c in firebase["client"] if c["client_info"]["android_client_info"]["package_name"] == package)
    assets = work / "assets"
    assets.mkdir(exist_ok=True)
    entry = run(["node", "-p", "require.resolve('expo-router/entry')"], capture=True).strip()
    bundle = work / "index.android.bundle"
    run(["corepack", "pnpm", "exec", "expo", "export:embed", "--platform", "android", "--dev", "false", "--entry-file", entry, "--bundle-output", bundle, "--assets-dest", assets, "--sourcemap-output", f"{bundle}.map", "--max-workers", "1"])
    # Gradle reuses that bundle instead of running Metro at the same time as the native build.
    copy_cli = work / "copy-cli.cjs"
    shutil.copyfile(helpers / "copy-cli.cjs", copy_cli)
    gradle = android / "app/build.gradle"
    text, count = re.subn(r'(?m)^    cliFile = new File\(\["node"[^\n]*$', f'    cliFile = new File("{copy_cli}")', gradle.read_text())
    assert count == 1, "No se identificó cliFile en el proyecto de Expo"
    gradle.write_text(text)
    (android / "local.properties").write_text(f"sdk.dir={SDK}\n")
    env["JAVA_TOOL_OPTIONS"] = "-XX:ActiveProcessorCount=2 -XX:+UseSerialGC -Djava.net.preferIPv4Stack=true"
    process = subprocess.Popen(
        ["./gradlew", ":app:assembleRelease", "--no-daemon", "--max-workers=1", "--build-cache", "--init-script", str(helpers / "native-memory.init.gradle"), "-PreactNativeArchitectures=arm64-v8a", "-Pkotlin.compiler.execution.strategy=in-process", "-Dorg.gradle.jvmargs=-Xmx1024m -XX:MaxMetaspaceSize=512m -Dfile.encoding=UTF-8", "-x", "lintVitalRelease"],
        cwd=android, env=env, start_new_session=True)
    while process.poll() is None:
        if shutil.disk_usage(REPO).free < 4 * 1024**3:
            os.killpg(process.pid, signal.SIGTERM)
            process.wait(timeout=20)
            sys.exit("Compilación detenida: quedan menos de 4 GiB de disco")
        time.sleep(1)
    if process.returncode:
        sys.exit(process.returncode)

    tools = SDK / "build-tools/35.0.0"
    signing = HOME / ".config" / f"agestyles-{app}-signing"
    aligned, candidate = work / "aligned.apk", work / "candidate.apk"
    run([tools / "zipalign", "-f", "-P", "16", "4", android / "app/build/outputs/apk/release/app-release.apk", aligned])
    run([tools / "apksigner", "sign", "--ks", signing / f"{app}-lab.p12", "--ks-type", "PKCS12", "--ks-pass", f"file:{signing / 'password'}", "--out", candidate, aligned])
    assert SIGNERS[app] in run([tools / "apksigner", "verify", "--print-certs", candidate], capture=True).lower(), "Firma distinta de la publicada"
    run([tools / "zipalign", "-c", "-P", "16", "4", candidate])
    badging = run([tools / "aapt", "dump", "badging", candidate], capture=True)
    assert f"name='{package}' versionCode='{code}' versionName='{version}'" in badging and "native-code: 'arm64-v8a'" in badging
    assert firebase_id in run([tools / "aapt", "dump", "--values", "resources", candidate], capture=True), "Falta Firebase"
    manifest = run([tools / "aapt", "dump", "xmltree", candidate, "AndroidManifest.xml"], capture=True)
    with zipfile.ZipFile(candidate) as archive:
        embedded = archive.read("assets/index.android.bundle")
        config = json.loads(archive.read("assets/app.config"))
        assert archive.read("assets/fingerprint").decode().strip() == runtime, "La huella de la APK no coincide con la del código: no recibiría OTA"
        assert not any(n.endswith((".p12", ".jks", ".keystore")) or "firebase-adminsdk" in n for n in archive.namelist())
    updates = config["updates"]
    assert updates["enabled"] and updates["url"] == f"{ORIGIN}/{app}/manifest" and updates["requestHeaders"]["expo-channel-name"] == "production", "APK sin OTA de producción"
    assert updates["url"] in manifest and "BEGIN CERTIFICATE" in manifest, "El manifiesto nativo no lleva la OTA firmada"
    for value in (API, key, f"{ORIGIN}/{app}/config"):
        assert value.encode() in embedded, "Falta la configuración de red"
    assert b"/pilot/" not in embedded, "Quedan referencias al piloto"
    assert push[f"AGESTYLES_{app.upper()}_EAS_PROJECT_ID"] in json.dumps(config), "Falta el proyecto de Expo"
    (work / "runtime").write_text(runtime)
    candidate.rename(signed)
    print(f"LISTA {signed}\n  código {code} · huella {runtime} · canal production", flush=True)
finally:
    shutil.rmtree(android, ignore_errors=True)
    for leftover in ("aligned.apk", "candidate.apk", "candidate.apk.idsig"):
        (work / leftover).unlink(missing_ok=True)
