"""Share an existing local Studio instance on one explicitly selected LAN."""
import argparse
import ipaddress
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class LanServer(ThreadingHTTPServer):
    def verify_request(self, request, client_address):
        return ipaddress.ip_address(client_address[0]) in self.network


class StudioGateway(BaseHTTPRequestHandler):
    timeout = 60

    def forward(self):
        host = self.server.authority
        if self.headers.get_all('Host') != [host] or not self.path.startswith('/'):
            return self.send_error(403)
        headers = {}
        body = None
        if self.command == 'POST':
            if self.headers.get_all('Origin') != ['http://' + host]:
                return self.send_error(403)
            lengths = self.headers.get_all('Content-Length', [])
            if len(lengths) != 1 or not lengths[0].isdigit() or len(lengths[0]) > 8:
                return self.send_error(400)
            size = int(lengths[0])
            limit = 46 if self.path == '/api/import' else 8
            if self.headers.get('Transfer-Encoding') or not 0 < size <= limit * 1024**2:
                return self.send_error(413)
            body = self.rfile.read(size)
            if len(body) != size:
                return self.send_error(400)
            headers = {'Origin': 'http://127.0.0.1:8011', 'Content-Type': 'application/json'}
        # Use the original process for shared build locks and library updates.
        upstream = HTTPConnection('127.0.0.1', 8011, timeout=420)
        try:
            upstream.request(self.command, self.path, body, headers)
            response = upstream.getresponse()
            data = response.read()
        except (OSError, HTTPException):
            return self.send_error(502, 'Local Studio unavailable')
        finally:
            upstream.close()
        self.send_response(response.status)
        for name in ('Content-Type', 'Content-Disposition', 'Cache-Control'):
            if response.getheader(name):
                self.send_header(name, response.getheader(name))
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = forward


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('interface', help='Private IPv4 address and prefix, e.g. 192.168.1.17/24')
    address = ipaddress.IPv4Interface(parser.parse_args().interface)
    if not any(address.network.subnet_of(ipaddress.ip_network(block))
               for block in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')):
        parser.error('Choose a private LAN subnet')
    with LanServer((str(address.ip), 8011), StudioGateway) as server:
        server.network = address.network
        server.authority = f'{address.ip}:8011'
        server.serve_forever()
