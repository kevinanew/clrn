"""只为已有虚拟玩家只读夹具处理本轮页面的跨域预检。"""

from urllib.parse import urlsplit
from texas_replay import TABLE_PLAYER_IDS
from visual_control import respond_release_read_preflight

READ_PATHS = {path for player in TABLE_PLAYER_IDS for path in (
    f'/v10/profile/{player}', f'/v10/wallet/{player}/currency/coin',
    f'/v1/texas_statistics/player/{player}/rounds/100',
    f'/v1/texas_statistics/player/{player}/rounds/1000',
)}


def respond_virtual_player_preflight(flow, room_id):
    """房间及接口主机由调用边界核验；不放行真实用户、写入或未知请求头。"""
    if (not room_id or flow.request.method != 'OPTIONS'
            or urlsplit(flow.request.path).path not in READ_PATHS):
        return False
    return respond_release_read_preflight(flow)
