"""AG343 registry identity guard for the disposable Negocio laboratory only."""
import argparse
import json
from pathlib import Path
import re
import subprocess

# Raw official Docker Hub registry-v2 manifest/index SHA256 and linux/amd64 child/config,
# independently verified 2027-01-02. ECR uses the same pinned index bytes.
IMAGES = {
    "postgres": (
        "af0fdbc877fc571fd90e131fc083cd84b6ab35e2123a34192592c016cffb8428",
        "a14efa697bb582f59212a4f2005ba9429e8d5d1211c0473420c5355b81413006",
        "14ade0acda6af2a51c3d6710bc2b8a16f12e58eb147907ec754ae7c332cb8178",
    ),
    "redis": (
        "7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe",
        "e4ee3e03ce8f75471f40937a7c6b2b0e500390b6812fcdf5cb32c01295ded446",
        "bb8953020f6597e47d5d699a9910a25d77a69608dbd58e0f722940598ed85fc0",
    ),
    "node": (
        "115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8",
        "987aaf3d2df4ec9686fff519d7a4f88b30843b1eed8576c14a045db49fcced96",
        "171871cd5a058e209fa2aa446dd48b41e2eeb0f86e81b9f5b2b1d22c65192670",
    ),
}
REGISTRIES = {"ecr": "public.ecr.aws/docker/library/", "dockerhub": "docker.io/library/"}
RATE = re.compile(r"toomanyrequests|rate exceeded|(?:HTTP|status(?: code)?)\s*429\b|too many requests", re.I)

def reference(role, source):
    return REGISTRIES[source] + role + "@sha256:" + IMAGES[role][0]

def verified_identity(role, source, data):
    index, child, config = IMAGES[role]
    if not isinstance(data,list) or len(data)!=1 or not isinstance(data[0],dict):
        raise ValueError("unexpected image-inspect shape")
    row = data[0]
    if row.get("Id") != "sha256:"+config or row.get("Os") != "linux" or row.get("Architecture") != "amd64":
        raise ValueError("image config/platform mismatch")
    # Docker may normalize official Hub names or retain the exact platform manifest
    # rather than the index in RepoDigests. Both pinned manifest digests were verified.
    repos = [REGISTRIES[source]+role]
    if source == "dockerhub":
        repos += [role, "library/"+role, "index.docker.io/library/"+role]
    expected = {repo+"@sha256:"+digest for repo in repos for digest in (index,child)}
    records = row.get("RepoDigests")
    if not isinstance(records,list) or not any(r in expected for r in records):
        raise ValueError("repository digest mismatch")
    return {"role":role,"registry":source,"ref":reference(role,source),
            "index_sha256":index,"amd64_manifest_sha256":child,"config_sha256":config,
            "platform":"linux/amd64","verified_repo_digest":next(r for r in records if r in expected)}

def pull_verified(role, runner=subprocess.run):
    for source in ("ecr","dockerhub"):
        ref = reference(role,source)
        pulled = runner(["docker","pull","--platform","linux/amd64",ref],
                        capture_output=True,text=True,timeout=240)
        if pulled.returncode:
            # Only an unavailable/rate-limited registry can select the verified mirror.
            # No tag or alternative digest, and never fallback on identity mismatch.
            if source=="ecr" and RATE.search(pulled.stdout+"\n"+pulled.stderr):
                print(role+": ECR rate limited; official same-digest Hub fallback")
                continue
            raise RuntimeError(role+": pinned registry pull failed")
        inspect=runner(["docker","image","inspect",ref],capture_output=True,text=True,timeout=30)
        if inspect.returncode: raise RuntimeError(role+": cannot inspect pinned local image")
        try:
            result=verified_identity(role,source,json.loads(inspect.stdout))
        except (ValueError,TypeError) as exc:
            raise RuntimeError(role+": pinned identity mismatch") from exc
        print(role+": verified "+source+" linux/amd64 identity")
        return result
    raise RuntimeError(role+": no verified image")

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--output",required=True,type=Path)
    args=parser.parse_args()
    data={role:pull_verified(role) for role in IMAGES}
    args.output.write_text(json.dumps(data,indent=2)+"\n")

if __name__=="__main__":
    try:
        main()
    except (RuntimeError,ValueError,subprocess.TimeoutExpired) as error:
        # No raw Docker output, registry credentials or command environment.
        print("Registry identity guard failed:",type(error).__name__)
        raise SystemExit(1)
