import ast
import unittest
from prepare_checkout import ANCHOR, NEW_BRANCH, patched


class Tests(unittest.TestCase):
    def test_exact_insert_and_no_submit(self):
        old = "if True:\n    if True:\n" + ANCHOR + "\n        press('realizar pedido')\n"
        provider = 'case "pp_system_default":\n return { icon: "card", title: "Acordar el pago con la tienda" };'
        new = patched(old, provider)
        self.assertEqual(new.replace(NEW_BRANCH, ""), old)
        ast.parse(new)
        self.assertIn("n.get('checked') == 'true'", NEW_BRANCH)
        self.assertIn("212[,.]00", NEW_BRANCH)
        self.assertIn("len(steps) == 3", NEW_BRANCH)
        self.assertIn("submit.get('enabled') == 'true'", NEW_BRANCH)
        self.assertNotIn("press('realizar pedido')", NEW_BRANCH)
        self.assertIn("sys.exit(0)", NEW_BRANCH)
        # Early-exit branch remains before the historical locator and submit.
        self.assertLess(new.index(NEW_BRANCH), new.index(ANCHOR))

    def test_drift_fails_closed(self):
        with self.assertRaises(ValueError):
            patched("irrelevant", "")
        provider = 'case "pp_system_default": return { title: "another label" }'
        with self.assertRaises(ValueError):
            patched("if True:\n    if True:\n" + ANCHOR + "\n", provider)


if __name__ == "__main__":
    unittest.main()
