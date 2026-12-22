"""本机专用隔离服务器，创建房间后故意断开响应连接。"""

import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


class OrphanRoomHandler(BaseHTTPRequestHandler):
    """只服务本机测试页面、建房、房间状态和清理。"""

    created = False
    submissions = 0

    def do_GET(self):
        """提供本地测试页面或只读状态。"""
        if self.path == '/':
            self.reply(Path(__file__).with_suffix('.html').read_bytes(), 'text/html')
        elif self.path == '/state':
            self.reply(json.dumps({
                'created': self.created, 'submissions': self.submissions
            }).encode(), 'application/json')
        else:
            self.send_error(404)

    def do_POST(self):
        """服务端完成一次建房后，关闭连接且不返回响应。"""
        if self.path != '/v3/pay_action/do':
            self.send_error(404)
            return
        type(self).created = True
        type(self).submissions += 1
        self.close_connection = True

    def reply(self, content, content_type):
        """完整发送只读测试响应。"""
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(content)))
        self.end_headers()
        self.wfile.write(content)


if __name__ == '__main__':
    server = HTTPServer(('127.0.0.1', 0), OrphanRoomHandler)
    print(server.server_port, flush=True)
    server.serve_forever()
