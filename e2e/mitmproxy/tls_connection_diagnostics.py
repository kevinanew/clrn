"""记录实际 TLS 钩子的脱敏阶段，按真实上游连接编号关联。"""
import time
from uuid import UUID


def connection_id(connection):
    """仅接受代理生成的 UUID，缺失时不猜测连接归属。"""
    try:
        return str(UUID(connection.id))
    except (AttributeError, ValueError, TypeError):
        return 'unavailable'


def tls_reason(value):
    """按照锁定代理版本的固定错误分类，不保留异常文本。"""
    if not isinstance(value, str):
        return 'detail-withheld'
    if value.startswith('Certificate verify failed: ') or value in (
            'tlsv1 alert unknown ca', 'sslv3 alert bad certificate', 'ssl/tls alert bad certificate'):
        return 'tls-certificate'
    if value.lower() in ('timeout', 'timed out', 'connection timed out'):
        return 'timeout'
    if value.lower() in ('connection closed', 'connection closed early', 'connection closed by peer.'):
        return 'tls-connection-closed'
    if value.lower() == 'connection reset by peer':
        return 'tls-connection-reset'
    return 'detail-withheld'


class TlsConnections:
    """有界保存连接当前握手阶段，只持有脱敏字段与单调时钟。"""

    def __init__(self):
        """初始化待握手连接和溢出计数。"""
        self.pending = {}
        self.dropped = 0

    def fields(self, server, client, node_name):
        """从实际钩子取得编号、来源和匿名节点。"""
        address = server.address
        node = 'unavailable'
        if address and isinstance(address[0], str):
            try:
                host = address[0]
                node = node_name(f'[{host}]' if ':' in host else host)
            except ValueError:
                pass
        return {'source': 'upstream', 'operation': 'upstream-tls', 'node': node,
                'connectionId': connection_id(client), 'upstreamConnectionId': connection_id(server)}

    def entry(self, phase, fields, started=None, **extra):
        """生成真实观测时间及同一连接的握手用时。"""
        return {'event': f'proxy.tls-{phase}', 'phase': f'tls-{phase}',
                'observedAt': int(time.time() * 1000), **fields,
                'elapsedMs': round((time.monotonic() - started) * 1000) if started is not None else 'unavailable',
                **extra}

    def start(self, server, client, node_name):
        """记录实际开始事件并保存该连接的安全待结算状态。"""
        fields = self.fields(server, client, node_name)
        identifier = fields['upstreamConnectionId']
        started = time.monotonic()
        if identifier != 'unavailable':
            if identifier not in self.pending and len(self.pending) >= 100:
                self.pending.pop(next(iter(self.pending)))
                self.dropped += 1
            self.pending[identifier] = (fields, started)
        return self.entry('start', fields, started)

    def finish(self, phase, server, client, node_name, **extra):
        """仅按实际连接编号结束计时，缺少起点时保留未知。"""
        fields = self.fields(server, client, node_name)
        record = self.pending.pop(fields['upstreamConnectionId'], None)
        return self.entry(phase, fields, record[1] if record else None, **extra)

    def disconnected(self, server, client, node_name):
        """独立记录尚无 TLS 终态的真实断连事件。"""
        if connection_id(server) in self.pending:
            return self.finish('disconnected', server, client, node_name, reason='unknown')
        return None

    def snapshot(self):
        """读取进行中的握手状态，重复读取不追加历史记录。"""
        return [self.entry('pending', fields, started) for fields, started in self.pending.values()]
