"""Loopback-only, one synthetic checkout. No credentials, payment provider or persistence."""
import json
from urllib.parse import urlsplit
from fixture import CART, DATA, SELLERS, Handler, HTTPServer, calls

address = dict(first_name='Prueba', last_name='Local', address_1='Calle QA 116',
               city='Playa', country_code='cu', phone='00000000')
CART.update(email='qa@example.com', shipping_address=address, billing_address=address)
cart_path = '/store/carts/' + CART['id']
options = {seller['id']: [dict(id='so_'+suffix, name='Envio '+suffix, amount=7,
                               seller=seller, currency_code='usd')]
           for seller, suffix in zip(SELLERS, ['A2','B2'])}
DATA['/store/agestyles/shipping-options'] = dict(shipping_options=options,
                                               required_seller_ids=list(options))
provider = 'pp_system_default'
DATA['/store/payment-providers'] = dict(payment_providers=[dict(id=provider)])
collection = dict(id='pay_col_qa', currency_code='usd', amount=212, payment_sessions=[])
group = dict(id='og_qa148', orders=[dict(id='order_A2'), dict(id='order_B2')])
sequence = []
DATA['/__sequence'] = sequence

class Checkout(Handler):
    def do_POST(self):
        path = urlsplit(self.path).path.rstrip('/')
        if path in ('/store/carts','/store/agestyles/delivery-location'):
            return super().do_POST()
        size = int(self.headers.get('Content-Length','0'))
        if not 0 <= size <= 4096:
            return self.deny()
        data = json.loads(self.rfile.read(size) or b'{}')
        if path == cart_path and not sequence and data.get('email') == CART['email']:
            if data.get('shipping_address',{}).get('city') != 'Playa':
                return self.deny()
            sequence.append('address')
            return self.reply(200,dict(cart=CART))
        if path == cart_path+'/shipping-methods' and sequence and len(sequence)<3:
            option = data.get('option_id')
            if option in ('so_A2','so_B2') and option not in sequence:
                sequence.append(option)
                CART['shipping_methods'].append(dict(id='sm_'+option, shipping_option_id=option, amount=7))
                CART['shipping_total'] += 7
                CART['total'] += 7
                return self.reply(200,dict(cart=CART))
        if path == '/store/payment-collections' and CART['total']==212 and len(sequence)==3 and data.get('cart_id')==CART['id']:
            sequence.append('collection')
            return self.reply(200,dict(payment_collection=collection))
        if path == '/store/payment-collections/pay_col_qa/payment-sessions' and sequence[-1:]==['collection'] and data.get('provider_id')==provider:
            sequence.append('manual')
            collection['payment_sessions']=[dict(id='payses_qa', provider_id=provider, status='pending')]
            return self.reply(200,dict(payment_collection=collection))
        if path == cart_path+'/complete' and sequence[-1:]==['manual']:
            sequence.append('complete')
            # The next cart created by the app must be empty and have its own id.
            CART.update(id='cart_qa_empty',items=[],shipping_methods=[],total=0,subtotal=0,
                        item_subtotal=0,shipping_total=0,email=None,shipping_address=None,billing_address=None)
            del DATA[cart_path]
            DATA['/store/carts/cart_qa_empty']=dict(cart=CART)
            print('QA synthetic only:',sequence,flush=True)
            return self.reply(200,dict(type='order_group',order_group=group))
        return self.deny()

if __name__=='__main__':
    HTTPServer(('127.0.0.1',19081),Checkout).serve_forever()
