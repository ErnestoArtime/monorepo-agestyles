"""AG330 checkout fixture: address/shipping only, payment and completion impossible."""
from http.server import HTTPServer
from pathlib import Path
import sys
from urllib.parse import urlsplit
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "qa" / "ag116"))
from checkout import Checkout, cart_path  # noqa: E402


class ReadOnlyCheckout(Checkout):
    def do_POST(self):
        path = urlsplit(self.path).path.rstrip("/")
        if path in ("/store/carts", "/store/agestyles/delivery-location", cart_path,
                    cart_path + "/shipping-methods"):
            return super().do_POST()
        # No order-group creation or payment even in the synthetic server.
        return self.deny()


if __name__ == "__main__":
    HTTPServer(("127.0.0.1", 19081), ReadOnlyCheckout).serve_forever()
