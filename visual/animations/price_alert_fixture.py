"""通过真实隔离回环 HTTP 服务复现牌桌素材测试的价格请求取消。"""
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

IMAGE = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=')
PLAYER_IDS = [f'00000000-0000-4000-8000-{index:012d}' for index in (99, 1, 2, 3, 4)]
PLAYERS = ''.join(f'<div data-testid="texas-holdem-player-container-{identifier}"><img hidden></div>'
                  for identifier in PLAYER_IDS)
CARDS = ''.join(f'<span data-testid="community_card_name_text">{card}</span>'
                for card in ('ah', 'kd', '7c', 'back', 'back'))
HTML = '''<style>body { background: #185641; color: white; margin: 8px; }
  img { width: 12px; height: 12px; } [data-testid^=texas-holdem-player-container] { min-height: 16px; }
  #flying { position: absolute; top: 12px; left: 0; width: 14px; height: 14px; background: yellow; }
  [data-testid=common-alert-container] { position: absolute; top: 30px; left: 40px; background: #061c23; padding: 12px; color: white; z-index: 9; }
  </style>''' + PLAYERS + CARDS + '''<span data-testid="texas-holdem-self-seated-marker">Seated</span>
  <div data-testid="ThrewProp:container" id="flying"><span data-testid="ThrewProp:image"><img src="/pixel.webp"></span></div>
  <div data-testid="common-alert-container" hidden><h2 data-testid="common-alert-title">Failed to query price</h2>
  <p data-testid="common-alert-message">timeout of 10000ms exceeded-query check community card price</p>
  <button>Cancel</button><button>Retry</button></div><output>0</output>
  <script>
    let position = 0;
    setInterval(() => document.querySelector('#flying').style.left = ((position += 1) % 150) + 'px', 16);
    document.querySelectorAll('button').forEach(button => button.onclick = () => document.querySelector('output').textContent++);
    window.queryPrice = () => {
      const controller = new AbortController();
      fetch('/v3/pay_action/batch/price', { method: 'POST', body: '{}', signal: controller.signal })
        .catch(() => { document.querySelector('[data-testid=common-alert-container]').hidden = false; });
      setTimeout(() => controller.abort(), 100);
    };
  </script>'''


class PriceAlertFixture(BaseHTTPRequestHandler):
    """只提供测试页面、独立素材和实际挂起的价格接口。"""

    def do_GET(self):
        """返回真实浏览器可加载的页面和素材。"""
        content, content_type = (IMAGE, 'image/png') if self.path.endswith('.webp') else (HTML.encode(), 'text/html; charset=utf-8')
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_POST(self):
        """实际收到价格读取后保持无响应，直至观察到浏览器主动断开。"""
        if self.path != '/v3/pay_action/batch/price':
            self.send_error(404)
            return
        self.rfile.read(int(self.headers['Content-Length']))
        print('price-received', flush=True)
        self.connection.settimeout(15)
        try:
            if not self.connection.recv(1):
                print('price-closed', flush=True)
        except ConnectionResetError:
            print('price-closed', flush=True)
        except TimeoutError:
            print('price-close-unobserved', flush=True)


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), PriceAlertFixture) as server:
        print(f'listen {server.server_port}', flush=True)
        server.serve_forever()
