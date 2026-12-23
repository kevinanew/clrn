"""Export enumerated numeric TLS/leaderboard observations and masked encrypted failure video."""

import json
import pathlib
import subprocess
import sys


PATH = '/v1/game_log/room/{room}/settlement'
TEST_RESULTS = pathlib.Path('visual/test-results/animations/texas')
FIELDS = ('project', 'repeat', 'start', 'click', 'waitStart', 'waitEnd', 'outcome')
EVENT_FIELDS = ('event', 'observedAt', 'method', 'status', 'elapsedMs', 'timeoutMs', 'source', 'fixtureHit', 'response', 'phase')


def safe_network(repeat):
    """Use only exact settlement path events and matching TLS connection events."""
    suffix = f'-repeat{repeat}' if repeat else ''
    file = TEST_RESULTS / f'texas-texas-panels-animations-desktop{suffix}' / 'connection-diagnostics.json'
    if not file.is_file():
        return {'available': False, 'events': []}
    report = json.loads(file.read_text())
    events = report['events']
    path_events = [event for event in events if event.get('path') == PATH]
    connections = {event['upstreamConnectionId'] for event in path_events if event.get('upstreamConnectionId')}
    related = [event for event in events if event.get('path') == PATH or (
        event.get('upstreamConnectionId') in connections and event['event'].startswith('proxy.tls-')
    )]
    return {'available': True, 'dropped': report['dropped'],
            'events': [{key: event[key] for key in EVENT_FIELDS if key in event} for event in related]}


def exact_failure(record, network):
    """A failure clip requires the original 30s assertion and actual unsuccessful preflight."""
    preflight_failed = any(event.get('method') == 'OPTIONS' and event['event'] == 'proxy.error'
                           and event.get('response') == 'not-received' for event in network['events'])
    return (record['outcome'] == 'failed' and record['click'] is not None
            and record['waitEnd'] - record['waitStart'] >= 28_000 and preflight_failed)


def label(text, x, y, font_size):
    """Place short static Chinese captions on the reserved presentation area."""
    return ('drawtext=fontfile=/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc:'
            f"text='{text}':x={x}:y={y}:fontsize={font_size}:fontcolor=white")


def filters(click, end):
    """Mask sensitive table regions and retain the actual full desktop viewport."""
    return ','.join((
        'drawbox=x=620:y=505:w=210:h=90:color=black:t=fill',
        'drawbox=x=800:y=85:w=150:h=65:color=black:t=fill',
        'drawbox=x=486:y=825:w=466:h=75:color=black:t=fill',
        'scale=800:500', 'setsar=1', 'pad=1280:720:24:105:color=0x991B1B',
        f"drawtext=fontfile=/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc:text='○':"
        f"x={24 + click['x'] * 800 / 1440 - 15}:y={105 + click['y'] * 500 / 900 - 15}:"
        "fontsize=36:fontcolor=yellow:enable='between(t,2,2.7)'",
        label('【操作说明】修复前 · 点击真实德州牌桌排行榜', 24, 20, 23),
        label('【数据来源】历史固定构建 / Linux Chromium / 真实 Staging API', 24, 54, 19),
        label('预期', 848, 145, 23), label('显示空榜或首条记录', 848, 180, 21),
        label('实际', 848, 260, 23), label('真实结算预检无响应', 848, 295, 21),
        label('原断言等待 30 秒', 848, 334, 21),
        f"{label('超时，原断言仍为 false', 848, 392, 24)}:enable='gte(t,{max(0, end - 0.2):.3f})'",
        label('录像时间与实际点击记录对齐', 848, 520, 18),
        label('敏感位置已遮挡，待人工验收', 848, 558, 18),
        'tpad=stop_mode=clone:stop_duration=5',
        f"{label('最后实际帧停留 5 秒', 24, 648, 22)}:enable='gte(t,{end:.3f})'",
    ))


def encrypted_clip(record, directory, output):
    """Mask the actual click-to-failure interval before encrypting it for human review."""
    videos = list(directory.glob('*.webm'))
    if len(videos) != 1:
        print('Recording missing or ambiguous; no clip exported.')
        return
    start = (record['click']['at'] - record['start']) / 1000 - 2
    if start < 0:
        print('Insufficient video before actual click; no clip exported.')
        return
    duration = (record['waitEnd'] - record['start']) / 1000 - start
    clip = directory / 'masked-review.mp4'
    subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-y', '-ss', str(start), '-i', str(videos[0]),
                    '-t', str(duration + 5), '-an', '-vf', f'trim=duration={duration},{filters(record["click"], duration)}',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(clip)], check=True)
    target = output / f"desktop-{record['repeat']}-masked-review.cms"
    subprocess.run(['openssl', 'cms', '-encrypt', '-aes-256-cbc', '-binary', '-in', str(clip), '-out', str(target),
                    '-outform', 'DER', '.github/diagnostic-265-recipient.pem'], check=True)


def main():
    """Publish only enumerated observations; keep raw artifacts on the ephemeral runner."""
    raw, public = map(pathlib.Path, sys.argv[1:])
    for data in sorted(raw.glob('*/leaderboard.json')):
        record = json.loads(data.read_text())
        safe = {field: record[field] for field in FIELDS}
        network = safe_network(record['repeat'])
        safe['network'] = network
        (public / f"desktop-{record['repeat']}.json").write_text(json.dumps(safe))
        if exact_failure(record, network):
            encrypted_clip(record, data.parent, public)


if __name__ == '__main__':
    main()
