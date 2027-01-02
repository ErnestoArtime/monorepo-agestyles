"""AG355: exact AG343 role oracle against the already seeded disposable common CI API.
No emulator, APK, production endpoint, token trace, or commercial mutation.
"""
from contextlib import ExitStack
import json
import errno
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import tempfile
import time
from urllib.parse import urlsplit
import role_fixture as role

def check_environment():
    assert os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted"
    assert os.environ.get("GITHUB_ACTIONS")=="true"
    assert os.environ.get("GITHUB_REPOSITORY")=="ErnestoArtime/monorepo-agestyles"
    assert os.environ.get("AGESTYLES_CI_DISPOSABLE")=="true"
    assert os.environ.get("EXPO_PUBLIC_MEDUSA_URL")==role.DIRECT
    db=urlsplit(os.environ["DATABASE_URL"])
    assert db.scheme=="postgres" and db.hostname=="127.0.0.1" and db.port==15472
    assert db.username=="agestyles_lab" and db.path=="/agestyles_mercur_lab" and not db.query and not db.fragment
    # This is the same common CI seed credential, not a real account or a bypass.
    assert os.environ.get("AGESTYLES_LAB_SEEDED_PASSWORD")=="ci_lab_password_0123456789"
    assert re.fullmatch(r"pk_[a-zA-Z0-9]+",os.environ["EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY"])
    assert re.fullmatch(r"role_seller_[a-z_]+",os.environ["AG343_ROLE_ID"])
    assert "inventory" in os.environ["AG343_ROLE_ID"]
    root=Path(os.environ["RUNNER_TEMP"]).resolve()
    out=Path(os.environ["AG355_OUTPUT_DIR"]).resolve()
    assert out.parent==root and out.name=="ag355-role"
    return out

def assert_free(port):
    # AG319 closes a Node listener immediately before this probe. On Linux its
    # accepted connections may remain TIME_WAIT. Reuse allows that only; an
    # active listener still makes bind fail. Never enable SO_REUSEPORT.
    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
        try:sock.bind(("127.0.0.1",port))
        except OSError as exc:
            role.event("local-port-check",port=port,available=False,
                       errno=errno.errorcode.get(exc.errno,"UNKNOWN"))
            raise
    role.event("local-port-check",port=port,available=True)
def service_ready(url,process=None):
    for _ in range(40):
        if process is not None and process.poll() is not None:
            raise RuntimeError("local-child-exited")
        try:
            with role.OPENER.open(url,timeout=2) as res:
                if res.status==200:
                    if process is not None and process.poll() is not None:
                        raise RuntimeError("local-child-exited")
                    return
        except OSError:pass
        time.sleep(.2)
    raise RuntimeError("local-service-not-ready")
def stop(process):
    if process.poll() is None:
        process.terminate()
        try:process.wait(timeout=4)
        except subprocess.TimeoutExpired:
            process.kill();process.wait(timeout=4)

def cleanup(root):
    role.stage("cleanup-synthetic-role")
    p=root/"role-private.json"
    if not p.exists():
        role.event("cleanup",outcome="nothing-created")
        return
    cred=json.loads(p.read_text())
    assert cred["email"]=="ag343-inventory@agestyles.example"
    owner=role.auth(role.DIRECT,role.OWNERS[0],os.environ["AGESTYLES_LAB_SEEDED_PASSWORD"])
    own=role.membership(role.DIRECT,owner,"agestyles-lab-a2")
    owner_headers={**owner,"x-seller-id":own}
    if cred.get("accepted"):
        actor=role.auth(role.DIRECT,cred["email"],cred["password"])
        headers={**actor,"x-seller-id":own}
        member=role.request(role.DIRECT,role.MEMBER,headers=headers)["seller_member"]
        role.require(member["is_owner"] is False and member["role_id"]==cred["role_id"],"cleanup-role-identity")
        member_id=member["id"]
        role.request(role.DIRECT,f"/vendor/sellers/{own}/members/{member_id}",headers=owner_headers,method="DELETE")
        role.request(role.DIRECT,role.INVENTORY,403,headers=headers)
        role.event("cleanup",outcome="membership-revoked")
    elif cred.get("invite_id"):
        role.request(role.DIRECT,f'/vendor/agestyles/member-invites/{cred["invite_id"]}',headers=owner_headers,method="DELETE")
        role.event("cleanup",outcome="pending-invite-withdrawn")
    else:
        # No server-confirmed invitation identifier; never delete an unknown record.
        role.event("cleanup",outcome="no-confirmed-invite-id")
        role.require(not cred.get("invited"),"cleanup-unknown-invite-id")

def main():
    os.umask(0o077)
    out=check_environment()
    out.mkdir(exist_ok=False)
    role.configure_diagnostic(out/"role-diagnostic.json")
    work=Path(tempfile.mkdtemp(prefix="ag355-role-"))
    (work/"evidence").mkdir()
    passed=False
    cleanup_ok=True
    with ExitStack() as stack:
        try:
            role.stage("common-ci-local-gates")
            for port in (19183,19184):assert_free(port)
            minimal={key:os.environ[key] for key in ("PATH","HOME","LANG") if key in os.environ}
            env={**minimal,"GATEWAY_PREFIX":"/negocio","GATEWAY_PORT":"19183",
                 "UPSTREAM_PORT":"19081","ALLOWED_ORIGINS":"http://127.0.0.1:19184"}
            role.stage("common-ci-seller-gateway-spawn")
            seller=subprocess.Popen(["node","tools/scripts/seller-lab-gateway.mjs"],env=env,
                                    stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            stack.callback(stop,seller)
            role.stage("common-ci-readonly-gate-spawn")
            gate=subprocess.Popen(["python3","-u","tools/performance/android-business/read_only_gateway.py"],env=minimal,
                                  stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            stack.callback(stop,gate)
            role.stage("common-ci-upstream-health")
            service_ready("http://127.0.0.1:19081/health")
            role.stage("common-ci-seller-gateway-health")
            service_ready("http://127.0.0.1:19183/healthz",seller)
            role.stage("common-ci-readonly-gate-health")
            service_ready("http://127.0.0.1:19184/health",gate)
            role.stage("common-ci-original-role-prepare")
            role.prepare(work)
            role.stage("common-ci-write-denial")
            for resource in ("/vendor/products","/vendor/agestyles/inventory-movements"):
                role.request(role.GUARDED,resource,405,body={},method="POST")
            # Replay the same authenticated reads; this is not an Android UI interaction.
            role.verify(work)
            passed=True
        except Exception as exc:
            role.event("failure",error_kind=type(exc).__name__)
        finally:
            try:
                cleanup(work)
            except Exception as exc:
                cleanup_ok=False
                role.event("cleanup-failure",error_kind=type(exc).__name__)
            # Only known sanitized summaries, never role-private.json or logs.
            for name in ("role-before.json","role-after.json"):
                p=work/"evidence"/name
                if p.exists():shutil.copyfile(p,out/name)
            shutil.rmtree(work)
            role.finish_diagnostic(passed and cleanup_ok)
    if passed and cleanup_ok:
        print("AG355 role and scoped read-only replay PASS; no Android run")
    else:
        print("AG355 role diagnostic failed; sanitized phases in artifact")
        raise SystemExit(1)

if __name__=="__main__":
    try:main()
    except (AssertionError,RuntimeError,OSError) as exc:
        print("AG355 disposable environment/setup failed:",type(exc).__name__)
        raise SystemExit(1)
