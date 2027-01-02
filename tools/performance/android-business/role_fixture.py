"""AG343 fixture preparation and before/after read proof. Never persist auth traces."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.parse import urlsplit

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
OPENER=build_opener(NoRedirect())

DIRECT = "http://127.0.0.1:19081"
GUARDED = "http://127.0.0.1:19184/negocio"
MEMBER = "/vendor/members/me?fields=id,is_owner,role_id,permissions"
PRODUCTS = "/vendor/products?limit=100&fields=id,title,status,variants.id,variants.title"
INVENTORY = ("/vendor/inventory-items?limit=100&fields=id,title,sku,"
             "location_levels.id,location_levels.location_id,"
             "location_levels.stocked_quantity,location_levels.reserved_quantity")
OWNERS = ("seller@mercur.dev","kickz@mercur.dev")
DIAGNOSTIC=None
PHASE="initial"

def configure_diagnostic(path):
    global DIAGNOSTIC
    DIAGNOSTIC={"path":path,"events":[],"status":"in_progress"}
    save_diagnostic()
def save_diagnostic():
    if DIAGNOSTIC is not None:
        DIAGNOSTIC["path"].write_text(json.dumps({k:v for k,v in DIAGNOSTIC.items() if k!="path"},indent=2))
def event(kind,**values):
    if DIAGNOSTIC is not None:
        assert len(DIAGNOSTIC["events"])<10000
        DIAGNOSTIC["events"].append({"phase":PHASE,"kind":kind,**values})
        save_diagnostic()
def stage(name):
    global PHASE
    PHASE=name
    event("stage")
def require(condition,reason):
    if not condition:
        event("assertion",reason=reason)
        raise AssertionError(reason)
def finish_diagnostic(ok):
    if DIAGNOSTIC is not None:
        DIAGNOSTIC["status"]="passed" if ok else "failed"
        save_diagnostic()
def endpoint(path):
    p=urlsplit(path).path
    exact={"/auth/member/emailpass":"member-auth","/auth/member/emailpass/register":"member-register",
           "/vendor/sellers":"seller-memberships","/vendor/members/me":"member-role",
           "/vendor/products":"products","/vendor/inventory-items":"inventory-items",
           "/vendor/members/invites/accept":"member-accept"}
    if p in exact:return exact[p]
    if re.fullmatch(r"/vendor/sellers/[^/]+/members(?:/[^/]+)?",p):return "seller-member-management"
    if re.fullmatch(r"/vendor/agestyles/member-invites/[^/]+",p):return "member-invite-cleanup"
    return "other"


def check_environment():
    assert os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
    assert os.environ.get("GITHUB_REPOSITORY") == "ErnestoArtime/monorepo-agestyles"
    assert os.environ.get("AGESTYLES_CI_DISPOSABLE") == "true"
    assert re.fullmatch(r"/tmp/ag330\.[A-Za-z0-9]+", os.environ["AG330_ROOT"])
    assert re.fullmatch(r"[a-f0-9]{40}", os.environ["AGESTYLES_LAB_SEEDED_PASSWORD"])
    assert re.fullmatch(r"pk_[a-zA-Z0-9]+", os.environ["EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY"])

def request(base, path, status=200, headers=None, body=None, method="GET"):
    assert base in (DIRECT, GUARDED)
    hdrs = dict(headers or {})
    if body is not None:
        hdrs["content-type"] = "application/json"
    req = Request(base+path, data=json.dumps(body).encode() if body is not None else None,
                  method=method, headers=hdrs)
    try:
        response = OPENER.open(req, timeout=20)
    except HTTPError as err:
        response = err
    with response:
        event("http",endpoint=endpoint(path),channel="direct" if base==DIRECT else "guarded",method=method,expected=status,observed=response.status)
        require(response.status == status,"unexpected-http-status")
        data = response.read(8*1024*1024)
    return json.loads(data) if data else {}

def auth(base, email,password, register=False):
    res = request(base,"/auth/member/emailpass"+("/register" if register else ""),
                  body={"email":email,"password":password},method="POST")
    require(isinstance(res.get("token"),str) and len(res["token"]) > 20,"missing-auth-token")
    return {"authorization":"Bearer "+res["token"]}

def membership(base, headers, handle):
    arr = request(base,"/vendor/sellers?limit=50",headers=headers)["seller_members"]
    found = [a["seller"] for a in arr if a["seller"].get("handle") == handle]
    require(len(found)==1,"membership-identity-count")
    return found[0]["id"]

def read_stream(base,path,key,headers,limit):
    """Enumerate through the explicit empty page; transport count never truncates the stream."""
    rows=[]
    seen=set()
    published_counts=set()
    issues=set()
    offset=0
    while True:
        # Exact original fields and same seller actor. Only page size and offset differ.
        relative=path.replace("limit=100","limit="+str(limit),1)
        res=request(base,relative+"&offset="+str(offset),headers=headers)
        batch=res.get(key)
        require(isinstance(batch,list),"page-not-list")
        present="count" in res
        value=res.get("count")
        valid=type(value) is int and 0<=value<=2000
        event("page",endpoint=key,channel="direct" if base==DIRECT else "guarded",
              limit=limit,offset=offset,rows=len(batch),count_present=present,
              count_value=value if type(value) is int and -1000000000<=value<=1000000000 else None,
              count_type=type(value).__name__ if present else None,count_valid=valid if present else None)
        if present:
            if not valid:issues.add("invalid-count")
            else:
                published_counts.add(value)
                if value==0 and batch:issues.add("zero-count-with-rows")
        require(len(batch)<=limit,"page-exceeds-limit")
        if not batch:break
        ids=[r.get("id") if isinstance(r,dict) else None for r in batch]
        require(all(isinstance(i,str) and i for i in ids),"invalid-row-identity")
        require(len(ids)==len(set(ids)) and not seen.intersection(ids),"duplicate-row-identity")
        seen.update(ids);rows.extend(batch);offset+=len(batch)
        require(offset<=2000,"scope-over-bound")
    if len(published_counts)>1:issues.add("inconsistent-count")
    if any(c!=len(rows) for c in published_counts):issues.add("count-disagrees-with-exhaustion")
    return rows,sorted(issues),len(rows)

def row_facts(rows,key):
    if key=="products":
        return {r["id"]:(r.get("title"),r.get("status"),
                         sorted((v["id"],v.get("title")) for v in r.get("variants",[]))) for r in rows}
    return {r["id"]:(r.get("title"),r.get("sku"),
                     sorted((l["id"],l["location_id"],str(l.get("stocked_quantity")),str(l.get("reserved_quantity")))
                            for l in r.get("location_levels",[]))) for r in rows}

def all_rows(path, key, headers):
    # Original guarded query is retained (limit 100); independent direct enumeration
    # uses limit 50, exact same actor/seller and fields, through explicit empty page.
    guarded,guarded_issues,total=read_stream(GUARDED,path,key,headers,100)
    direct,direct_issues,independent=read_stream(DIRECT,path,key,headers,50)
    identity={r["id"] for r in guarded}=={r["id"] for r in direct}
    facts=row_facts(guarded,key)==row_facts(direct,key)
    event("parity",endpoint=key,guarded_total=total,independent_direct_total=independent,
          identities_match=identity,facts_match=facts,guarded_count_issues=guarded_issues,
          direct_count_issues=direct_issues)
    require(total==independent and identity and facts,"scoped-pagination-parity")
    require(not guarded_issues and not direct_issues,"pagination-count-contract")
    return guarded

def product_rows(headers):
    return all_rows(PRODUCTS,"products",headers)
def inventory_rows(headers):
    return all_rows(INVENTORY,"inventory_items",headers)

def snapshot(creds):
    stage("snapshot-owner-auth")
    owner_password=os.environ["AGESTYLES_LAB_SEEDED_PASSWORD"]
    a,b=[auth(GUARDED,owner,owner_password) for owner in OWNERS]
    stage("snapshot-owner-memberships")
    a2=membership(GUARDED,a,"agestyles-lab-a2")
    b2=membership(GUARDED,b,"agestyles-lab-b2")
    aa={**a,"x-seller-id":a2}; bb={**b,"x-seller-id":b2}
    primary=[row["seller"]["id"] for row in request(GUARDED,"/vendor/sellers?limit=50",headers=a)["seller_members"]
             if row["seller"].get("name")=="Sole Society"]
    require(len(primary)==1 and primary[0] not in (a2,b2),"primary-membership-identity")
    pp={**a,"x-seller-id":primary[0]}
    stage("snapshot-owner-a2-inventory");ia=inventory_rows(aa)
    stage("snapshot-owner-b2-inventory");ib=inventory_rows(bb)
    stage("snapshot-primary-inventory");ip=inventory_rows(pp)
    stage("snapshot-owner-a2-products");pa=product_rows(aa)
    stage("snapshot-owner-b2-products");pb=product_rows(bb)
    stage("snapshot-primary-products");primary_products=product_rows(pp)
    event("fixture-counts",primary_inventory=len(ip),primary_products=len(primary_products),a2_inventory=len(ia),b2_inventory=len(ib),a2_products=len(pa),b2_products=len(pb))
    require(ip and len(primary_products)>=5,"primary-fixture-count")
    require(len(ia)>=2 and len(ib)>=2 and pa and pb,"owner-fixture-count")
    ids=[{i["id"] for i in items} for items in (ia,ib,ip)]
    require(not (ids[0]&ids[1] or ids[0]&ids[2] or ids[1]&ids[2]),"foreign-inventory-identity")
    stage("snapshot-manager-auth")
    managed_a=auth(GUARDED,creds["email"],creds["password"])
    stage("snapshot-manager-membership")
    rid=membership(GUARDED,managed_a,"agestyles-lab-a2")
    require(rid==a2 and a2!=b2,"manager-membership-parity")
    rr={**managed_a,"x-seller-id":rid}
    stage("snapshot-manager-permission")
    m=request(GUARDED,MEMBER,headers=rr)["seller_member"]
    require(m["is_owner"] is False and m["role_id"]==creds["role_id"],"manager-role-identity")
    require(m["permissions"]["inventory_items"]=="edit","manager-inventory-permission")
    stage("snapshot-manager-product-denial")
    request(GUARDED,PRODUCTS,403,headers=rr)
    request(DIRECT,PRODUCTS,403,headers=rr)
    stage("snapshot-manager-inventory")
    ir=inventory_rows(rr)
    require({i["id"] for i in ir}=={i["id"] for i in ia},"manager-own-inventory-parity")
    stage("snapshot-foreign-denials")
    for auth_header,foreign in ((a,b2),(b,a2),(managed_a,b2)):
        headers={**auth_header,"x-seller-id":foreign}
        for base in (GUARDED,DIRECT):
            request(base,INVENTORY,403,headers=headers)
            request(base,PRODUCTS,403,headers=headers)
    # Canonical inventory facts, not opaque response order, are hashed for equality.
    def digest(items, products):
        normalized={
            "products":sorted((p["id"],p["title"],p["status"],
                sorted((v["id"],v.get("title") or "") for v in p.get("variants",[]))) for p in products),
            "inventory":sorted((i["id"],i.get("sku") or "", sorted(
                (l["id"],l["location_id"],str(l["stocked_quantity"]),str(l["reserved_quantity"]))
                for l in i.get("location_levels",[]))) for i in items),
        }
        return hashlib.sha256(json.dumps(normalized,sort_keys=True).encode()).hexdigest()
    return {"ownerAProducts":len(pa),"ownerBProducts":len(pb),"ownerAItems":len(ia),
            "ownerBItems":len(ib),"roleInventoryItems":len(ir),"roleProducts":403,
            "foreignDenials":6,"directForeignDenials":6,"ownerAHash":digest(ia,pa),"ownerBHash":digest(ib,pb),
            "primaryProducts":len(primary_products),"primaryInventoryItems":len(ip),
            "primaryHash":digest(ip,primary_products)}

def prepare(root):
    stage("prepare-direct-owner-auth")
    owner=auth(DIRECT,OWNERS[0],os.environ["AGESTYLES_LAB_SEEDED_PASSWORD"])
    stage("prepare-direct-a2-membership")
    own=membership(DIRECT,owner,"agestyles-lab-a2")
    role_id=os.environ["AG343_ROLE_ID"]
    require(re.fullmatch(r"role_seller_[a-z_]+",role_id) and "inventory" in role_id,"role-id-shape")
    credentials={"email":"ag343-inventory@agestyles.example","password":secrets.token_hex(20)}
    (root/"role-private.json").write_text(json.dumps(credentials))
    stage("prepare-direct-invite")
    invite=request(DIRECT,f"/vendor/sellers/{own}/members",201,
        headers={**owner,"x-seller-id":own},
        body={"email":credentials["email"],"role_id":role_id},method="POST")["member_invite"]
    require(isinstance(invite.get("token"),str) and invite["token"],"invite-token-shape")
    invite_id=invite.get("id") if isinstance(invite.get("id"),str) else None
    event("invite-shape",id_present=bool(invite_id))
    private={**credentials,"invite_id":invite_id,"role_id":role_id,"accepted":False,"invited":True}
    (root/"role-private.json").write_text(json.dumps(private))
    stage("prepare-direct-register")
    role=auth(DIRECT,**credentials,register=True)
    stage("prepare-direct-accept")
    request(DIRECT,"/vendor/members/invites/accept",headers=role,
        body={"invite_token":invite["token"],"first_name":"AgeStyles Lab Inventory"},method="POST")
    credentials.update({"role_id":role_id,"invite_id":invite_id,"accepted":True,"invited":True})
    (root/"role-private.json").write_text(json.dumps(credentials))
    stage("prepare-primary-membership")
    # The primary owner's standard seeded catalogue has enough rows for actual scroll.
    scopes=request(DIRECT,"/vendor/sellers?limit=50",headers=owner)["seller_members"]
    primary=[row["seller"]["id"] for row in scopes if row["seller"]["name"]=="Sole Society"]
    require(len(primary)==1,"primary-membership-count")
    primary_headers={**owner,"x-seller-id":primary[0]}
    stage("prepare-primary-products");primary_products=product_rows(primary_headers)
    stage("prepare-primary-inventory");primary_inventory=inventory_rows(primary_headers)
    credentials["primary_products"]=[p["title"] for p in primary_products]
    credentials["primary_inventory"]=[v for i in primary_inventory
        for v in (i.get("title"),i.get("sku")) if isinstance(v,str) and len(v)>3]
    stage("prepare-a2-inventory")
    credentials["a2_inventory"]=[v for i in inventory_rows({**owner,"x-seller-id":own})
        for v in (i.get("title"),i.get("sku")) if isinstance(v,str) and len(v)>3]
    event("fixture-counts",primary_products=len(credentials["primary_products"]),primary_inventory_markers=len(credentials["primary_inventory"]),a2_inventory_markers=len(credentials["a2_inventory"]))
    require(len(credentials["primary_products"])>=5 and credentials["primary_inventory"] and credentials["a2_inventory"],"primary-or-a2-visible-fixture")
    (root/"role-private.json").write_text(json.dumps(credentials))
    (root/"evidence"/"role-before.json").write_text(json.dumps(snapshot(credentials),indent=2))

def verify(root):
    creds=json.loads((root/"role-private.json").read_text())
    before=json.loads((root/"evidence"/"role-before.json").read_text())
    after=snapshot(creds)
    stage("verify-before-after-hash")
    require(before==after,"commerce-fixture-changed")
    after["unchanged"]=True
    (root/"evidence"/"role-after.json").write_text(json.dumps(after,indent=2))

if __name__=="__main__":
    try:
        os.umask(0o077)
        check_environment()
        parser=argparse.ArgumentParser()
        parser.add_argument("mode",choices=("prepare","verify"))
        args=parser.parse_args()
        root=Path(os.environ["AG330_ROOT"])
        configure_diagnostic(root/"evidence"/("role-"+args.mode+"-diagnostic.json"))
        (prepare if args.mode=="prepare" else verify)(root)
        finish_diagnostic(True)
        print("PASS: synthetic own scope, restricted role and six foreign 403 checks")
    except Exception as exc:
        # No response body, auth data, URL, traceback or captured process args.
        finish_diagnostic(False)
        print("Synthetic role verification failed:",type(exc).__name__)
        raise SystemExit(1)
