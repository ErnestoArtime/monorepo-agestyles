"""AG330 uses AG116's proven route, stops at the current payment screen.

The historical AG116 checkout verifier is not edited. Generate a disposable
copy with one exact early-return branch and fail closed if source has drifted.
Only the synthetic fixture and fresh AVD are allowed; no order submission.
"""
import ast
import os
from pathlib import Path
import re
import sys

ANCHOR = "        press('pago manual')"
NEW_BRANCH = '''        if mode == 'checkout':
            # Current AG330 buyer copy: one manual provider auto-selected by the app.
            # No click on Realizar pedido, no payment collection, no order.
            method = [n for n in tree() if 'acordar el pago con la tienda' in label(n)
                      and n.get('checkable') == 'true' and n.get('checked') == 'true'
                      and bounds(n)[3] > bounds(n)[1]]
            assert len(method) == 1, 'El método actual debe estar seleccionado'
            locate(r'212[,.]00\\s*usd')
            submit = locate(r'realizar pedido')
            assert submit.get('enabled') == 'true', 'Acción final disponible, no pulsada'
            with urllib.request.urlopen('http://127.0.0.1:19081/__sequence', timeout=3) as r:
                steps=json.load(r)
            assert len(steps) == 3 and steps[:1] == ['address'] and set(steps[1:]) == {'so_A2','so_B2'}
            assert counts()['rejected_writes'] == 0
            capture('06-pago-seleccionado-sin-envio')
            print('PASS: dos envíos ficticios, total 212 USD y pago acordado seleccionado; no se envió pedido')
            sys.exit(0)
'''


def patched(original, providers):
    if original.count(ANCHOR) != 1:
        raise ValueError("AG116 payment locator drifted")
    if not re.search(r'case "pp_system_default":\s*return\s*\{[^}]*title:\s*"Acordar el pago con la tienda"', providers):
        raise ValueError("current provider label drifted")
    result = original.replace(ANCHOR, NEW_BRANCH + ANCHOR)
    ast.parse(result)
    return result


def main():
    root = Path(os.environ["AG330_ROOT"])
    assert os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
    assert os.environ.get("GITHUB_REPOSITORY") == "ErnestoArtime/monorepo-agestyles"
    assert re.fullmatch(r"/tmp/ag330\.[A-Za-z0-9]+", str(root))
    repo = Path(__file__).resolve().parents[3]
    source = repo / "tools/qa/ag116/verify.py"
    providers = repo / "packages/buyer-experience/src/lib/payment-providers.ts"
    target = root / "checkout-run" / "verify-ag330.py"
    assert target.parent.is_dir() and not target.exists()
    with target.open("x", encoding="utf-8") as f:
        f.write(patched(source.read_text(), providers.read_text()))


if __name__ == "__main__":
    main()
