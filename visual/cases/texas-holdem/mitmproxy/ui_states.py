"""本轮回放房间的视觉分支夹具，不改真实玩家、申请或钱包。"""

from urllib.parse import urlsplit, parse_qs
from texas_replay import PLAYER_IDS


class UIStates:
    """管理德州申请列表、用户设置与 RPC 错误展示状态。"""
    def __init__(self):
        """初始化界面或缓存状态，确保首次使用从默认配置开始。"""
        self.pending_prediction_responses = []
        self.release()

    def release(self):
        """清除带入申请和 RPC 错误配置，恢复默认透传。"""
        self.applications = None
        self.rpc_error = None
        self.hold_prediction_response = False
        self.resume_prediction_responses()

    def configure(self, options):
        """校验并设置带入申请阶段和 RPC 错误模式。"""
        if not isinstance(options, dict) or set(options) - {'applications', 'rpcError', 'holdPredictionResponse'}:
            raise ValueError('Invalid UI options')
        if options.get('applications') not in (None, 'pending', 'resolved', 'more') or (
                options.get('rpcError') not in (None, 'retry', 'balance', 'auth')) or not isinstance(
                    options.get('holdPredictionResponse', False), bool):
            raise ValueError('Invalid UI state')
        self.applications = options.get('applications')
        self.rpc_error = options.get('rpcError')
        self.hold_prediction_response = options.get('holdPredictionResponse', False)
        if not self.hold_prediction_response:
            self.resume_prediction_responses()

    def resume_prediction_responses(self):
        """恢复所有本轮暂缓的模拟响应，避免清理时遗留请求。"""
        for flow in self.pending_prediction_responses:
            flow.resume()
        self.pending_prediction_responses.clear()

    def is_unexpected_prediction(self, flow, room_id, staging_source):
        """暂缓模式下拒绝其他房间的猜牌写入，避免触及真实下注。"""
        path = urlsplit(flow.request.path).path
        return (self.hold_prediction_response and flow.request.method in ('PUT', 'DELETE')
                and path.endswith('/hand_prediction')
                and (not staging_source or not room_id
                     or path != f'/v10/texas_holdem/room/{room_id}/hand_prediction'))

    def hold_prediction_if_configured(self, flow, room_id):
        """仅暂缓当前回放房的模拟下注成功响应，等待场景显式释放。"""
        path = urlsplit(flow.request.path).path
        if (self.hold_prediction_response and room_id and flow.request.method == 'PUT'
                and path == f'/v10/texas_holdem/room/{room_id}/hand_prediction'):
            flow.intercept()
            self.pending_prediction_responses.append(flow)

    def rpc_result(self, frame):
        """为限定的牌局操作或支付 RPC 返回已配置的业务错误。"""
        path = frame['params']['data']['path']
        if not self.rpc_error or not (path.endswith('/call') or path == '/v3/pay_action/do'):
            return None
        if self.rpc_error == 'auth':
            return {'ok': False, 'message': 'Access Token Not Found'}
        kind = 'insufficient_balance' if self.rpc_error == 'balance' else 'visual_network_failure'
        return {'ok': False, 'error': kind,
                'error_description': 'Insufficient balance' if self.rpc_error == 'balance' else 'Please retry'}

    def fixture(self, url, method, content, room_id):
        """仅为当前房间的设置与申请列表接口提供界面状态夹具。"""
        if not room_id:
            return None
        parsed = urlsplit(url)
        path = parsed.path
        settings = f'/v10/texas_holdem/room/{room_id}/user_settings'
        if method == 'PUT' and path in (settings + '/enable_auto_rebuy', settings + '/disable_auto_rebuy'):
            return {'auto_rebuy': path.endswith('/enable_auto_rebuy')}
        if method in ('PUT', 'DELETE') and path == f'/v10/texas_holdem/room/{room_id}/hand_prediction':
            return {}
        if method != 'GET' or path != f'/v11/buy_in/{room_id}/applications' or not self.applications:
            return None
        next_page = parse_qs(parsed.query).get('next_page', [''])[0]
        if next_page not in ('', 'visual-next'):
            return None
        statuses = [None, None] if self.applications != 'resolved' else ['approve', 'reject', 'overdue']
        if next_page:
            statuses = ['approve']
        applications = [
            {'application_id': f'visual-application-{index + (3 if next_page else 0)}',
             'user_id': PLAYER_IDS[index], 'nickname': f'Player{index + 1}',
             'amount': 500 + index * 100, 'room_name': 'TestRoom', 'status': status}
            for index, status in enumerate(statuses)]
        return {'applications': applications,
                'next_page': 'visual-next' if self.applications == 'more' and not next_page else ''}
