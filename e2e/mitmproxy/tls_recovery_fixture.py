"""隔离 TCP/TLS 与 HTTP/2 测试夹具，保留真实握手、证书验证和物理连接。"""

import base64
import hashlib
import os
from pathlib import Path
import socket
import ssl
import subprocess
import sys
import threading
import time

import h2.config
import h2.connection
import h2.events


def emit(message):
    """显示真实运行步骤，便于复现录屏。"""
    print(message, flush=True)


def make_certificate(directory, name):
    """生成仅本轮使用的可信本地 TLS 证书。"""
    cert, key = directory / f'{name}.pem', directory / f'{name}.key'
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
                    '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
                    '-out', str(cert), '-keyout', str(key)], check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return cert, key


class H2Origin:
    """真实 TLS 源站；可让第二条 TCP 只收握手材料而不完成 TLS。"""

    def __init__(self, certificate, key, *, hang_second=False, response_delay=0, handshake_delay=0):
        """启动独立回环监听，所有连接均由本夹具回收。"""
        self.context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.context.load_cert_chain(certificate, key)
        self.context.set_alpn_protocols(['h2'])
        self.listener = socket.socket()
        self.listener.bind(('127.0.0.1', 0))
        self.listener.listen(8)
        self.listener.settimeout(0.2)
        self.port = self.listener.getsockname()[1]
        self.hang_second = hang_second
        self.response_delay = response_delay
        self.handshake_delay = handshake_delay
        self.shutdown = threading.Event()
        self.requests = []
        self.hanging_closed = threading.Event()
        self.hanging_bytes = 0
        self.connections = []
        self.workers = []
        self.acceptor = threading.Thread(target=self.accept, daemon=True)
        self.acceptor.start()

    def accept(self):
        """接受真实 TCP 连接并给每条连接独立处理。"""
        while not self.shutdown.is_set():
            try:
                connection, _ = self.listener.accept()
            except (TimeoutError, OSError):
                continue
            self.connections.append(connection)
            number = len(self.connections)
            worker = threading.Thread(target=self.handle, args=(connection, number), daemon=True)
            self.workers.append(worker)
            worker.start()

    def hang(self, connection):
        """实际读取 ClientHello，但不发送 ServerHello 或任何 HTTP 响应。"""
        connection.settimeout(0.3)
        started = time.monotonic()
        while not self.shutdown.is_set() and time.monotonic() - started < 35:
            try:
                chunk = connection.recv(8192)
            except TimeoutError:
                continue
            except OSError:
                break
            if not chunk:
                self.hanging_closed.set()
                emit('源站：挂起连接真实关闭')
                break
            self.hanging_bytes += len(chunk)
            emit(f'源站：只收 TLS 握手字节 {len(chunk)}，未回复握手')
        connection.close()

    def handle(self, connection, number):
        """处理健康握手或指定的实际挂起连接。"""
        if self.hang_second and number == 2:
            self.hang(connection)
            return
        try:
            self.shutdown.wait(self.handshake_delay)
            with self.context.wrap_socket(connection, server_side=True) as tls:
                tls.settimeout(20)
                self.serve_http(tls, number)
        except (OSError, ssl.SSLError):
            pass

    def serve_http(self, tls, number):
        """真实 H2 读请求并响应隔离的健康检查。"""
        connection = h2.connection.H2Connection(
            config=h2.config.H2Configuration(client_side=False, header_encoding='utf-8'))
        connection.initiate_connection()
        tls.sendall(connection.data_to_send())
        while not self.shutdown.is_set():
            chunk = tls.recv(65535)
            if not chunk:
                return
            for event in connection.receive_data(chunk):
                if isinstance(event, h2.events.RequestReceived):
                    self.requests.append((number, dict(event.headers)[':method']))
                    emit(f'源站：连接 {number} 实际收到 {self.requests[-1][1]}')
                if isinstance(event, h2.events.StreamEnded):
                    self.shutdown.wait(self.response_delay)
                    connection.send_headers(event.stream_id, [(':status', '204')], end_stream=True)
                    tls.sendall(connection.data_to_send())
                    if self.hang_second and number == 1:
                        self.shutdown.wait(0.35)
                        emit('源站：正常首连接关闭，下一条握手受控挂起')
                        return
            if pending := connection.data_to_send():
                tls.sendall(pending)

    def close(self):
        """回收本轮源站及其所有监听、连接和线程。"""
        self.shutdown.set()
        self.listener.close()
        for connection in self.connections:
            connection.close()
        self.acceptor.join(timeout=2)
        for worker in self.workers:
            worker.join(timeout=2)


class H2Client:
    """持续使用同一实际 TLS/H2 物理连接，超时只取消当前 stream。"""

    def __init__(self, proxy_port, origin_port, ca_file):
        """通过实际代理 CONNECT，并启用真实 CA 验证。"""
        raw = socket.create_connection(('127.0.0.1', proxy_port), timeout=5)
        raw.sendall(f'CONNECT localhost:{origin_port} HTTP/1.1\r\nHost: localhost:{origin_port}\r\n\r\n'.encode())
        response = b''
        while b'\r\n\r\n' not in response:
            chunk = raw.recv(4096)
            if not chunk:
                raise OSError('代理 CONNECT 提前关闭')
            response += chunk
        assert response.startswith(b'HTTP/1.1 200')
        context = ssl.create_default_context(cafile=str(ca_file))
        context.set_alpn_protocols(['h2', 'http/1.1'])
        self.socket = context.wrap_socket(raw, server_hostname='localhost')
        self.socket.settimeout(0.25)
        assert self.socket.selected_alpn_protocol() == 'h2'
        self.origin_port = origin_port
        self.connection = h2.connection.H2Connection(
            config=h2.config.H2Configuration(client_side=True, header_encoding='utf-8'))
        self.connection.initiate_connection()
        self.socket.sendall(self.connection.data_to_send())
        self.statuses = {}

    def options(self, name, deadline):
        """发送独立 OPTIONS；超时时仅发出 H2 RST_STREAM。"""
        stream = self.connection.get_next_available_stream_id()
        self.connection.send_headers(stream, [(':method', 'OPTIONS'), (':scheme', 'https'),
            (':authority', f'localhost:{self.origin_port}'), (':path', '/health')], end_stream=True)
        self.socket.sendall(self.connection.data_to_send())
        started = time.monotonic()
        status = self.wait_response(stream, started + deadline)
        if status is None:
            self.connection.reset_stream(stream, error_code=8)
            self.socket.sendall(self.connection.data_to_send())
        emit(f'客户端：{name} stream={stream} 实际={status or "RST_STREAM 超时"}，耗时={time.monotonic() - started:.3f}s')
        return status

    def wait_response(self, stream, deadline):
        """等待当前流正常结束；其他流的帧不改变当前流判定。"""
        while time.monotonic() < deadline:
            try:
                chunk = self.socket.recv(65535)
            except TimeoutError:
                continue
            if not chunk:
                raise OSError('H2 物理连接提前关闭')
            for event in self.connection.receive_data(chunk):
                if isinstance(event, h2.events.ResponseReceived):
                    self.statuses[event.stream_id] = dict(event.headers).get(':status')
                if isinstance(event, h2.events.StreamEnded) and event.stream_id == stream:
                    return self.statuses[stream]
            if pending := self.connection.data_to_send():
                self.socket.sendall(pending)
        return None

    def close(self):
        """明确只能由调用方关闭整个测试物理连接。"""
        self.socket.close()


def start_proxy(directory, cert, logs):
    """启动与 CLRN 正常入口相同的真实代理和视觉 addon，启用本轮 CA 验证。"""
    root = Path(__file__).resolve().parents[2]
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        port = probe.getsockname()[1]
    config = directory / 'ca'
    process = subprocess.Popen([str(Path(sys.executable).with_name('mitmdump')),
        '--listen-host', '127.0.0.1', '--listen-port', str(port), '--set', f'confdir={config}',
        '--set', 'connection_strategy=lazy', '--set', 'flow_detail=0', '--set', 'termlog_verbosity=error',
        '--set', f'ssl_verify_upstream_trusted_ca={cert}',
        '-s', str(root / 'e2e/mitmproxy/scenario_fixtures.py'),
        '-s', str(root / 'visual/cases/texas-holdem/mitmproxy/addon.py')],
        env={**os.environ, 'MITMPROXY_API_HOSTS': '["localhost"]', 'MITMPROXY_CONTROL_TOKEN': 'isolated-test'},
        stdout=logs, stderr=logs)
    return process, port, config / 'mitmproxy-ca-cert.pem'


def wait_proxy(process, port, ca_file):
    """等待实际代理监听和证书文件；失败时保留真实失败。"""
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline and process.poll() is None:
        if ca_file.exists():
            try:
                with socket.create_connection(('127.0.0.1', port), timeout=0.2):
                    return
            except OSError:
                pass
        time.sleep(0.1)
    raise RuntimeError('隔离 mitmdump 未完成启动')


def stop_proxy(process):
    """回收测试专用代理进程。"""
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)


def receive_headers(sock):
    """读取真实 HTTP/1.1 握手头，保留已收到的剩余帧。"""
    response = b''
    while b'\r\n\r\n' not in response:
        chunk = sock.recv(4096)
        if not chunk:
            raise OSError('WebSocket 握手提前关闭')
        response += chunk
    return response.split(b'\r\n\r\n', 1)


class WebSocketOrigin:
    """实际 TLS WebSocket 连接在正常静默后发送一个真实文本帧。"""

    def __init__(self, cert, key, delay):
        """初始化可信证书和独立 WebSocket 监听。"""
        self.context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.context.load_cert_chain(cert, key)
        self.context.set_alpn_protocols(['http/1.1'])
        self.listener = socket.socket()
        self.listener.bind(('127.0.0.1', 0))
        self.listener.listen(1)
        self.port = self.listener.getsockname()[1]
        self.delay = delay
        self.closed = threading.Event()
        self.thread = threading.Thread(target=self.serve, daemon=True)
        self.thread.start()

    def serve(self):
        """完成真实 RFC6455 握手后延迟发送本地文本帧。"""
        try:
            raw, _ = self.listener.accept()
            with self.context.wrap_socket(raw, server_side=True) as tls:
                tls.settimeout(20)
                headers, _ = receive_headers(tls)
                fields = dict(tuple(line.split(b':', 1)) for line in headers.split(b'\r\n')[1:] if b':' in line)
                key = next(value.strip() for name, value in fields.items() if name.lower() == b'sec-websocket-key')
                accept = base64.b64encode(hashlib.sha1(key + b'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest())
                tls.sendall(b'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '
                            + accept + b'\r\n\r\n')
                if not self.closed.wait(self.delay):
                    tls.sendall(b'\x81\x02ok')
                    self.closed.wait(0.3)
        except (OSError, StopIteration):
            pass

    def close(self):
        """回收本轮监听并唤醒等待中的 WebSocket 源站。"""
        self.closed.set()
        self.listener.close()
        self.thread.join(timeout=2)


def websocket_text(proxy_port, origin_port, ca_file):
    """以真实 HTTPS 代理和 CA 校验完成 WebSocket，读取静默后的实际帧。"""
    with socket.create_connection(('127.0.0.1', proxy_port), timeout=5) as raw:
        raw.sendall(f'CONNECT localhost:{origin_port} HTTP/1.1\r\nHost: localhost:{origin_port}\r\n\r\n'.encode())
        head, _ = receive_headers(raw)
        assert head.startswith(b'HTTP/1.1 200')
        context = ssl.create_default_context(cafile=str(ca_file))
        context.set_alpn_protocols(['http/1.1'])
        with context.wrap_socket(raw, server_hostname='localhost') as tls:
            tls.settimeout(20)
            key = base64.b64encode(os.urandom(16))
            tls.sendall(b'GET /health-ws HTTP/1.1\r\nHost: localhost:' + str(origin_port).encode()
                        + b'\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ' + key
                        + b'\r\nSec-WebSocket-Version: 13\r\n\r\n')
            headers, rest = receive_headers(tls)
            assert b'101' in headers.split(b'\r\n')[0]
            data = rest
            while len(data) < 4:
                chunk = tls.recv(4096)
                if not chunk:
                    return False
                data += chunk
            emit('并发 WebSocket：实际收到正常静默后的文本帧')
            return data[:4] == b'\x81\x02ok'
