"""Encode inline playable audio for distribution. Also used by the standalone build."""
import base64
import functools
import re
import shutil
import subprocess
import sys

INLINE_AUDIO = re.compile(r'data:audio/(?:ogg|mpeg|mp3|wav|x-wav|mp4|aac|webm|flac);base64,([A-Za-z0-9+/]+={0,2})', re.I)


@functools.lru_cache(maxsize=1)
def encoder():
    path = shutil.which("ffmpeg")
    if path:
        return path
    try:
        from imageio_ffmpeg import get_ffmpeg_exe
    except ImportError as error:
        raise ValueError("Audio export requires FFmpeg on PATH or Python package imageio-ffmpeg.") from error
    return get_ffmpeg_exe()


@functools.lru_cache(maxsize=24)
def encode_audio(payload):
    command = [encoder(), "-hide_banner", "-loglevel", "error", "-i", "pipe:0",
               "-map", "0:a:0", "-ac", "1", "-ar", "24000", "-c:a", "libmp3lame",
               "-b:a", "24k", "-map_metadata", "-1", "-id3v2_version", "0",
               "-write_xing", "0", "-f", "mp3", "pipe:1"]
    result = subprocess.run(command, input=base64.b64decode(payload, validate=True),
                            capture_output=True, timeout=90)
    if result.returncode or not result.stdout:
        raise ValueError("Audio encoding failed: " + result.stderr.decode(errors="replace")[-300:])
    # The MIME parameter also keeps a reimported export from being encoded twice.
    return "data:audio/mpeg;bitrate=24000;base64," + base64.b64encode(result.stdout).decode("ascii")


def optimize(text):
    return INLINE_AUDIO.sub(lambda match: encode_audio(match[1]), text)


if __name__ == "__main__":
    sys.stdout.buffer.write(optimize(sys.stdin.buffer.read().decode("utf8")).encode("utf8"))
