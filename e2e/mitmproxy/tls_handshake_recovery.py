"""限期等待真实 Staging 上游 TLS，并仅释放本次超时留下的无 HTTP 连接。"""

import asyncio
from collections import deque, OrderedDict
from dataclasses import dataclass
import hashlib
from importlib import metadata
from inspect import signature
import logging
import time

from mitmproxy import ctx
from mitmproxy.connection import ConnectionState
from mitmproxy.proxy.layers.http import HttpLayer
from mitmproxy.proxy.server import ConnectionHandler
from response_overrides import is_staging
from tls_connection_diagnostics import connection_id

PINNED_VERSION = '12.2.3'
TLS_DEADLINE_SECONDS = 8  # 原读取业务超时 10s，留 2s 返回真实网络错误。
MAX_CONNECTIONS = 100
CLOSED_HANDSHAKE_ERROR = 'connection closed'
LOGGER = logging.getLogger(__name__)
ACTIVE_RECOVERY = None


def recovery_snapshot():
    """通过已有诊断入口读取本进程实际恢复事件，不保存连接字面量。"""
    if ACTIVE_RECOVERY is None:
        return [], 0
    return list(ACTIVE_RECOVERY.events), ACTIVE_RECOVERY.dropped


@dataclass
class Handshake:
    """只跟踪当前实际客户端及上游对象和本轮确切目标。"""
    client: object
    server: object
    address: tuple
    timer: asyncio.TimerHandle | None = None
    finalized: bool = False

    def same_target(self):
        """原地址及本轮配置主机仍一致时才允许动作。"""
        return self.server.address == self.address and is_staging(self.address[0])

    def can_expire(self):
        """仅实际 TCP 已建立、TLS 从未完成且尚未关闭的连接可终止。"""
        server = self.server
        return (self.same_target() and server.tls and server.transport_protocol == 'tcp'
                and server.state is ConnectionState.OPEN and server.timestamp_tcp_setup is not None
                and server.timestamp_tls_setup is None and server.timestamp_end is None and server.error is None)

    def closed_by_deadline(self):
        """要求真实 TLS 失败和 TCP 结束，拒绝证书错误和已建立 TLS。"""
        server = self.server
        return (self.same_target() and server.state is ConnectionState.CLOSED
                and server.timestamp_tls_setup is None and server.timestamp_end is not None
                and server.error == CLOSED_HANDSHAKE_ERROR)


def compatible():
    """未验证的 mitmproxy 版本或方法结构不启用兼容路径。"""
    try:
        return (metadata.version('mitmproxy') == PINNED_VERSION
                and HttpLayer.get_connection.__module__ == 'mitmproxy.proxy.layers.http'
                and tuple(signature(HttpLayer.get_connection).parameters) == ('self', 'event', 'reuse')
                and tuple(signature(ConnectionHandler.close_connection).parameters) == ('self', 'connection', 'half_close'))
    except (metadata.PackageNotFoundError, TypeError, ValueError, AttributeError):
        return False


def connection_key(client, server):
    """以实际两个连接编号关联，而非主机名猜测。"""
    return client.id, server.id


def current_handler(record):
    """定位当前运行中精确上游的 transport；不触碰同一客户端的其他连接。"""
    proxy = ctx.master.addons.get('proxyserver')
    connections = getattr(proxy, 'connections', None)
    handler = connections.get(record.client.id) if isinstance(connections, dict) else None
    if getattr(handler, 'client', None) is not record.client or not callable(getattr(handler, 'close_connection', None)):
        return None
    transports = getattr(handler, 'transports', None)
    if not isinstance(transports, dict):
        return None
    transport = next((value for server, value in transports.items() if server is record.server), None)
    if not live_transport(transport):
        return None
    return handler


def live_transport(transport):
    """兼容结构不完整或已关闭的 transport 不执行动作。"""
    task, writer = getattr(transport, 'handler', None), getattr(transport, 'writer', None)
    return (callable(getattr(task, 'done', None)) and not task.done()
            and callable(getattr(writer, 'is_closing', None)) and not writer.is_closing())


def same_connection(record, client, server):
    """UUID相同不意味着实际对象相同；始终校验两端对象。"""
    return record is not None and record.client is client and record.server is server


class TlsHandshakeRecovery:
    """适配锁定版本的真实 TLS 等待；不重放 HTTP 或关闭整个客户端。"""

    def __init__(self, deadline=TLS_DEADLINE_SECONDS):
        """初始化有界计时器与本次超时连接标记。"""
        self.deadline = deadline
        self.pending = {}
        self.expired = OrderedDict()
        self.original = None
        self.wrapper = None
        self.events = deque(maxlen=MAX_CONNECTIONS)
        self.dropped = 0

    def record(self, event, record):
        """保留真实事件、脱敏节点及确切连接编号，不输出请求或证书材料。"""
        if len(self.events) == self.events.maxlen:
            self.dropped += 1
        node = "laiwan_proxy-" + hashlib.sha256(record.address[0].encode()).hexdigest()[:12]
        self.events.append({"event": event, "source": "upstream", "operation": "upstream-tls",
                            "node": node, "connectionId": connection_id(record.client),
                            "upstreamConnectionId": connection_id(record.server),
                            "timeoutMs": round(self.deadline * 1000), "reason": "timeout",
                            "observedAt": int(time.time() * 1000)})

    def running(self):
        """校验版本与私有方法结构，再安装仅针对明确超时连接的兼容路径。"""
        global ACTIVE_RECOVERY
        if not compatible():
            LOGGER.error('CLRN TLS 恢复不支持当前代理版本或结构；停止代理启动')
            ctx.master.shutdown()
            return
        # 12.2.3 会把失败的上游缓存为连接级错误，后续独立 H2 流原样返回该错误。
        # 只在本次握手到期、真实终态已结算后淘汰同一个旧连接；不改变核心发送请求的过程。
        self.original = HttpLayer.get_connection

        def get_connection(layer, event, *, reuse=True):
            """仅后续独立请求可淘汰已结束的本次 TLS 超时缓存。"""
            if reuse:
                self.evict_closed(layer, event)
            yield from self.original(layer, event, reuse=reuse)

        self.wrapper = get_connection
        HttpLayer.get_connection = self.wrapper
        ACTIVE_RECOVERY = self

    def tls_start_server(self, data):
        """仅真实配置的 Staging TLS 上游开始事件启动一个独立计时器。"""
        server, client = data.conn, data.context.client
        address = server.address
        if (self.wrapper is None or not address or not is_staging(address[0])
                or not server.tls or server.transport_protocol != 'tcp' or server.timestamp_tls_setup is not None):
            return
        key = connection_key(client, server)
        if key in self.pending:
            return
        if len(self.pending) >= MAX_CONNECTIONS:
            LOGGER.error('CLRN TLS 等待计时容量已满；保留代理原连接行为')
            return
        record = Handshake(client, server, address)
        record.timer = asyncio.get_running_loop().call_later(self.deadline, self.expire, key, record)
        self.pending[key] = record

    def expire(self, key, expected):
        """到期仅结束同一未完成 TLS 的实际 transport，不重试原请求。"""
        record = self.pending.get(key)
        if record is not expected:
            return
        self.pending.pop(key)
        if not record.can_expire():
            return
        handler = current_handler(record)
        if handler is None:
            LOGGER.error('CLRN TLS 等待到期；无法确认实际上游 transport，不执行关闭')
            return
        if len(self.expired) >= MAX_CONNECTIONS:
            self.expired.popitem(last=False)
        self.expired[key] = record
        LOGGER.error('CLRN TLS 等待到期；结束实际未握手连接 %s', record.server.id)
        # 在同一事件循环内同步核对并关闭，核心自己产生真实失败/断连终态。
        try:
            handler.close_connection(record.server)
        except (AttributeError, KeyError, AssertionError, RuntimeError):
            self.expired.pop(key, None)
            LOGGER.error('CLRN TLS 实际 transport 结构发生变化；不清理失败连接缓存')
        else:
            self.record('proxy.tls-deadline-close', record)

    def cancel(self, client, server):
        """任何正常或异常终态都取消仍在等待的计时器。"""
        key = connection_key(client, server)
        record = self.pending.get(key)
        if same_connection(record, client, server):
            self.pending.pop(key)
            record.timer.cancel()

    def drop_expired(self, client, server):
        """仅同一实际两端连接可清除过期标记。"""
        key = connection_key(client, server)
        if same_connection(self.expired.get(key), client, server):
            self.expired.pop(key)

    def tls_established_server(self, data):
        """成功握手时取消计时及任何同连接标记。"""
        self.cancel(data.context.client, data.conn)
        self.drop_expired(data.context.client, data.conn)

    def tls_failed_server(self, data):
        """真实 TLS 失败保持原样；只保留本次主动关闭的固定错误。"""
        self.cancel(data.context.client, data.conn)
        if data.conn.error != CLOSED_HANDSHAKE_ERROR:
            self.drop_expired(data.context.client, data.conn)

    def server_disconnected(self, data):
        """仅真实 TCP 断开且本次 TLS 错误核对完成后允许后续释放失败缓存。"""
        self.cancel(data.client, data.server)
        key = connection_key(data.client, data.server)
        record = self.expired.get(key)
        if not same_connection(record, data.client, data.server):
            return
        if record.closed_by_deadline():
            record.finalized = True
        else:
            self.expired.pop(key, None)

    def can_evict(self, layer, event, server, record):
        """仅已真实关闭、已结算等待且匹配新请求的精确旧失败连接可淘汰。"""
        return (record is not None and record.finalized and record.client is layer.context.client
                and record.server is server and server is not layer.context.server
                and server not in layer.waiting_for_establishment and record.closed_by_deadline()
                and event.connection_spec_matches(server))

    def evict_closed(self, layer, event):
        """核心已结算所有旧流后只清本次超时缓存，后续新流走其原建连流程。"""
        for server in tuple(layer.connections):
            key = connection_key(layer.context.client, server)
            record = self.expired.get(key)
            if self.can_evict(layer, event, server, record):
                layer.connections.pop(server)
                self.expired.pop(key, None)
                self.record('proxy.tls-failed-cache-evicted', record)
                LOGGER.error('CLRN TLS 等待已结束；新独立请求释放旧连接 %s', server.id)

    def client_disconnected(self, client):
        """回收同一客户端的计时器及失败标记。"""
        for key, record in tuple(self.pending.items()):
            if record.client is client:
                self.pending.pop(key).timer.cancel()
        for key, record in tuple(self.expired.items()):
            if record.client is client:
                self.expired.pop(key)

    def done(self):
        """清理所有计时器并仅撤销自身安装的兼容包装。"""
        global ACTIVE_RECOVERY
        for record in self.pending.values():
            record.timer.cancel()
        self.pending.clear()
        self.expired.clear()
        if self.wrapper is not None and HttpLayer.get_connection is self.wrapper:
            HttpLayer.get_connection = self.original
        self.wrapper = None
        if ACTIVE_RECOVERY is self:
            ACTIVE_RECOVERY = None
