"""An in-memory, loopback-only Android UI fixture. No Medusa, payments or writes."""
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlsplit

REGION = dict(id='reg_qa_cu', name='Cuba', currency_code='usd', countries=[
    dict(id='cu', iso_2='cu', display_name='Cuba', name='Cuba')])
SELLERS = [dict(id='seller_qa_'+s, name='Tienda '+s) for s in ('A2','B2')]
PRODUCT = dict(id='prod_meridian', title='Meridian', handle='meridian', thumbnail=None,
               created_at='2026-01-01T00:00:00Z', price=49, currency_code='usd', categories=[],
               colors=[], sizes=[], sellers=SELLERS, variants_count=2, offers_count=2, direct_offer_id=None)
ITEMS = [dict(id='li_'+s, product_id=PRODUCT['id'], product_title='Meridian '+s,
              title='Meridian '+s, variant_title=s, variant_id='variant_'+s,
              variant_sku='AGESTYLES-LAB-'+s+'-COMMON-0'+str(i+1), quantity=q, unit_price=p,
              total=q*p, subtotal=q*p, metadata=dict(offer_id='offer_'+s, seller_id=SELLERS[i]['id']))
         for i,(s,q,p) in enumerate([('A2',3,49),('B2',1,51)])]
total = sum(i['total'] for i in ITEMS)
assert total == 198
CART = dict(id='cart_qa_meridian', items=ITEMS, region=REGION, region_id=REGION['id'],
            currency_code='usd', total=total, subtotal=total, item_subtotal=total, discount_total=0,
            shipping_total=0, tax_total=0, shipping_address=None, billing_address=None, email=None,
            promotions=[], shipping_methods=[])
calls = dict(cart=0, catalog=0, rejected_writes=0)
DATA = {
    '/health': {'status':'synthetic-android-cu'},
    '/__counts': calls,
    '/store/regions': dict(regions=[REGION], count=1, offset=0, limit=20),
    '/store/agestyles/home': dict(banners=[],featured=[],sections=[]),
    '/store/agestyles/maintenance': dict(maintenance=dict(enabled=False)),
    '/store/agestyles/catalog': dict(products=[PRODUCT], count=1, offset=0, limit=24,
                                     facets=dict(categories=[], colors=[], sizes=[], brands=[], max_price=51)),
    '/store/product-categories':dict(product_categories=[],count=0,offset=0,limit=20),
    '/store/carts/cart_qa_meridian':dict(cart=CART),
}

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def reply(self,code,body):
        encoded=json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)
    def do_GET(self):
        path=urlsplit(self.path).path.rstrip('/')
        if path=='/store/agestyles/catalog': calls['catalog']+=1
        self.reply(200 if path in DATA else 404, DATA.get(path,dict(message='Not in fixture')))
    def deny(self):
        print('Solicitud bloqueada por el simulador:', self.command, urlsplit(self.path).path, flush=True)
        calls['rejected_writes']+=1
        self.reply(405,dict(message='Read only'))
    do_DELETE=do_PATCH=do_PUT=deny
    def do_POST(self):
        # Geocoding is a read via POST. Never forward the address to a real map provider.
        if urlsplit(self.path).path.rstrip('/')=='/store/agestyles/delivery-location':
            n=int(self.headers.get('Content-Length','0'))
            if 0<n<256:
                body=json.loads(self.rfile.read(n))
                if (set(body)<={'query','area'} and body.get('area') in (None,'Playa')
                        and body.get('query') and 'Calle QA 116'.startswith(body['query'])):
                    return self.reply(200,dict(places=[]))
            return self.deny()
        if urlsplit(self.path).path.rstrip('/')=='/store/carts':
            n=int(self.headers.get('Content-Length','0'))
            if 0<n<256 and json.loads(self.rfile.read(n))=={'region_id':REGION['id']}:
                calls['cart']+=1
                return self.reply(200,dict(cart=CART))
        self.deny()

if __name__=='__main__':
    HTTPServer(('127.0.0.1',19081),Handler).serve_forever()
