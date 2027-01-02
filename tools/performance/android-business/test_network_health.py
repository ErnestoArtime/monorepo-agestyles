import socket
import unittest
from network_health import diagnose, private_address

def fake_runner(private=200,loopback=0,running=True,published=False,default=False):
    def run(args):
        if args[:3]==["docker","network","inspect"]:return 0,"true/false"
        if args[:3]==["docker","exec","ag343-db"]:
            return 0,"Iface Destination Gateway\neth0 "+("00000000" if default else "000011AC")+" 00000000"
        if args[:2]==["docker","inspect"]:
            fmt=args[3]
            if "PortBindings" in fmt:return 0,('{"19081/tcp":[{}]}' if published else "null")
            if "NetworkMode" in fmt:return 0,"container:db-id"
            if fmt=="{{.Id}}":return 0,"db-id"
            if "IPAddress" in fmt:return 0,"172.20.0.2"
            if "State.Running" in fmt:return 0,("true 0" if running else "false 1")
        if args[:3]==["docker","exec","ag343-api"]:
            return 0,str(loopback if "127.0.0.1" in args[-1] else private)
        raise AssertionError("unexpected docker call")
    return run

class HealthTest(unittest.TestCase):
    def test_validates_address(self):
        self.assertEqual(private_address("172.20.0.2"),"172.20.0.2")
        for val in ("0.0.0.0","127.0.0.1","8.8.8.8","169.254.1.1","224.0.0.1","240.0.0.1"):
            with self.assertRaises(ValueError):private_address(val)
    def test_exact_health_two_way(self):
        r=diagnose("both",1,fake_runner(),lambda:200,lambda _:None)
        self.assertTrue(r["ok"])
        self.assertEqual((r["namespace_private_status"],r["namespace_loopback_status"],r["host_relay_status"]),(200,0,200))
    def test_local_bind_or_wildcard_rejected(self):
        for private,loopback in ((0,200),(200,200)):
            r=diagnose("both",1,fake_runner(private,loopback),lambda:200,lambda _:None)
            self.assertFalse(r["ok"]);self.assertEqual(r["failure"],"unexpected-loopback-listener")
    def test_failures_are_distinguished(self):
        for runner,host,reason in ((fake_runner(running=False),lambda:0,"container-not-running"),
            (fake_runner(private=0),lambda:0,"private-health"),(fake_runner(),lambda:0,"host-relay-health"),
            (fake_runner(published=True),lambda:200,"docker-inspection-or-network-guard"),
            (fake_runner(default=True),lambda:200,"docker-inspection-or-network-guard")):
            r=diagnose("both",1,runner,host,lambda _:None)
            self.assertFalse(r["ok"]);self.assertEqual(r["failure"],reason)
    def test_real_local_bind_addresses(self):
        # A different local interface address cannot reach a loopback-only listener.
        for address,other in (("127.0.0.1","127.0.0.2"),("127.0.0.2","127.0.0.1")):
            with socket.socket() as server:
                server.bind((address,0));server.listen(1)
                port=server.getsockname()[1]
                for target,expected in ((address,True),(other,False)):
                    with socket.socket() as client:
                        client.settimeout(1)
                        self.assertEqual(client.connect_ex((target,port))==0,expected)

if __name__=="__main__":unittest.main()
