"""Unit oracle for real lab's scoped HTTP contract; not a real API test."""
import unittest
from unittest.mock import patch
from role_fixture import snapshot, GUARDED, OWNERS

# Construct only shape/values used by the oracle, no real credentials or domains.
class RoleProofTest(unittest.TestCase):
    def fixture(self):
        a2,b2,primary="synthetic-a","synthetic-b","synthetic-primary"
        products={a2:[{"id":"p1","title":"Fixture A","status":"published","variants":[]}],
                  b2:[{"id":"p2","title":"Fixture B","status":"published","variants":[]}],
                  primary:[{"id":"primary"+str(i),"title":"Fixture P"+str(i),"status":"published","variants":[]} for i in range(5)]}
        items={s:[{"id":s+"item"+str(i),"sku":s+"sku"+str(i),"location_levels":[
            {"id":s+"level"+str(i),"location_id":s+"warehouse","stocked_quantity":25,
             "reserved_quantity":0}]} for i in range(2)] for s in (a2,b2,primary)}
        calls=[]
        def request(base,path,status=200,headers=None,body=None,method="GET"):
            assert base==GUARDED
            headers=headers or {}
            identity=headers.get("authorization")
            shop=headers.get("x-seller-id")
            calls.append((path,status,shop,identity))
            if path=="/auth/member/emailpass":
                assert method=="POST"
                token={OWNERS[0]:"owner-a",OWNERS[1]:"owner-b","role@fixture.invalid":"role"}[body["email"]]
                return {"token":token+"x"*30}
            identity=identity.split()[1].rstrip("x")
            scope={"owner-a":a2,"owner-b":b2,"role":a2}[identity]
            if path.startswith("/vendor/sellers?"):
                members=[{"seller":{"handle":"agestyles-lab-a2" if scope==a2 else "agestyles-lab-b2","id":scope}}]
                if identity=="owner-a":members.append({"seller":{"name":"Sole Society","id":primary}})
                return {"seller_members":members}
            if path.startswith("/vendor/members/me"):
                assert identity=="role" and shop==a2
                return {"seller_member":{"is_owner":False,"role_id":"role_seller_inventory",
                                          "permissions":{"inventory_items":"edit"}}}
            if path.startswith("/vendor/products?"):
                if shop!=scope and not (identity=="owner-a" and shop==primary) or identity=="role":
                    assert status==403
                    return {}
                assert status==200
                return {"products":products[shop],"count":len(products[shop])}
            if path.startswith("/vendor/inventory-items?"):
                if shop!=scope and not (identity=="owner-a" and shop==primary):
                    assert status==403
                    return {}
                assert status==200
                return {"inventory_items":items[shop],"count":len(items[shop])}
            raise AssertionError("Unexpected mocked path")
        return request,items,calls
    def test_snapshot_scope_and_changed_stock(self):
        fake,items,calls=self.fixture()
        role={"email":"role@fixture.invalid","password":"fake","role_id":"role_seller_inventory"}
        with patch("role_fixture.request",side_effect=fake),patch.dict("os.environ",{"AGESTYLES_LAB_SEEDED_PASSWORD":"fake"}):
            first=snapshot(role)
            self.assertEqual(first["foreignDenials"],6)
            self.assertEqual(first["roleProducts"],403)
            self.assertEqual(first["roleInventoryItems"],2)
            self.assertEqual(sum(s==403 for _,s,_,_ in calls),7)
            items["synthetic-a"][0]["location_levels"][0]["stocked_quantity"]=26
            second=snapshot(role)
            self.assertNotEqual(first["ownerAHash"],second["ownerAHash"])
            self.assertEqual(first["ownerBHash"],second["ownerBHash"])
            self.assertEqual(first["primaryHash"],second["primaryHash"])
            items["synthetic-primary"][0]["location_levels"][0]["stocked_quantity"]=99
            third=snapshot(role)
            self.assertNotEqual(second["primaryHash"],third["primaryHash"])
            self.assertEqual(second["ownerAHash"],third["ownerAHash"])
    def test_foreign_item_identity_rejected(self):
        fake,items,_=self.fixture()
        items["synthetic-b"][0]["id"]=items["synthetic-a"][0]["id"]
        role={"email":"role@fixture.invalid","password":"fake","role_id":"role_seller_inventory"}
        with patch("role_fixture.request",side_effect=fake),patch.dict("os.environ",{"AGESTYLES_LAB_SEEDED_PASSWORD":"fake"}):
            with self.assertRaises(AssertionError):snapshot(role)
if __name__=="__main__":
    unittest.main()
