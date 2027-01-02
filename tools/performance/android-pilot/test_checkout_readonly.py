import copy
import json
import threading
import unittest
import urllib.error
import urllib.request
from checkout_readonly import HTTPServer, ReadOnlyCheckout
from checkout import CART, calls, sequence, cart_path


class TestReadOnlyCheckout(unittest.TestCase):
    def test_two_shipments_and_reject_any_payment_or_complete(self):
        original_cart = copy.deepcopy(CART)
        original_counts = dict(calls)
        original_sequence = sequence[:]
        # The test module and buyer fixture may share AG116 globals.
        calls["rejected_writes"] = 0
        sequence.clear()
        server = HTTPServer(("127.0.0.1", 0), ReadOnlyCheckout)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = f"http://127.0.0.1:{server.server_address[1]}"
        def post(path, payload):
            with urllib.request.urlopen(urllib.request.Request(base + path, method="POST",
                data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"}), timeout=3) as response:
                return json.load(response)
        try:
            post(cart_path, {"email": CART["email"], "shipping_address": {"city": "Playa"}})
            for option in ("so_A2", "so_B2"):
                post(cart_path + "/shipping-methods", {"option_id": option})
            self.assertEqual(CART["total"], 212)
            self.assertEqual(sequence, ["address", "so_A2", "so_B2"])
            for path, data in [
                ("/store/payment-collections", {"cart_id": CART["id"]}),
                ("/store/payment-collections/pay_col_qa/payment-sessions", {"provider_id": "pp_system_default"}),
                (cart_path + "/complete", {}),
            ]:
                with self.assertRaises(urllib.error.HTTPError) as caught:
                    post(path, data)
                self.assertEqual(caught.exception.code, 405)
            self.assertEqual(sequence, ["address", "so_A2", "so_B2"])
            self.assertEqual(calls["rejected_writes"], 3)
        finally:
            server.shutdown()
            server.server_close()
            CART.clear()
            CART.update(original_cart)
            calls.clear()
            calls.update(original_counts)
            sequence[:] = original_sequence


if __name__ == "__main__":
    unittest.main()
