"""本机专用隔离服务器，创建房间后故意断开响应连接。"""

import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

USER = '11111111-2222-4333-8444-555555555555'
HOUSE = '22222222-2222-4333-8444-555555555555'
ROOM = '33333333-2222-4333-8444-555555555555'
ROOM_STATE = {
    'room_id': ROOM, 'room_name': 'TestRoom', 'creator_id': USER,
    'building_id': HOUSE, 'building_type': 'house', 'game_type': 'texas_holdem',
    'is_official': False, 'room_status': 'opening', 'timer_status': 'wait_for_timing',
    'timing_at': None, 'seat_occupied': 0,
}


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
        elif self.path == f'/v1/room/{ROOM}' and self.created:
            self.json_reply(ROOM_STATE)
        else:
            self.send_error(404)

    def do_PUT(self):
        """提供独占账号房屋和实际房间列表。"""
        if self.path == f'/v10/house/user/{USER}':
            self.json_reply({'house_id': HOUSE, 'user_id': USER})
        elif self.path == '/v2/building/rooms':
            self.rfile.read(int(self.headers.get('Content-Length', 0)))
            self.json_reply([ROOM_STATE] if self.created else [])
        else:
            self.send_error(404)

    def do_DELETE(self):
        """仅允许精确的本机房间被回收。"""
        if self.path != f'/v1/room/{ROOM}' or not self.created:
            self.send_error(404)
            return
        type(self).created = False
        self.json_reply(None)

    def json_reply(self, result):
        """返回与真实测试账号房间接口相同结构的本机数据。"""
        self.reply(json.dumps({'ok': True, 'result': result}).encode(), 'application/json')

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
