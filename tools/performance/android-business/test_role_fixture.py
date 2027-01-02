"""Unit oracle for real lab's scoped HTTP contract; not a real API test."""
import unittest
from unittest.mock import patch
from role_fixture import snapshot, GUARDED, DIRECT, OWNERS, product_rows, PRODUCTS
from urllib.parse import urlsplit,parse_qs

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
            assert base in (GUARDED,DIRECT)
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
                q=parse_qs(urlsplit(path).query);offset=int(q.get("offset",["0"])[0]);limit=int(q.get("limit",["100"])[0])
                return {"products":products[shop][offset:offset+limit],"count":len(products[shop])}
            if path.startswith("/vendor/inventory-items?"):
                if shop!=scope and not (identity=="owner-a" and shop==primary):
                    assert status==403
                    return {}
                assert status==200
                q=parse_qs(urlsplit(path).query);offset=int(q.get("offset",["0"])[0]);limit=int(q.get("limit",["100"])[0])
                return {"inventory_items":items[shop][offset:offset+limit],"count":len(items[shop])}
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
            self.assertEqual(sum(s==403 for _,s,_,_ in calls),14)
            self.assertEqual(first["directForeignDenials"],6)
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

class PaginationTest(unittest.TestCase):
    def oracle(self,n,mode="normal",direct_other=False):
        data=[{"id":"item-"+str(i),"title":"Synthetic","status":"published","variants":[]} for i in range(n)]
        calls=[]
        def request(base,path,status=200,headers=None,body=None,method="GET"):
            self.assertEqual(headers,{"authorization":"fake","x-seller-id":"scope"})
            q=parse_qs(urlsplit(path).query);offset=int(q["offset"][0]);limit=int(q["limit"][0])
            calls.append((base,offset,limit))
            selected=list(data)
            if direct_other and base==DIRECT and selected:selected[-1]={**selected[-1],"id":"foreign"}
            out={"products":selected[offset:offset+limit]}
            if mode!="missing":out["count"]=0 if mode=="zero" else n
            return out
        return request,calls,data
    def run_page(self,n,mode="normal",direct_other=False):
        oracle,calls,data=self.oracle(n,mode,direct_other)
        with patch("role_fixture.request",side_effect=oracle):
            out=product_rows({"authorization":"fake","x-seller-id":"scope"})
        return out,calls,data
    def test_genuine_empty(self):
        out,calls,_=self.run_page(0)
        self.assertEqual(out,[])
        self.assertEqual(calls,[(GUARDED,0,100),(DIRECT,0,50)])
    def test_zero_count_with_rows_rejected(self):
        oracle,calls,_=self.oracle(3,"zero")
        with patch("role_fixture.request",side_effect=oracle):
            with self.assertRaisesRegex(AssertionError,"pagination-count-contract"):
                product_rows({"authorization":"fake","x-seller-id":"scope"})
        self.assertIn((DIRECT,3,50),calls)
    def test_missing_count_full_page_requires_exact_total(self):
        out,calls,data=self.run_page(151,"missing")
        self.assertEqual(out,data)
        self.assertIn((GUARDED,100,100),calls)
        self.assertIn((GUARDED,151,100),calls)
        self.assertIn((DIRECT,151,50),calls)
    def test_verified_multi_page(self):
        out,calls,data=self.run_page(245)
        self.assertEqual(out,data)
        self.assertIn((GUARDED,245,100),calls)
        self.assertIn((DIRECT,245,50),calls)
    def test_independent_scope_mismatch_rejected(self):
        oracle,_,_=self.oracle(7,direct_other=True)
        with patch("role_fixture.request",side_effect=oracle):
            with self.assertRaisesRegex(AssertionError,"scoped-pagination-parity"):
                product_rows({"authorization":"fake","x-seller-id":"scope"})
    def test_diagnostic_no_row_ids_or_auth(self):
        import tempfile,pathlib,json,role_fixture
        oracle,_,_=self.oracle(151,"missing")
        with tempfile.TemporaryDirectory() as root,patch("role_fixture.request",side_effect=oracle):
            path=pathlib.Path(root)/"diag.json"
            try:
                role_fixture.configure_diagnostic(path)
                role_fixture.stage("test-pagination")
                product_rows({"authorization":"fake","x-seller-id":"scope"})
                role_fixture.finish_diagnostic(True)
                contents=path.read_text()
                self.assertNotIn("item-0",contents);self.assertNotIn("authorization",contents)
                self.assertNotIn("scope\"",contents);self.assertNotIn("fake",contents)
                rows=json.loads(contents)["events"]
                self.assertTrue(any(e.get("count_present") is False and e.get("rows")==100 for e in rows))
                self.assertTrue(any(e.get("independent_direct_total")==151 and e.get("identities_match") for e in rows))
            finally:role_fixture.DIAGNOSTIC=None


class DiagnosticWrapperTest(unittest.TestCase):
    def test_disposable_guard(self):
        import tempfile,pathlib,role_diagnostic
        with tempfile.TemporaryDirectory() as root:
            env={"RUNNER_ENVIRONMENT":"github-hosted","GITHUB_ACTIONS":"true",
                 "GITHUB_REPOSITORY":"ErnestoArtime/monorepo-agestyles","AGESTYLES_CI_DISPOSABLE":"true",
                 "EXPO_PUBLIC_MEDUSA_URL":DIRECT,"DATABASE_URL":"postgres://agestyles_lab:fake@127.0.0.1:15472/agestyles_mercur_lab",
                 "AGESTYLES_LAB_SEEDED_PASSWORD":"ci_lab_password_0123456789","EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY":"pk_fixture",
                 "AG343_ROLE_ID":"role_seller_inventory","RUNNER_TEMP":root,"AG355_OUTPUT_DIR":root+"/ag355-role"}
            with patch.dict("os.environ",env,clear=True):
                self.assertEqual(role_diagnostic.check_environment(),pathlib.Path(root)/"ag355-role")
                with patch.dict("os.environ",{"EXPO_PUBLIC_MEDUSA_URL":"https://invalid.example"}):
                    with self.assertRaises(AssertionError):role_diagnostic.check_environment()
    def test_loopback_reuse_does_not_accept_active_listener(self):
        import socket,role_diagnostic
        with socket.socket() as listener:
            listener.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
            listener.bind(("127.0.0.1",0));listener.listen()
            port=listener.getsockname()[1]
            with self.assertRaises(OSError):role_diagnostic.assert_free(port)
            with socket.create_connection(("127.0.0.1",port)) as client:
                peer,_=listener.accept()
                with peer:
                    peer.shutdown(socket.SHUT_WR)
                    self.assertEqual(client.recv(1),b"")
                    client.shutdown(socket.SHUT_WR)
                    self.assertEqual(peer.recv(1),b"")
        # A prior gateway closed cleanly but its socket may be TIME_WAIT.
        role_diagnostic.assert_free(port)
        # New listener must still be able to claim the original loopback port.
        with socket.socket() as replacement:
            replacement.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
            replacement.bind(("127.0.0.1",port));replacement.listen()
            with self.assertRaises(OSError):role_diagnostic.assert_free(port)
    def test_readiness_rejects_dead_child_even_if_http_available(self):
        import role_diagnostic
        from unittest.mock import Mock
        child=Mock();child.poll.return_value=1
        with patch.object(role_diagnostic.role.OPENER,"open") as opening:
            with self.assertRaisesRegex(RuntimeError,"local-child-exited"):
                role_diagnostic.service_ready("http://127.0.0.1:19183/healthz",child)
            opening.assert_not_called()
    def test_cleanup_exact_role_only(self):
        import tempfile,pathlib,json,role_diagnostic
        with tempfile.TemporaryDirectory() as root:
            p=pathlib.Path(root);(p/"role-private.json").write_text(json.dumps({"email":"ag343-inventory@agestyles.example","password":"fake","accepted":True,"role_id":"role_seller_inventory"}))
            calls=[]
            def req(base,path,status=200,headers=None,body=None,method="GET"):
                self.assertEqual(base,DIRECT);calls.append((path,status,method))
                if path.startswith("/vendor/members/me"):return {"seller_member":{"id":"fixture-member","is_owner":False,"role_id":"role_seller_inventory"}}
                return {}
            with patch("role_fixture.auth",return_value={"authorization":"fake"}),patch("role_fixture.membership",return_value="fixture-seller"),patch("role_fixture.request",side_effect=req),patch.dict("os.environ",{"AGESTYLES_LAB_SEEDED_PASSWORD":"fake"}):
                role_diagnostic.cleanup(p)
            self.assertIn(("/vendor/sellers/fixture-seller/members/fixture-member",200,"DELETE"),calls)
            self.assertIn((role_diagnostic.role.INVENTORY,403,"GET"),calls)

if __name__=="__main__":
    unittest.main()
