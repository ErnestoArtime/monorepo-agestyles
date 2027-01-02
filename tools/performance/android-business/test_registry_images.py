import json
import subprocess
import unittest

from registry_images import IMAGES, reference, pull_verified, verified_identity

def info(role,source):
    index,child,config=IMAGES[role]
    ref=reference(role,source)
    return [{"Id":"sha256:"+config,"Os":"linux","Architecture":"amd64","RepoDigests":[ref]}]

class RegistryTest(unittest.TestCase):
    def test_exact_ecr_no_fallback(self):
        calls=[]
        def run(args,**kwargs):
            calls.append(args)
            return subprocess.CompletedProcess(args,0,json.dumps(info("postgres","ecr")) if args[1]=="image" else "","")
        result=pull_verified("postgres",run)
        self.assertEqual(result["registry"],"ecr")
        self.assertEqual(len(calls),2)
        self.assertEqual(calls[0][-1],reference("postgres","ecr"))
    def test_only_rate_limit_fallback_same_digest(self):
        calls=[]
        def run(args,**kwargs):
            calls.append(args)
            if args[1]=="pull" and args[-1]==reference("redis","ecr"):
                return subprocess.CompletedProcess(args,1,"","toomanyrequests: Rate exceeded")
            return subprocess.CompletedProcess(args,0,json.dumps(info("redis","dockerhub")) if args[1]=="image" else "","")
        result=pull_verified("redis",run)
        self.assertEqual(result["registry"],"dockerhub")
        self.assertEqual([x[-1] for x in calls[:2]],[reference("redis","ecr"),reference("redis","dockerhub")])
        self.assertTrue(all(x[-1].endswith(IMAGES["redis"][0]) for x in calls))
    def test_other_error_stops(self):
        calls=[]
        def run(args,**kwargs):
            calls.append(args);return subprocess.CompletedProcess(args,1,"","manifest unknown")
        with self.assertRaises(RuntimeError):pull_verified("node",run)
        self.assertEqual(len(calls),1)
    def test_mismatch_never_fallback(self):
        for field,bad in (("Id","sha256:"+"0"*64),("Architecture","arm64"),
                          ("Os","windows"),("RepoDigests",["unverified@sha256:"+IMAGES["node"][0]])):
            calls=[]
            row=info("node","ecr");row[0][field]=bad
            def run(args,**kwargs):
                calls.append(args)
                return subprocess.CompletedProcess(args,0,json.dumps(row) if args[1]=="image" else "","")
            with self.assertRaises(RuntimeError):pull_verified("node",run)
            self.assertEqual(len(calls),2)
    def test_normalized_official_child(self):
        row=info("postgres","dockerhub")
        row[0]["RepoDigests"]=["postgres@sha256:"+IMAGES["postgres"][1]]
        self.assertEqual(verified_identity("postgres","dockerhub",row)["platform"],"linux/amd64")

if __name__=="__main__":
    unittest.main()
