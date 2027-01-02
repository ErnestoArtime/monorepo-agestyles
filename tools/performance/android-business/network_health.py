"""AG343 private API network/health diagnosis; only sanitized status and booleans."""
import argparse
import ipaddress
import json
import os
from pathlib import Path
import re
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener, HTTPRedirectHandler

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None

def check_environment():
    assert os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted"
    assert os.environ.get("GITHUB_REPOSITORY")=="ErnestoArtime/monorepo-agestyles"
    assert os.environ.get("AGESTYLES_CI_DISPOSABLE")=="true"
    assert re.fullmatch(r"/tmp/ag330\.[A-Za-z0-9]+",os.environ["AG330_ROOT"])

def private_address(value):
    ip=ipaddress.IPv4Address(value)
    if not ip.is_private or ip.is_loopback or ip.is_unspecified or ip.is_link_local or ip.is_multicast or ip.is_reserved:
        raise ValueError("expected exact private Docker interface")
    return str(ip)

def command(args):
    result=subprocess.run(args,capture_output=True,text=True,timeout=12)
    return result.returncode,result.stdout.strip()

def required(args,runner):
    status,value=runner(args)
    if status: raise RuntimeError("isolated Docker inspection failed")
    return value

def namespace_ip(runner=command, api=False):
    if required(["docker","network","inspect","-f","{{.Internal}}/{{.EnableIPv6}}","ag343-private"],runner)!="true/false":
        raise RuntimeError("isolated network guard failed")
    routes=required(["docker","exec","ag343-db","cat","/proc/net/route"],runner).splitlines()
    if not routes or routes[0].split()[:2]!=["Iface","Destination"]:
        raise RuntimeError("unrecognized namespace routes")
    if any(len(row.split())>1 and row.split()[1]=="00000000" for row in routes[1:]):
        raise RuntimeError("unexpected namespace default route")
    for container in (("ag343-db","ag343-api") if api else ("ag343-db",)):
        ports=json.loads(required(["docker","inspect","-f","{{json .HostConfig.PortBindings}}",container],runner))
        if ports not in (None,{}):raise RuntimeError("published port forbidden")
    if api:
        mode=required(["docker","inspect","-f","{{.HostConfig.NetworkMode}}","ag343-api"],runner)
        dbid=required(["docker","inspect","-f","{{.Id}}","ag343-db"],runner)
        if mode not in ("container:ag343-db","container:"+dbid):
            raise RuntimeError("API left disposable shared namespace")
    return private_address(required(["docker","inspect","-f",
        '{{(index .NetworkSettings.Networks "ag343-private").IPAddress}}',"ag343-db"],runner))

def container_state(runner):
    status,value=runner(["docker","inspect","-f","{{.State.Running}} {{.State.ExitCode}}","ag343-api"])
    m=re.fullmatch(r"(true|false) (-?\d+)",value)
    return {"running":m.group(1)=="true","exit_code":int(m.group(2))} if status==0 and m else {"running":False,"exit_code":None}

def in_namespace_http(ip,runner):
    assert ip=="127.0.0.1" or private_address(ip)==ip
    # The probe returns a numeric status only. No response body, environment or logs.
    script=("fetch(process.argv[1],{redirect:'error',signal:AbortSignal.timeout(2000)})"
            ".then(r=>console.log(r.status)).catch(()=>console.log(0))")
    status,value=runner(["docker","exec","ag343-api","node","-e",script,"http://"+ip+":19081/health"])
    if status!=0 or not value.isdecimal():return 0
    code=int(value)
    return code if 100<=code<=599 else 0

def host_http():
    try:
        with build_opener(NoRedirect()).open(Request("http://127.0.0.1:19081/health"),timeout=2) as response:
            return response.status
    except HTTPError as error:return error.code
    except (URLError,OSError,TimeoutError):return 0

def diagnose(phase, attempts, runner=command, host_probe=host_http, sleep=time.sleep):
    report={"phase":phase,"ok":False,"network_guard":False,"attempts":0,
            "container":{"running":False,"exit_code":None},"namespace_private_status":0,
            "namespace_loopback_status":0,"host_relay_status":None}
    try:
        ip=namespace_ip(runner,api=True);report["network_guard"]=True
        for attempt in range(1,attempts+1):
            report["attempts"]=attempt
            report["container"]=container_state(runner)
            if not report["container"]["running"]:
                report["failure"]="container-not-running";return report
            private=in_namespace_http(ip,runner)
            loopback=in_namespace_http("127.0.0.1",runner)
            report["namespace_private_status"]=private
            report["namespace_loopback_status"]=loopback
            if loopback:
                report["failure"]="unexpected-loopback-listener";return report
            if private==200:
                if phase=="container":
                    report["ok"]=True;return report
                code=host_probe();report["host_relay_status"]=code
                if code==200:
                    report["ok"]=True;return report
            if attempt<attempts:sleep(2)
        report["failure"]="private-health" if report["namespace_private_status"]!=200 else "host-relay-health"
    except (RuntimeError,ValueError,TypeError,subprocess.TimeoutExpired):
        report["failure"]="docker-inspection-or-network-guard"
    return report

def main():
    check_environment()
    parser=argparse.ArgumentParser()
    parser.add_argument("--print-ip",action="store_true")
    parser.add_argument("--phase",choices=("container","both"))
    parser.add_argument("--attempts",type=int,default=60)
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    if args.print_ip:
        print(namespace_ip())
        return
    assert args.phase and args.output and 1<=args.attempts<=90
    root=Path(os.environ["AG330_ROOT"])/"evidence"
    assert args.output.resolve().parent==root.resolve()
    report=diagnose(args.phase,args.attempts)
    args.output.write_text(json.dumps(report,indent=2)+"\n")
    print("AG343 API health",json.dumps(report))
    if not report["ok"]:raise SystemExit(1)

if __name__=="__main__":
    try:main()
    except (RuntimeError,ValueError,subprocess.TimeoutExpired):
        print("AG343 API network guard failed")
        raise SystemExit(1)
