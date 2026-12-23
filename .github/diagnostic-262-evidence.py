"""Export numeric results and a masked, encrypted review clip only for an actual phase timeout."""
import json
import pathlib
import subprocess
import sys


FIELDS = ('project', 'repeat', 'videoStart', 'waitStart', 'waitEnd', 'poll', 'observations', 'last', 'outcome')
MASKS = (
    'drawbox=x=0:y=0:w=iw:h=88:color=black:t=fill',
    'drawbox=x=90:y=470:w=195:h=100:color=black:t=fill',
    'drawbox=x=0:y=750:w=iw:h=ih-750:color=black:t=fill',
)


def phase_timeout(record):
    """Require a real mobile phase timeout with nine actual sampled arrows."""
    return (
        record['project'] == 'mobile' and record['outcome'] == 'failed'
        and record['poll'] >= 100 and record['waitEnd'] - record['waitStart'] >= 28_000
        and len(record['last']['offsets']) == 9
    )


def video_filter():
    """Mask known sensitive table regions, keep viewport, and identify the real clip scope."""
    return ','.join((*MASKS, 'scale=332:720', 'setsar=1', 'pad=1280:720:26:0:color=0x991B1B',
        'drawtext=fontfile=/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc:'
        'text=【操作说明】旧版真实空座引导等待（截取原断言中段）:x=380:y=70:fontsize=27:fontcolor=white',
        'drawtext=fontfile=/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc:'
        'text=【数据来源】固定 Release / Linux Chromium / 真实 Staging API:x=380:y=130:fontsize=20:fontcolor=white',
        'drawtext=fontfile=/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc:'
        'text=原断言要求九个箭头全部回到真实循环起点:x=380:y=220:fontsize=26:fontcolor=white',
        'drawtext=fontfile=/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc:'
        'text=仅供人工脱敏验收，过程及原错误见本轮实际数值:x=380:y=285:fontsize=23:fontcolor=white'))


def encrypted_clip(record, directory, output):
    """Trim only the interior of the observed wait, mask it on runner, encrypt for manual review."""
    videos = list(directory.glob('*.webm'))
    if len(videos) != 1:
        print('Recording missing or ambiguous; no clip exported.')
        return
    start = max(0, (record['waitStart'] - record['videoStart']) / 1000 + 3)
    duration = (record['waitEnd'] - record['waitStart']) / 1000 - 6
    clip = directory / 'masked-review.mp4'
    # Uncertain frames before and after the real wait are omitted. The clip is supplementary only.
    subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-y', '-ss', str(start), '-i', str(videos[0]),
                    '-t', str(duration), '-an', '-vf', video_filter(), '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
                    '-movflags', '+faststart', str(clip)], check=True)
    target = output / f"{record['project']}-{record['repeat']}-masked-review.cms"
    subprocess.run(['openssl', 'cms', '-encrypt', '-aes-256-cbc', '-binary', '-in', str(clip), '-out', str(target),
                    '-outform', 'DER', '.github/diagnostic-262-recipient.pem'], check=True)


def main():
    """Publish only enumerated numeric observations, with masked encrypted clips for review."""
    raw, public = map(pathlib.Path, sys.argv[1:])
    for data in sorted(raw.glob('*/seat-guide.json')):
        record = json.loads(data.read_text())
        safe = {field: record[field] for field in FIELDS}
        (public / f"{record['project']}-{record['repeat']}.json").write_text(json.dumps(safe))
        if phase_timeout(record):
            encrypted_clip(record, data.parent, public)


if __name__ == '__main__':
    main()
