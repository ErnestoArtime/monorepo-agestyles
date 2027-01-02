"""Fixed private Docker namespace TCP relay, loopback only; no logging/auth traces."""
import argparse
import ipaddress
import selectors
import socket
import socketserver

class Relay(socketserver.BaseRequestHandler):
    target = ""
    def handle(self):
        try:
            with socket.create_connection((self.target,19081),timeout=10) as upstream:
                self.request.settimeout(30);upstream.settimeout(30)
                with selectors.DefaultSelector() as sel:
                    sel.register(self.request,selectors.EVENT_READ,upstream)
                    sel.register(upstream,selectors.EVENT_READ,self.request)
                    while True:
                        ready=sel.select(35)
                        if not ready:return
                        for key,_ in ready:
                            try:
                                data=key.fileobj.recv(65536)
                                if not data:
                                    sel.unregister(key.fileobj)
                                    key.data.shutdown(socket.SHUT_WR)
                                    if not sel.get_map():return
                                else:
                                    key.data.sendall(data)
                            except (OSError,TimeoutError):
                                return
        except OSError:
            return
class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address=True
    daemon_threads=True
    def handle_error(self,*args):pass

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("private_ip")
    args=parser.parse_args()
    address=ipaddress.IPv4Address(args.private_ip)
    if not address.is_private or address.is_loopback or address.is_link_local:
        raise SystemExit("Refusing non-private Docker relay target")
    Relay.target=str(address)
    with Server(("127.0.0.1",19081),Relay) as server:
        server.serve_forever()
