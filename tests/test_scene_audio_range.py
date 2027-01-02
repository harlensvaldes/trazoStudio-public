import base64, io, struct, wave
import pytest
from studio.headless.scene_audio import import_source, validated_range
from studio.professional_video import binary


def synthetic_wav(frames=1200):
    pcm=b''.join(struct.pack('<hh', i-600, 600-i) for i in range(frames))
    b=io.BytesIO()
    with wave.open(b, 'wb') as wav:
        wav.setnchannels(2)
        wav.setsampwidth(2)
        wav.setframerate(48000)
        wav.writeframes(pcm)
    return b.getvalue(),pcm


@pytest.mark.parametrize('start,count', [(None,1),(0,None),(-1,1),(0,0),(43200001,1),(0,8640001),(True,1)])
def test_invalid_audio_range(start,count):
    with pytest.raises(Exception) as err:
        validated_range(start,count)
    assert err.value.status_code == 422


@pytest.mark.skipif(not binary('ffmpeg') or not binary('ffprobe'), reason='requires independently installed FFmpeg/ffprobe')
def test_exact_sample_range_and_legacy_full_audio():
    a,pcm=synthetic_wav()
    whole=import_source(a,'synthetic.wav')
    assert base64.b64decode(whole['payload']) == pcm
    selected=import_source(a,'synthetic.wav',137,431)
    assert selected['sampleCount']==431 and selected['sampleRate']==48000 and selected['channels']==2
    assert base64.b64decode(selected['payload'])==pcm[137*4:(137+431)*4]
    with pytest.raises(Exception) as err:
        import_source(a,'synthetic.wav',1190,11)
    assert err.value.status_code==422
