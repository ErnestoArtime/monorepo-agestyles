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
        assert response.status == status, "Unexpected synthetic HTTP status"
        data = response.read(8*1024*1024)
    return json.loads(data) if data else {}

def auth(base, email,password, register=False):
    res = request(base,"/auth/member/emailpass"+("/register" if register else ""),
                  body={"email":email,"password":password},method="POST")
    assert isinstance(res["token"],str) and len(res["token"]) > 20
    return {"authorization":"Bearer "+res["token"]}

def membership(base, headers, handle):
    arr = request(base,"/vendor/sellers?limit=50",headers=headers)["seller_members"]
    found = [a["seller"] for a in arr if a["seller"].get("handle") == handle]
    assert len(found)==1
    return found[0]["id"]

def all_rows(path, key, headers):
    rows=[]
    expected=None
    for offset in range(0,2000,100):
        res=request(GUARDED,path+"&offset="+str(offset),headers=headers)
        batch=res[key]
        count=res.get("count",len(batch))
        assert isinstance(count,int) and 0<=count<=2000
        assert expected is None or expected==count
        expected=count
        rows.extend(batch)
        if len(rows)>=count: break
        assert len(batch)==100
    assert len(rows)==expected and len({row["id"] for row in rows})==expected
    return rows
def product_rows(headers):
    return all_rows(PRODUCTS,"products",headers)
def inventory_rows(headers):
    return all_rows(INVENTORY,"inventory_items",headers)

def snapshot(creds):
    owner_password=os.environ["AGESTYLES_LAB_SEEDED_PASSWORD"]
    a,b=[auth(GUARDED,owner,owner_password) for owner in OWNERS]
    a2=membership(GUARDED,a,"agestyles-lab-a2")
    b2=membership(GUARDED,b,"agestyles-lab-b2")
    aa={**a,"x-seller-id":a2}; bb={**b,"x-seller-id":b2}
    primary=[row["seller"]["id"] for row in request(GUARDED,"/vendor/sellers?limit=50",headers=a)["seller_members"]
             if row["seller"].get("name")=="Sole Society"]
    assert len(primary)==1 and primary[0] not in (a2,b2)
    pp={**a,"x-seller-id":primary[0]}
    ia=inventory_rows(aa); ib=inventory_rows(bb); ip=inventory_rows(pp)
    pa=product_rows(aa); pb=product_rows(bb); primary_products=product_rows(pp)
    assert ip and len(primary_products)>=5
    assert len(ia)>=2 and len(ib)>=2 and pa and pb
    ids=[{i["id"] for i in items} for items in (ia,ib,ip)]
    assert not (ids[0]&ids[1] or ids[0]&ids[2] or ids[1]&ids[2])
    managed_a=auth(GUARDED,creds["email"],creds["password"])
    rid=membership(GUARDED,managed_a,"agestyles-lab-a2")
    assert rid==a2 and a2!=b2
    rr={**managed_a,"x-seller-id":rid}
    m=request(GUARDED,MEMBER,headers=rr)["seller_member"]
    assert m["is_owner"] is False and m["role_id"]==creds["role_id"]
    assert m["permissions"]["inventory_items"]=="edit"
    request(GUARDED,PRODUCTS,403,headers=rr)
    ir=inventory_rows(rr)
    assert {i["id"] for i in ir}=={i["id"] for i in ia}
    for auth_header,foreign in ((a,b2),(b,a2),(managed_a,b2)):
        headers={**auth_header,"x-seller-id":foreign}
        request(GUARDED,INVENTORY,403,headers=headers)
        request(GUARDED,PRODUCTS,403,headers=headers)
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
            "foreignDenials":6,"ownerAHash":digest(ia,pa),"ownerBHash":digest(ib,pb),
            "primaryProducts":len(primary_products),"primaryInventoryItems":len(ip),
            "primaryHash":digest(ip,primary_products)}

def prepare(root):
    owner=auth(DIRECT,OWNERS[0],os.environ["AGESTYLES_LAB_SEEDED_PASSWORD"])
    own=membership(DIRECT,owner,"agestyles-lab-a2")
    role_id=os.environ["AG343_ROLE_ID"]
    assert re.fullmatch(r"role_seller_[a-z_]+",role_id) and "inventory" in role_id
    credentials={"email":"ag343-inventory@agestyles.example","password":secrets.token_hex(20)}
    invite=request(DIRECT,f"/vendor/sellers/{own}/members",201,
        headers={**owner,"x-seller-id":own},
        body={"email":credentials["email"],"role_id":role_id},method="POST")["member_invite"]
    role=auth(DIRECT,**credentials,register=True)
    request(DIRECT,"/vendor/members/invites/accept",headers=role,
        body={"invite_token":invite["token"],"first_name":"AgeStyles Lab Inventory"},method="POST")
    credentials["role_id"]=role_id
    # The primary owner's standard seeded catalogue has enough rows for actual scroll.
    scopes=request(DIRECT,"/vendor/sellers?limit=50",headers=owner)["seller_members"]
    primary=[row["seller"]["id"] for row in scopes if row["seller"]["name"]=="Sole Society"]
    assert len(primary)==1
    primary_headers={**owner,"x-seller-id":primary[0]}
    primary_products=product_rows(primary_headers)
    primary_inventory=inventory_rows(primary_headers)
    credentials["primary_products"]=[p["title"] for p in primary_products]
    credentials["primary_inventory"]=[v for i in primary_inventory
        for v in (i.get("title"),i.get("sku")) if isinstance(v,str) and len(v)>3]
    credentials["a2_inventory"]=[v for i in inventory_rows({**owner,"x-seller-id":own})
        for v in (i.get("title"),i.get("sku")) if isinstance(v,str) and len(v)>3]
    assert len(credentials["primary_products"])>=5 and credentials["primary_inventory"] and credentials["a2_inventory"]
    (root/"role-private.json").write_text(json.dumps(credentials))
    (root/"evidence"/"role-before.json").write_text(json.dumps(snapshot(credentials),indent=2))

def verify(root):
    creds=json.loads((root/"role-private.json").read_text())
    before=json.loads((root/"evidence"/"role-before.json").read_text())
    after=snapshot(creds)
    assert before==after, "Commerce fixture changed during read-only run"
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
        (prepare if args.mode=="prepare" else verify)(root)
        print("PASS: synthetic own scope, restricted role and six foreign 403 checks")
    except Exception as exc:
        # No response body, auth data, URL, traceback or captured process args.
        print("Synthetic role verification failed:",type(exc).__name__)
        raise SystemExit(1)
