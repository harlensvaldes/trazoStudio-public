from pydantic import TypeAdapter, ValidationError
from studio.headless.story_api import StoryTransition, story_transition_capabilities
import pytest


def test_story_transition_union_keeps_legacy_and_requires_explicit_between():
    adapter=TypeAdapter(StoryTransition)
    legacy={'mode':'fade-black','durationFrames':15}
    assert adapter.validate_python(legacy).model_dump()==legacy
    caps=story_transition_capabilities()
    assert caps['between']['durationFrames']=={'min':2,'max':300,'recommended':15,'semantics':'totalAdded'}
    assert caps['legacy']['durationFrames']['semantics']=='perSideNoAddedTime'
    assert caps['maxStoryFramesIncludingTransitions']==9000 and caps['samplesPerFrame']==1600
    for mode in caps['between']['modes']:
        value={'mode':mode,'durationFrames':15,'placement':'between'}
        assert adapter.validate_python(value).model_dump()==value
    for invalid in ({'mode':'crossfade','durationFrames':15}, {'mode':'fade-black','durationFrames':15,'placement':None}, {'mode':'fade-white','durationFrames':1,'placement':'between'}, {'mode':'push-up','durationFrames':301,'placement':'between'}, {'mode':'push-left','durationFrames':'15','placement':'between'}, {'mode':'push-left','durationFrames':15,'placement':'overlap'}):
        with pytest.raises(ValidationError): adapter.validate_python(invalid)